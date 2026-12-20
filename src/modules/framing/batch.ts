import { and, asc, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { contentItems } from "@/server/db/schema";
import { readDailyModelUsage } from "@/modules/agents/executor";
import {
  ModelInvocationError,
  type ModelAssignment,
  type ModelProvider,
} from "@/modules/agents/model";
import type { SubqDecisionProvider } from "@/modules/agents/subq-snap";
import {
  evaluateUsageLimits,
  type AgentUsageLimits,
} from "@/modules/agents/usage-limits";
import {
  analyzeArticleFraming,
  getArticleFramingView,
  type FramingRunResult,
} from "@/modules/framing/assessment";

export const framingBatchDefaultLimit = 5;
export const framingBatchMaxLimit = 20;

/**
 * Philippine relevance values that may be analyzed in a batch. A NULL
 * classification means the article was never assessed as Philippine-relevant,
 * so it is excluded rather than spending model budget on possibly out-of-scope
 * material.
 */
export const framingBatchRelevanceClassifications = [
  "confirmed",
  "probable",
  "uncertain",
] as const;

type FramingBatchRelevance =
  (typeof framingBatchRelevanceClassifications)[number];

export type FramingBatchCandidate = {
  contentItemId: string;
  title: string;
  relevanceClassification: FramingBatchRelevance;
  collectedAt: Date;
  reason: "missing" | "stale" | "unreadable";
};

export type FramingBatchOutcome = {
  contentItemId: string;
  status: FramingRunResult["status"] | "model_error";
  assessmentId?: string;
  message?: string;
};

export type FramingBatchResult = {
  dryRun: boolean;
  selected: FramingBatchCandidate[];
  outcomes: FramingBatchOutcome[];
  stopped?: {
    reason: "budget" | "model_error";
    message: string;
    unprocessed: number;
  };
};

const scanPageSize = 100;

export function clampFramingBatchLimit(limit: number): number {
  if (!Number.isFinite(limit)) return framingBatchDefaultLimit;
  return Math.max(1, Math.min(framingBatchMaxLimit, Math.trunc(limit)));
}

/**
 * Selects Philippine-relevant articles that have no current framing
 * assessment. "Current" reuses the assessment module's fingerprint, prompt
 * version, and method version comparison, so a changed article or an upgraded
 * method is treated as needing analysis.
 */
export async function selectFramingBatchCandidates(input: {
  limit: number;
  pageSize?: number;
}): Promise<FramingBatchCandidate[]> {
  const limit = clampFramingBatchLimit(input.limit);
  const pageSize = Math.max(1, input.pageSize ?? scanPageSize);
  const selected: FramingBatchCandidate[] = [];
  let cursor: { collectedAt: Date; id: string } | null = null;
  for (;;) {
    const rows: Array<{
      id: string;
      title: string;
      relevanceClassification: string | null;
      collectedAt: Date;
    }> = await db
      .select({
        id: contentItems.id,
        title: contentItems.title,
        relevanceClassification: contentItems.relevanceClassification,
        collectedAt: contentItems.collectedAt,
      })
      .from(contentItems)
      .where(
        and(
          inArray(contentItems.relevanceClassification, [
            ...framingBatchRelevanceClassifications,
          ]),
          cursor
            ? sql`(${contentItems.collectedAt}, ${contentItems.id}) > (${cursor.collectedAt.toISOString()}::timestamptz, ${cursor.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(asc(contentItems.collectedAt), asc(contentItems.id))
      .limit(pageSize);
    if (rows.length === 0) return selected;
    for (const row of rows) {
      if (selected.length >= limit) return selected;
      const view = await getArticleFramingView(row.id);
      if (view.state === "available" && !view.stale) continue;
      selected.push({
        contentItemId: row.id,
        title: row.title,
        relevanceClassification:
          row.relevanceClassification as FramingBatchRelevance,
        collectedAt: row.collectedAt,
        reason:
          view.state === "available"
            ? "stale"
            : view.state === "unavailable"
              ? "unreadable"
              : "missing",
      });
    }
    if (rows.length < pageSize) return selected;
    const last = rows[rows.length - 1]!;
    cursor = { collectedAt: last.collectedAt, id: last.id };
  }
}

/**
 * Runs the framing analysis for already-selected candidates. Daily request and
 * token budgets are checked before every article, and the run stops cleanly
 * when the model is unavailable. A dry run never calls the model.
 */
export async function runFramingBatch(input: {
  candidates: FramingBatchCandidate[];
  limits: AgentUsageLimits;
  model?: ModelProvider;
  decisionProvider?: SubqDecisionProvider;
  assignment?: ModelAssignment;
  dryRun?: boolean;
  timeoutSeconds?: number;
  concurrencyWaitMs?: number;
  now?: Date;
  onOutcome?: (outcome: FramingBatchOutcome) => void;
}): Promise<FramingBatchResult> {
  const result: FramingBatchResult = {
    dryRun: Boolean(input.dryRun),
    selected: input.candidates,
    outcomes: [],
  };
  if (input.dryRun) return result;
  if (!input.model && !input.decisionProvider && !input.assignment) {
    throw new Error(
      "A model provider, decision provider, or resolved assignment is required when the batch is not a dry run",
    );
  }
  const record = (outcome: FramingBatchOutcome) => {
    result.outcomes.push(outcome);
    input.onOutcome?.(outcome);
  };
  for (let index = 0; index < input.candidates.length; index += 1) {
    const candidate = input.candidates[index]!;
    const { requestsToday, tokensToday } = await readDailyModelUsage(input.now);
    const budget = evaluateUsageLimits(
      input.limits,
      {
        requestsForTask: 0,
        requestsToday,
        tokensToday,
        concurrentCalls: 0,
      },
      { tokens: 1, outputTokens: 0 },
    );
    if (!budget.allowed) {
      result.stopped = {
        reason: "budget",
        message: budget.reason,
        unprocessed: input.candidates.length - index,
      };
      return result;
    }
    try {
      const outcome = await analyzeArticleFraming({
        contentItemId: candidate.contentItemId,
        model: input.model,
        decisionProvider: input.decisionProvider,
        assignment: input.assignment,
        limits: input.limits,
        timeoutSeconds: input.timeoutSeconds,
        concurrencyWaitMs: input.concurrencyWaitMs,
        now: input.now,
      });
      record({
        contentItemId: candidate.contentItemId,
        status: outcome.status,
        assessmentId:
          outcome.status === "created" || outcome.status === "cached"
            ? outcome.assessmentId
            : undefined,
        message: "message" in outcome ? outcome.message : undefined,
      });
    } catch (error) {
      if (error instanceof ModelInvocationError) {
        record({
          contentItemId: candidate.contentItemId,
          status: "model_error",
          message: `${error.category}: ${error.message}`,
        });
        result.stopped = {
          reason: "model_error",
          message: `${error.category}: ${error.message}`,
          unprocessed: input.candidates.length - index - 1,
        };
        return result;
      }
      throw error;
    }
  }
  return result;
}
