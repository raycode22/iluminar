import { and, desc, eq, gte, ne } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/server/db/schema";
import {
  contentItems,
  storyClusterCorrections,
  storyClusterItems,
  storyClusterRevisions,
  storyClusters,
  storyMatchCandidates,
} from "@/server/db/schema";
import {
  compareArticleToStory,
  storyMatchMethodVersion,
  storyMatchReviewThreshold,
} from "@/modules/stories/matching";

type Database = PostgresJsDatabase<typeof schema>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type StoryAssignmentResult =
  | {
      decision: "already_assigned" | "auto_assigned" | "created_new_story";
      storyId: string;
      score: number | null;
      candidateStoryId?: string;
    }
  | {
      decision: "needs_review";
      storyId: null;
      score: number;
      candidateStoryId: string;
    };

export async function assignContentItemToStory(
  transaction: Transaction,
  input: {
    contentItemId: string;
    title: string;
    summary?: string | null;
    publishedAt: Date | null;
    collectedAt: Date;
    actorLabel: string;
    actorUserId: string | null;
  },
): Promise<StoryAssignmentResult> {
  const [membership] = await transaction
    .select({ storyId: storyClusterItems.storyClusterId })
    .from(storyClusterItems)
    .where(eq(storyClusterItems.contentItemId, input.contentItemId))
    .limit(1);
  if (membership) {
    return {
      decision: "already_assigned",
      storyId: membership.storyId,
      score: null,
    };
  }

  const referenceTime = input.publishedAt ?? input.collectedAt;
  const recentSince = new Date(referenceTime.getTime() - 14 * 24 * 3_600_000);
  const recentItems = await transaction
    .select({
      storyId: storyClusterItems.storyClusterId,
      title: contentItems.title,
      publishedAt: contentItems.publishedAt,
    })
    .from(storyClusterItems)
    .innerJoin(
      contentItems,
      eq(storyClusterItems.contentItemId, contentItems.id),
    )
    .innerJoin(
      storyClusters,
      eq(storyClusterItems.storyClusterId, storyClusters.id),
    )
    .where(
      and(
        ne(storyClusterItems.contentItemId, input.contentItemId),
        ne(storyClusters.status, "merged"),
        gte(contentItems.collectedAt, recentSince),
      ),
    )
    .orderBy(desc(contentItems.collectedAt))
    .limit(500);

  const itemsByStory = new Map<
    string,
    Array<{ title: string; publishedAt: Date | null }>
  >();
  for (const item of recentItems) {
    const current = itemsByStory.get(item.storyId) ?? [];
    current.push({ title: item.title, publishedAt: item.publishedAt });
    itemsByStory.set(item.storyId, current);
  }

  const ranked = [...itemsByStory.entries()]
    .map(([storyId, items]) => ({
      storyId,
      signals: compareArticleToStory(
        { title: input.title, publishedAt: input.publishedAt },
        items,
      ),
    }))
    .filter(({ signals }) => signals.score >= storyMatchReviewThreshold)
    .sort((left, right) => right.signals.score - left.signals.score)
    .slice(0, 5);

  const now = new Date();
  if (ranked.length > 0) {
    await transaction
      .insert(storyMatchCandidates)
      .values(
        ranked.map(({ storyId, signals }) => ({
          contentItemId: input.contentItemId,
          candidateStoryId: storyId,
          score: signals.score,
          signals: {
            sharedTokens: signals.sharedTokens,
            jaccard: signals.jaccard,
            containment: signals.containment,
            hoursApart: signals.hoursApart,
            conflictingNumbers: signals.conflictingNumbers,
            rationale: signals.rationale,
          },
          decision: signals.decision ?? ("rejected" as const),
          methodVersion: storyMatchMethodVersion,
          rationale: signals.rationale,
          createdAt: now,
        })),
      )
      .onConflictDoNothing();
  }

  const best = ranked[0];
  if (best?.signals.decision === "auto_assigned") {
    await transaction.insert(storyClusterItems).values({
      storyClusterId: best.storyId,
      contentItemId: input.contentItemId,
      matchConfidence: best.signals.score,
      methodVersion: storyMatchMethodVersion,
      inclusionStatus: "included_automatic",
      rationale: best.signals.rationale,
      reviewStatus: "automatic",
      assignedAt: now,
    });
    const articleDate = input.publishedAt ?? input.collectedAt;
    const [story] = await transaction
      .select({
        startedAt: storyClusters.startedAt,
        endedAt: storyClusters.endedAt,
      })
      .from(storyClusters)
      .where(eq(storyClusters.id, best.storyId))
      .limit(1);
    await transaction
      .update(storyClusters)
      .set({
        startedAt:
          story?.startedAt && story.startedAt < articleDate
            ? story.startedAt
            : articleDate,
        endedAt:
          story?.endedAt && story.endedAt > articleDate
            ? story.endedAt
            : articleDate,
        updatedAt: now,
      })
      .where(eq(storyClusters.id, best.storyId));
    await transaction.insert(storyClusterRevisions).values({
      storyClusterId: best.storyId,
      action: "item_assigned_automatically",
      nextValues: {
        contentItemId: input.contentItemId,
        score: best.signals.score,
        sharedTokens: best.signals.sharedTokens,
      },
      actorLabel: "automatic_matcher",
      rationale: best.signals.rationale,
      methodVersion: storyMatchMethodVersion,
      createdAt: now,
    });
    return {
      decision: "auto_assigned",
      storyId: best.storyId,
      score: best.signals.score,
    };
  }

  if (best?.signals.decision === "needs_review") {
    return {
      decision: "needs_review",
      storyId: null,
      score: best.signals.score,
      candidateStoryId: best.storyId,
    };
  }

  const [story] = await transaction
    .insert(storyClusters)
    .values({
      title: input.title.slice(0, 300),
      summary: input.summary?.slice(0, 1000) ?? null,
      status: "draft",
      startedAt: input.publishedAt ?? input.collectedAt,
      endedAt: input.publishedAt ?? input.collectedAt,
      reviewStatus: "draft",
      methodVersion: storyMatchMethodVersion,
      origin: "automatic",
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: storyClusters.id });
  await transaction.insert(storyClusterItems).values({
    storyClusterId: story.id,
    contentItemId: input.contentItemId,
    matchConfidence: 100,
    methodVersion: storyMatchMethodVersion,
    inclusionStatus: "included_initial",
    rationale: "Initial article created the story",
    reviewStatus: "automatic",
    assignedAt: now,
  });
  await transaction.insert(storyClusterRevisions).values({
    storyClusterId: story.id,
    action: "created",
    nextValues: { contentItemId: input.contentItemId, title: input.title },
    actorLabel: input.actorLabel,
    actorUserId: input.actorUserId,
    rationale: "No existing story met the matching threshold",
    methodVersion: storyMatchMethodVersion,
    createdAt: now,
  });
  return { decision: "created_new_story", storyId: story.id, score: null };
}

export type StoryCorrectionResult =
  | { kind: "applied"; correctionId: string; storyId: string }
  | { kind: "not_found"; message: string }
  | { kind: "invalid"; message: string };

export async function applyStoryCorrection(
  transaction: Transaction,
  input: {
    storyId: string;
    action: "include" | "exclude" | "merge" | "split" | "retitle";
    contentItemId?: string;
    targetStoryId?: string;
    newTitle?: string;
    rationale: string;
    evidenceReferences: Record<string, unknown>[];
    methodVersion: string;
    matchConfidence?: number;
    actorUserId: string | null;
    actorLabel: string;
  },
): Promise<StoryCorrectionResult> {
  const [story] = await transaction
    .select()
    .from(storyClusters)
    .where(eq(storyClusters.id, input.storyId))
    .limit(1);
  if (!story) return { kind: "not_found", message: "Story was not found" };

  const now = new Date();
  const recordRevision = async (
    storyId: string,
    action: string,
    previousValues: Record<string, unknown>,
    nextValues: Record<string, unknown>,
  ) => {
    await transaction.insert(storyClusterRevisions).values({
      storyClusterId: storyId,
      action,
      previousValues,
      nextValues,
      actorUserId: input.actorUserId,
      actorLabel: input.actorLabel,
      rationale: input.rationale,
      methodVersion: input.methodVersion,
      createdAt: now,
    });
  };

  if (input.action === "include") {
    if (!input.contentItemId) {
      return { kind: "invalid", message: "contentItemId is required" };
    }
    const [item] = await transaction
      .select({ id: contentItems.id })
      .from(contentItems)
      .where(eq(contentItems.id, input.contentItemId))
      .limit(1);
    if (!item) return { kind: "not_found", message: "Article was not found" };
    await transaction
      .insert(storyClusterItems)
      .values({
        storyClusterId: input.storyId,
        contentItemId: input.contentItemId,
        matchConfidence: input.matchConfidence ?? null,
        methodVersion: input.methodVersion,
        inclusionStatus: "included_manual",
        rationale: input.rationale,
        reviewStatus: "reviewed",
        assignedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          storyClusterItems.storyClusterId,
          storyClusterItems.contentItemId,
        ],
        set: {
          reviewStatus: "reviewed",
          inclusionStatus: "included_manual",
          rationale: input.rationale,
          methodVersion: input.methodVersion,
        },
      });
    await recordRevision(
      input.storyId,
      "item_included_manually",
      {},
      { contentItemId: input.contentItemId },
    );
  } else if (input.action === "exclude") {
    if (!input.contentItemId) {
      return { kind: "invalid", message: "contentItemId is required" };
    }
    const removed = await transaction
      .delete(storyClusterItems)
      .where(
        and(
          eq(storyClusterItems.storyClusterId, input.storyId),
          eq(storyClusterItems.contentItemId, input.contentItemId),
        ),
      )
      .returning({ contentItemId: storyClusterItems.contentItemId });
    if (removed.length === 0) {
      return { kind: "not_found", message: "Article is not in this story" };
    }
    await recordRevision(
      input.storyId,
      "item_removed_manually",
      { contentItemId: input.contentItemId },
      {},
    );
  } else if (input.action === "merge") {
    if (!input.targetStoryId || input.targetStoryId === input.storyId) {
      return {
        kind: "invalid",
        message: "A different target story is required",
      };
    }
    const [target] = await transaction
      .select({ id: storyClusters.id })
      .from(storyClusters)
      .where(eq(storyClusters.id, input.targetStoryId))
      .limit(1);
    if (!target)
      return { kind: "not_found", message: "Target story was not found" };
    const members = await transaction
      .select()
      .from(storyClusterItems)
      .where(eq(storyClusterItems.storyClusterId, input.storyId));
    for (const member of members) {
      await transaction
        .insert(storyClusterItems)
        .values({
          ...member,
          storyClusterId: input.targetStoryId,
          inclusionStatus: "included_merge",
          reviewStatus: "reviewed",
          rationale: input.rationale,
          assignedAt: now,
        })
        .onConflictDoNothing();
    }
    await transaction
      .delete(storyClusterItems)
      .where(eq(storyClusterItems.storyClusterId, input.storyId));
    await transaction
      .update(storyClusters)
      .set({ status: "merged", endedAt: now, updatedAt: now })
      .where(eq(storyClusters.id, input.storyId));
    await recordRevision(
      input.storyId,
      "merged_into",
      { itemCount: members.length },
      { targetStoryId: input.targetStoryId },
    );
    await recordRevision(
      input.targetStoryId,
      "merged_from",
      {},
      { sourceStoryId: input.storyId, itemCount: members.length },
    );
  } else if (input.action === "split") {
    if (!input.contentItemId) {
      return { kind: "invalid", message: "contentItemId is required" };
    }
    const [member] = await transaction
      .select()
      .from(storyClusterItems)
      .where(
        and(
          eq(storyClusterItems.storyClusterId, input.storyId),
          eq(storyClusterItems.contentItemId, input.contentItemId),
        ),
      )
      .limit(1);
    if (!member) {
      return { kind: "not_found", message: "Article is not in this story" };
    }
    const [item] = await transaction
      .select({
        title: contentItems.title,
        publishedAt: contentItems.publishedAt,
      })
      .from(contentItems)
      .where(eq(contentItems.id, input.contentItemId))
      .limit(1);
    if (!item) return { kind: "not_found", message: "Article was not found" };
    const [newStory] = await transaction
      .insert(storyClusters)
      .values({
        title: item.title.slice(0, 300),
        status: "draft",
        startedAt: item.publishedAt ?? now,
        endedAt: item.publishedAt ?? now,
        reviewStatus: "under_review",
        methodVersion: input.methodVersion,
        origin: "manual_split",
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: storyClusters.id });
    await transaction
      .delete(storyClusterItems)
      .where(
        and(
          eq(storyClusterItems.storyClusterId, input.storyId),
          eq(storyClusterItems.contentItemId, input.contentItemId),
        ),
      );
    await transaction.insert(storyClusterItems).values({
      ...member,
      storyClusterId: newStory.id,
      inclusionStatus: "included_manual_split",
      reviewStatus: "reviewed",
      rationale: input.rationale,
      assignedAt: now,
    });
    await recordRevision(
      input.storyId,
      "item_split_out",
      { contentItemId: input.contentItemId },
      { newStoryId: newStory.id },
    );
    await recordRevision(
      newStory.id,
      "created_by_split",
      {},
      { sourceStoryId: input.storyId, contentItemId: input.contentItemId },
    );
  } else if (input.action === "retitle") {
    if (!input.newTitle?.trim()) {
      return { kind: "invalid", message: "newTitle is required" };
    }
    await transaction
      .update(storyClusters)
      .set({ title: input.newTitle.trim().slice(0, 300), updatedAt: now })
      .where(eq(storyClusters.id, input.storyId));
    await recordRevision(
      input.storyId,
      "retitled",
      { title: story.title },
      { title: input.newTitle.trim() },
    );
  }

  const [correction] = await transaction
    .insert(storyClusterCorrections)
    .values({
      storyClusterId: input.storyId,
      contentItemId: input.contentItemId,
      action: input.action,
      rationale: input.rationale,
      evidenceReferences: input.evidenceReferences,
      methodVersion: input.methodVersion,
      matchConfidence: input.matchConfidence,
      reviewerState: "reviewed",
      targetStoryClusterId: input.targetStoryId,
      appliedAt: now,
      appliedByLabel: input.actorLabel,
    })
    .returning({ id: storyClusterCorrections.id });

  return {
    kind: "applied",
    correctionId: correction.id,
    storyId: input.storyId,
  };
}
