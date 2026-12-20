import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, asc, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  agentCallReservations,
  configurationEntries,
  configurationHistory,
  agentUsageRecords,
  auditEvents,
  contentItems,
  entities,
  evidenceItems,
  framingAssessmentEvidence,
  framingAssessmentReviews,
  framingAssessments,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
} from "@/server/db/schema";
import {
  analyzeArticleFraming,
  composeSubqFraming,
  getArticleFramingView,
} from "@/modules/framing/assessment";
import {
  clampFramingBatchLimit,
  runFramingBatch,
  selectFramingBatchCandidates,
  type FramingBatchCandidate,
} from "@/modules/framing/batch";
import { reviewFramingAssessment } from "@/modules/framing/review";
import { readDailyModelUsage } from "@/modules/agents/executor";
import { reserveModelCall } from "@/modules/agents/concurrency";
import {
  ModelInvocationError,
  modelProviderRegistry,
  type ModelAssignment,
  type ModelProvider,
} from "@/modules/agents/model";
import type {
  SubqAnswers,
  SubqDecisionProvider,
  SubqDecisionRequest,
} from "@/modules/agents/subq-snap";
import { extractFramingSignals } from "@/modules/framing/signals";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;
const limits = {
  maxTokensPerRequest: 4096,
  maxOutputTokens: 1024,
  maxRequestsPerTask: 3,
  maxRequestsPerDay: 100_000,
  maxTokensPerDay: 100_000_000,
  maxConcurrentCalls: 1,
};

const googleAssignment: ModelAssignment = {
  taskCategory: "article_framing",
  providerKey: "google_ai_studio",
  modelIdentifier: "gemma-4-31b-it",
  capabilities: modelProviderRegistry.google_ai_studio.capabilities!,
};

const subqAssignment: ModelAssignment = {
  taskCategory: "article_framing",
  providerKey: "subq",
  modelIdentifier: "subq-snap-1.3",
  capabilities: modelProviderRegistry.subq.capabilities!,
};

const subqAnswers: SubqAnswers = {
  insufficient_information: { type: "noul", noul: 0.15 },
  tone: {
    type: "choice",
    choice: "critical",
    probabilities: {
      neutral: 0.1,
      measured: 0.1,
      critical: 0.7,
      supportive: 0.02,
      alarmed: 0.05,
      mixed: 0.02,
      insufficient_information: 0.01,
    },
    confidence: 0.7,
  },
  headline_intensity: {
    type: "choice",
    choice: "moderate",
    probabilities: {
      low: 0.2,
      moderate: 0.6,
      high: 0.15,
      insufficient_information: 0.05,
    },
    confidence: 0.6,
  },
  administration_stance: {
    type: "choice",
    choice: "policy_specific",
    probabilities: {
      administration_critical: 0.2,
      opposition_aligned: 0.1,
      pro_administration: 0.1,
      policy_specific: 0.5,
      neutral_or_mixed: 0.05,
      not_stated: 0.05,
    },
    confidence: 0.5,
  },
  political_stance: {
    type: "choice",
    choice: "not_stated",
    probabilities: {
      grassroots_progressive_left: 0.05,
      opposition_administration_critical: 0.1,
      institutional_corporate_center: 0.05,
      establishment_pro_administration: 0.05,
      populist_factional_partisan: 0.05,
      mixed_issue_dependent: 0.1,
      not_stated: 0.55,
      insufficient_information: 0.05,
    },
    confidence: 0.55,
  },
  confidence: {
    type: "score",
    score: 6.3,
    legend: {
      "0": "No confidence",
      "1": "Very low",
      "2": "Low",
      "3": "Low to moderate",
      "4": "Moderate",
      "5": "Moderate",
      "6": "Moderately high",
      "7": "High",
      "8": "Very high",
      "9": "Very high",
    },
    probabilities: { "5": 0.1, "6": 0.6, "7": 0.3 },
    confidence: 0.65,
  },
};

function fakeDecisionProvider(answers: SubqAnswers = subqAnswers) {
  const requests: SubqDecisionRequest[] = [];
  const provider: SubqDecisionProvider = {
    provider: "subq",
    modelIdentifier: "subq-snap-1.3",
    async decide(request) {
      requests.push(request);
      return {
        provider: "subq",
        modelIdentifier: "subq-snap-1.3",
        answers,
        usage: { inputTokens: 200, outputTokens: 0, totalTokens: 200 },
        metadata: { store: false },
      };
    },
  };
  return { provider, requests: () => requests };
}

const validOutput = JSON.stringify({
  tone: "critical",
  headlineIntensity: "moderate",
  narrativeFraming: ["Focuses on the service disruption rather than its cause"],
  administrationStance: "policy_specific",
  politicalStance: "not_stated",
  stanceBasis:
    "The excerpt describes a terminal closure without naming a political actor.",
  confidence: 62,
  limitations: ["Only a short excerpt was available"],
  insufficientInformation: false,
});

function fakeModel(texts: string[]) {
  let calls = 0;
  const model: ModelProvider = {
    provider: "fake",
    modelIdentifier: "fake-gemma-framing",
    async generate() {
      const text = texts[Math.min(calls, texts.length - 1)]!;
      calls += 1;
      return {
        provider: "fake",
        modelIdentifier: "fake-gemma-framing",
        text,
        usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
        metadata: {},
      };
    },
  };
  return { model, calls: () => calls };
}

async function createArticleGraph(
  title: string,
  options: {
    relevanceClassification?: string | null;
    grouped?: boolean;
    collectedAt?: Date;
  } = {},
) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Framing Test Publisher ${suffix}`,
    })
    .returning();
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss_atom",
      url: `https://framing-test-${suffix}.example/feed.xml`,
    })
    .returning();
  const [article] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://framing-test-${suffix}.example/story`,
      title,
      permittedExcerpt:
        "The ferry terminal closed after inspectors found structural damage.",
      fingerprint: `framing-test-${suffix}`,
      extractionVersion: "test-v1",
      ...(options.relevanceClassification !== undefined
        ? { relevanceClassification: options.relevanceClassification }
        : {}),
      ...(options.collectedAt ? { collectedAt: options.collectedAt } : {}),
    })
    .returning();
  const [story] = await testDb
    .insert(storyClusters)
    .values({ title: `Framing test story ${suffix}` })
    .returning();
  if (options.grouped !== false) {
    await testDb.insert(storyClusterItems).values({
      storyClusterId: story.id,
      contentItemId: article.id,
      methodVersion: "test",
      inclusionStatus: "included",
    });
  }
  return { entity, endpoint, article, story };
}

async function cleanupGraph(graph: {
  entity: { id: string };
  endpoint: { id: string };
  article: { id: string };
  story: { id: string };
}) {
  if (!testDb) return;
  await testDb
    .delete(auditEvents)
    .where(eq(auditEvents.targetId, graph.article.id));
  const assessments = await testDb
    .select({ id: framingAssessments.id })
    .from(framingAssessments)
    .where(eq(framingAssessments.contentItemId, graph.article.id));
  for (const assessment of assessments) {
    await testDb
      .delete(auditEvents)
      .where(eq(auditEvents.targetId, assessment.id));
    await testDb
      .delete(framingAssessmentEvidence)
      .where(eq(framingAssessmentEvidence.assessmentId, assessment.id));
  }
  await testDb
    .delete(framingAssessments)
    .where(eq(framingAssessments.contentItemId, graph.article.id));
  await testDb
    .delete(evidenceItems)
    .where(eq(evidenceItems.contentItemId, graph.article.id));
  await testDb
    .delete(storyClusterItems)
    .where(eq(storyClusterItems.contentItemId, graph.article.id));
  await testDb
    .delete(storyClusters)
    .where(eq(storyClusters.id, graph.story.id));
  await testDb
    .delete(contentItems)
    .where(eq(contentItems.id, graph.article.id));
  await testDb
    .delete(sourceEndpoints)
    .where(eq(sourceEndpoints.id, graph.endpoint.id));
  await testDb.delete(entities).where(eq(entities.id, graph.entity.id));
}

integrationDescribe("article framing analysis", () => {
  // Usage and reservations are global across the shared test database, so
  // this file starts from a clean budget state to stay order-independent.
  beforeAll(async () => {
    if (!testDb) return;
    await testDb.delete(agentUsageRecords);
    await testDb.delete(agentCallReservations);
    await testDb.delete(configurationHistory);
    await testDb.delete(configurationEntries);
  });

  it("stores a versioned assessment, evidence basis, usage, and audit trail", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Framing integration article");
    try {
      const { model } = fakeModel([validOutput]);
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model,
        limits,
        initiatedByUserId: null,
      });
      expect(result.status).toBe("created");

      const view = await getArticleFramingView(graph.article.id);
      if (view.state !== "available") throw new Error("Expected an assessment");
      expect(view.observations.promptVersion).toBe("framing-prompt-v1");
      expect(view.observations.interpretation.tone).toBe("critical");
      expect(view.observations.availableMaterial).toBe("headline_and_excerpt");
      expect(view.stale).toBe(false);
      expect(view.reviewStatus).toBe("draft");

      const assessments = await testDb
        .select()
        .from(framingAssessments)
        .where(eq(framingAssessments.contentItemId, graph.article.id));
      expect(assessments).toHaveLength(1);
      const evidence = await testDb
        .select()
        .from(evidenceItems)
        .where(eq(evidenceItems.contentItemId, graph.article.id));
      expect(evidence).toHaveLength(1);
      expect(
        await testDb
          .select()
          .from(framingAssessmentEvidence)
          .where(
            eq(framingAssessmentEvidence.assessmentId, assessments[0]!.id),
          ),
      ).toHaveLength(1);
      expect(
        await testDb
          .select()
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.targetId, graph.article.id),
              eq(auditEvents.action, "framing.assessment.created"),
            ),
          ),
      ).toHaveLength(1);
      expect(
        await testDb
          .select()
          .from(agentUsageRecords)
          .where(eq(agentUsageRecords.modelIdentifier, "fake-gemma-framing")),
      ).not.toHaveLength(0);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("returns the cached assessment without calling the model again", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Framing cache article");
    try {
      const first = fakeModel([validOutput]);
      expect(
        (
          await analyzeArticleFraming({
            contentItemId: graph.article.id,
            model: first.model,
            limits,
          })
        ).status,
      ).toBe("created");
      const second = fakeModel([validOutput]);
      const cached = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model: second.model,
        limits,
      });
      expect(cached.status).toBe("cached");
      expect(second.calls()).toBe(0);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("does not store anything after one failed structured-output repair", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Framing invalid article");
    try {
      const { model, calls } = fakeModel(["not json", "still not json"]);
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model,
        limits,
      });
      expect(result.status).toBe("invalid_output");
      expect(calls()).toBe(2);
      expect(
        await testDb
          .select()
          .from(framingAssessments)
          .where(eq(framingAssessments.contentItemId, graph.article.id)),
      ).toHaveLength(0);
      expect((await getArticleFramingView(graph.article.id)).state).toBe(
        "not_analyzed",
      );
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("respects the global model call reservation", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Framing concurrency article");
    const reservation = await reserveModelCall({
      holder: "framing-concurrency-test",
      maxConcurrent: 1,
      leaseSeconds: 30,
    });
    try {
      expect(reservation).not.toBeNull();
      if (!reservation) return;
      const { model } = fakeModel([validOutput]);
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model,
        limits,
        concurrencyWaitMs: 0,
      });
      expect(result.status).toBe("concurrency_limited");
    } finally {
      await reservation?.release();
      await cleanupGraph(graph);
    }
  });

  it("holds a concurrency reservation for the structured-output repair", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph(
      "Framing repair reservation article",
    );
    try {
      let calls = 0;
      let holdersDuringRepair: string[] = [];
      const model: ModelProvider = {
        provider: "fake",
        modelIdentifier: "fake-gemma-framing",
        async generate() {
          if (calls === 1) {
            holdersDuringRepair = (
              await testDb!
                .select({ holder: agentCallReservations.holder })
                .from(agentCallReservations)
            ).map((row) => row.holder);
          }
          calls += 1;
          return {
            provider: "fake",
            modelIdentifier: "fake-gemma-framing",
            text: calls === 1 ? "not json" : validOutput,
            usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
            metadata: {},
          };
        },
      };
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model,
        limits,
      });
      expect(result.status).toBe("created");
      expect(
        holdersDuringRepair.some((holder) =>
          holder.startsWith(`framing:${graph.article.id}:repair`),
        ),
      ).toBe(true);
      expect(await testDb.select().from(agentCallReservations)).toHaveLength(0);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("re-assesses when the stored method version is no longer current", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Framing method upgrade article");
    try {
      expect(
        (
          await analyzeArticleFraming({
            contentItemId: graph.article.id,
            model: fakeModel([validOutput]).model,
            limits,
          })
        ).status,
      ).toBe("created");
      const [stored] = await testDb
        .select()
        .from(framingAssessments)
        .where(eq(framingAssessments.contentItemId, graph.article.id))
        .orderBy(desc(framingAssessments.assessedAt))
        .limit(1);
      if (!stored) throw new Error("Expected a stored assessment");
      await testDb
        .update(framingAssessments)
        .set({
          observations: {
            ...stored.observations,
            methodVersion: "gemma-framing-v0",
          },
        })
        .where(eq(framingAssessments.id, stored.id));
      const view = await getArticleFramingView(graph.article.id);
      if (view.state !== "available") {
        throw new Error("Expected an available assessment");
      }
      expect(view.stale).toBe(true);
      const second = fakeModel([validOutput]);
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model: second.model,
        limits,
      });
      expect(result.status).toBe("created");
      expect(second.calls()).toBe(1);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("stores SubQ decision provenance and composes the interpretation deterministically", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("SubQ framing article");
    try {
      const { provider, requests } = fakeDecisionProvider();
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        decisionProvider: provider,
        assignment: subqAssignment,
        limits,
      });
      expect(result.status).toBe("created");
      expect(requests()).toHaveLength(1);
      expect(requests()[0]).toMatchObject({
        model: "subq-snap-1.3",
        state: expect.stringContaining("SubQ framing article"),
      });
      // store is omitted so the adapter applies its store:false default.
      expect(requests()[0]?.store).toBeUndefined();

      const view = await getArticleFramingView(graph.article.id);
      if (view.state !== "available") throw new Error("Expected an assessment");
      expect(view.observations.provider).toBe("subq");
      expect(view.observations.modelIdentifier).toBe("subq-snap-1.3");
      expect(view.observations.decision).toMatchObject({
        provider: "subq",
        request: { model: "subq-snap-1.3", store: false },
        answers: {
          tone: {
            type: "choice",
            choice: "critical",
            probabilities: { critical: 0.7 },
            confidence: 0.7,
          },
          confidence: { type: "score", score: 6.3 },
        },
        derivation: { method: "deterministic_composition" },
      });
      expect(view.observations.interpretation.tone).toBe("critical");
      expect(
        view.observations.interpretation.narrativeFraming.every((line) =>
          line.startsWith("Derived:"),
        ),
      ).toBe(true);
      expect(view.observations.interpretation.stanceBasis).toMatch(
        /^Derived text, not model prose:/,
      );
      expect(view.observations.interpretation.confidence).toBe(70);

      const [usage] = await testDb
        .select()
        .from(agentUsageRecords)
        .where(eq(agentUsageRecords.provider, "subq"))
        .orderBy(desc(agentUsageRecords.recordedAt))
        .limit(1);
      expect(usage).toMatchObject({ inputTokens: 200, outputTokens: 0 });
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("composes the same interpretation for the same decision answers", () => {
    const signals = extractFramingSignals({
      title: "Terminal closed after inspectors found damage",
      excerpt:
        "The ferry terminal closed after inspectors found structural damage.",
    });
    const first = composeSubqFraming({ answers: subqAnswers, signals });
    const second = composeSubqFraming({ answers: subqAnswers, signals });
    expect(second).toEqual(first);
  });

  it("returns the cached SubQ assessment without a second decision call", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("SubQ framing cache article");
    try {
      const first = fakeDecisionProvider();
      expect(
        (
          await analyzeArticleFraming({
            contentItemId: graph.article.id,
            decisionProvider: first.provider,
            assignment: subqAssignment,
            limits,
          })
        ).status,
      ).toBe("created");
      const second = fakeDecisionProvider();
      const cached = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        decisionProvider: second.provider,
        assignment: subqAssignment,
        limits,
      });
      expect(cached.status).toBe("cached");
      expect(second.requests()).toHaveLength(0);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("does not fall back to the text model when the SubQ assignment fails", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("SubQ framing no fallback article");
    try {
      let textCalls = 0;
      const textModel: ModelProvider = {
        provider: "fake",
        modelIdentifier: "fake-gemma-framing",
        async generate() {
          textCalls += 1;
          throw new Error("The text model must not be called");
        },
      };
      const failing: SubqDecisionProvider = {
        provider: "subq",
        modelIdentifier: "subq-snap-1.3",
        async decide() {
          throw new ModelInvocationError(
            "SubQ is unavailable",
            "unavailable",
            503,
          );
        },
      };
      await expect(
        analyzeArticleFraming({
          contentItemId: graph.article.id,
          model: textModel,
          decisionProvider: failing,
          assignment: subqAssignment,
          limits,
        }),
      ).rejects.toMatchObject({ category: "unavailable" });
      expect(textCalls).toBe(0);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("does not use a decision provider for a Google AI Studio assignment", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Google framing assignment article");
    try {
      let decisionCalls = 0;
      const decisionProvider: SubqDecisionProvider = {
        provider: "subq",
        modelIdentifier: "subq-snap-1.3",
        async decide() {
          decisionCalls += 1;
          throw new Error("The decision provider must not be called");
        },
      };
      await expect(
        analyzeArticleFraming({
          contentItemId: graph.article.id,
          decisionProvider,
          assignment: googleAssignment,
          limits,
        }),
      ).rejects.toThrow(/text model provider/i);
      expect(decisionCalls).toBe(0);
    } finally {
      await cleanupGraph(graph);
    }
  });
});

integrationDescribe("framing batch selection", () => {
  const batchBaseTime = new Date("1970-01-01T00:00:00Z");
  const batchCollectedAt = (offset: number) =>
    new Date(batchBaseTime.getTime() + offset);

  it("selects only Philippine-relevant articles without a current assessment", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graphs: Awaited<ReturnType<typeof createArticleGraph>>[] = [];
    try {
      const fresh = await createArticleGraph("Batch fresh article", {
        relevanceClassification: "confirmed",
        collectedAt: batchCollectedAt(1),
      });
      const stale = await createArticleGraph("Batch stale article", {
        relevanceClassification: "probable",
        collectedAt: batchCollectedAt(2),
      });
      const current = await createArticleGraph("Batch current article", {
        relevanceClassification: "uncertain",
        collectedAt: batchCollectedAt(3),
      });
      const irrelevant = await createArticleGraph("Batch irrelevant article", {
        relevanceClassification: "not_relevant",
        collectedAt: batchCollectedAt(4),
      });
      const unclassified = await createArticleGraph(
        "Batch unclassified article",
        {
          relevanceClassification: null,
          collectedAt: batchCollectedAt(5),
        },
      );
      graphs.push(fresh, stale, current, irrelevant, unclassified);
      expect(
        (
          await analyzeArticleFraming({
            contentItemId: stale.article.id,
            model: fakeModel([validOutput]).model,
            limits,
          })
        ).status,
      ).toBe("created");
      await testDb
        .update(contentItems)
        .set({ title: "Batch stale article revised" })
        .where(eq(contentItems.id, stale.article.id));
      expect(
        (
          await analyzeArticleFraming({
            contentItemId: current.article.id,
            model: fakeModel([validOutput]).model,
            limits,
          })
        ).status,
      ).toBe("created");

      const selected = await selectFramingBatchCandidates({
        limit: 20,
        pageSize: 1,
      });
      const ids = selected.map((candidate) => candidate.contentItemId);
      expect(ids).toContain(fresh.article.id);
      expect(ids).toContain(stale.article.id);
      expect(
        selected.find(
          (candidate) => candidate.contentItemId === stale.article.id,
        )?.reason,
      ).toBe("stale");
      expect(ids).not.toContain(current.article.id);
      expect(ids).not.toContain(irrelevant.article.id);
      expect(ids).not.toContain(unclassified.article.id);
    } finally {
      for (const graph of graphs) await cleanupGraph(graph);
    }
  });

  it("clamps the batch limit to the documented bounds", () => {
    expect(clampFramingBatchLimit(0)).toBe(1);
    expect(clampFramingBatchLimit(7)).toBe(7);
    expect(clampFramingBatchLimit(500)).toBe(20);
    expect(clampFramingBatchLimit(Number.NaN)).toBe(5);
  });

  it("does not call the model during a dry run", async () => {
    const candidate: FramingBatchCandidate = {
      contentItemId: randomUUID(),
      title: "Dry run article",
      relevanceClassification: "confirmed",
      collectedAt: new Date(),
      reason: "missing",
    };
    let calls = 0;
    const model: ModelProvider = {
      provider: "fake",
      modelIdentifier: "fake-gemma-framing",
      async generate() {
        calls += 1;
        throw new Error("The model must not be called during a dry run");
      },
    };
    const result = await runFramingBatch({
      candidates: [candidate],
      limits,
      model,
      dryRun: true,
    });
    expect(calls).toBe(0);
    expect(result.outcomes).toEqual([]);
    expect(result.selected).toEqual([candidate]);
  });

  it("stops cleanly when the model is unavailable", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Batch unavailable model article");
    try {
      const model: ModelProvider = {
        provider: "fake",
        modelIdentifier: "fake-gemma-framing",
        async generate() {
          throw new ModelInvocationError(
            "Model service is unavailable",
            "unavailable",
            503,
          );
        },
      };
      const result = await runFramingBatch({
        candidates: [
          {
            contentItemId: graph.article.id,
            title: graph.article.title,
            relevanceClassification: "confirmed",
            collectedAt: graph.article.collectedAt,
            reason: "missing",
          },
        ],
        limits,
        model,
      });
      expect(result.outcomes).toEqual([
        expect.objectContaining({
          contentItemId: graph.article.id,
          status: "model_error",
        }),
      ]);
      expect(result.stopped).toMatchObject({
        reason: "model_error",
        unprocessed: 0,
      });
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("stops before the next article when the daily request budget is exhausted", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const first = await createArticleGraph("Batch budget article one");
    const second = await createArticleGraph("Batch budget article two");
    try {
      const { requestsToday } = await readDailyModelUsage();
      const model = fakeModel([validOutput]);
      const result = await runFramingBatch({
        candidates: [first, second].map((graph) => ({
          contentItemId: graph.article.id,
          title: graph.article.title,
          relevanceClassification: "confirmed" as const,
          collectedAt: graph.article.collectedAt,
          reason: "missing" as const,
        })),
        limits: {
          ...limits,
          maxRequestsPerDay: requestsToday + 1,
          maxTokensPerDay: 100_000_000,
        },
        model: model.model,
      });
      expect(result.outcomes).toHaveLength(1);
      expect(result.outcomes[0]?.status).toBe("created");
      expect(result.stopped).toMatchObject({
        reason: "budget",
        unprocessed: 1,
      });
    } finally {
      await cleanupGraph(first);
      await cleanupGraph(second);
    }
  });
  it("stops before the model call when the daily budget is exhausted", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const graph = await createArticleGraph("Framing daily budget article");
    const [usage] = await testDb
      .insert(agentUsageRecords)
      .values({
        provider: "test",
        modelIdentifier: "budget-fixture",
        requestCount: 1,
        totalTokens: 10,
      })
      .returning({ id: agentUsageRecords.id });
    try {
      const { model, calls } = fakeModel([validOutput]);
      const result = await analyzeArticleFraming({
        contentItemId: graph.article.id,
        model,
        limits: { ...limits, maxRequestsPerDay: 1 },
      });
      expect(result.status).toBe("quota_exhausted");
      expect(calls()).toBe(0);
      expect(
        await testDb
          .select()
          .from(framingAssessments)
          .where(eq(framingAssessments.contentItemId, graph.article.id)),
      ).toHaveLength(0);
    } finally {
      await testDb
        .delete(agentUsageRecords)
        .where(eq(agentUsageRecords.id, usage!.id));
      await cleanupGraph(graph);
    }
  });
});

integrationDescribe("framing assessment review", () => {
  const validRationale =
    "The stored headline and excerpt support the assessment; reviewed by a human.";
  const evidenceUrl = "https://example.org/evidence/headline";

  async function assessedGraph(title: string) {
    const graph = await createArticleGraph(title);
    const result = await analyzeArticleFraming({
      contentItemId: graph.article.id,
      model: fakeModel([validOutput]).model,
      limits,
    });
    if (result.status !== "created") {
      throw new Error(`Expected a created assessment, got ${result.status}`);
    }
    return { graph, assessmentId: result.assessmentId };
  }

  it("appends review history without mutating the original assessment", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const { graph, assessmentId } = await assessedGraph(
      "Framing review history article",
    );
    try {
      const [before] = await testDb
        .select()
        .from(framingAssessments)
        .where(eq(framingAssessments.id, assessmentId));
      const emptyView = await getArticleFramingView(graph.article.id);
      if (emptyView.state !== "available") {
        throw new Error("Expected an available assessment");
      }
      expect(emptyView.latestReview).toBeNull();

      const first = await reviewFramingAssessment({
        assessmentId,
        decision: "accept",
        rationale: validRationale,
        reviewerLabel: "Test reviewer",
        evidenceReferences: [{ url: evidenceUrl, note: "Headline comparison" }],
      });
      const second = await reviewFramingAssessment({
        assessmentId,
        decision: "dispute",
        rationale:
          "The stance basis is not supported by the stored permitted excerpt.",
        reviewerLabel: "Second reviewer",
      });
      const reviews = await testDb
        .select()
        .from(framingAssessmentReviews)
        .where(eq(framingAssessmentReviews.assessmentId, assessmentId))
        .orderBy(asc(framingAssessmentReviews.createdAt));
      expect(reviews.map((review) => review.id)).toEqual([first.id, second.id]);
      expect(reviews.map((review) => review.decision)).toEqual([
        "accept",
        "dispute",
      ]);

      const [after] = await testDb
        .select()
        .from(framingAssessments)
        .where(eq(framingAssessments.id, assessmentId));
      expect(after).toEqual(before);

      const view = await getArticleFramingView(graph.article.id);
      if (view.state !== "available") {
        throw new Error("Expected an available assessment");
      }
      expect(view.latestReview).toMatchObject({
        decision: "dispute",
        rationale:
          "The stance basis is not supported by the stored permitted excerpt.",
        reviewerLabel: "Second reviewer",
      });
      expect(view.reviewStatus).toBe("draft");
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("requires evidence references for accept and correct reviews", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const { graph, assessmentId } = await assessedGraph(
      "Framing review evidence article",
    );
    try {
      const view = await getArticleFramingView(graph.article.id);
      if (view.state !== "available") {
        throw new Error("Expected an available assessment");
      }
      await expect(
        reviewFramingAssessment({
          assessmentId,
          decision: "accept",
          rationale: validRationale,
          reviewerLabel: "Test reviewer",
        }),
      ).rejects.toThrow(/evidence reference/i);
      await expect(
        reviewFramingAssessment({
          assessmentId,
          decision: "correct",
          rationale: validRationale,
          reviewerLabel: "Test reviewer",
          correctedObservations: view.observations,
        }),
      ).rejects.toThrow(/evidence reference/i);
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("validates corrected observations for a correction", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const { graph, assessmentId } = await assessedGraph(
      "Framing review correction article",
    );
    try {
      const view = await getArticleFramingView(graph.article.id);
      if (view.state !== "available") {
        throw new Error("Expected an available assessment");
      }
      const corrected = {
        ...view.observations,
        interpretation: {
          ...view.observations.interpretation,
          tone: "measured" as const,
        },
      };
      await expect(
        reviewFramingAssessment({
          assessmentId,
          decision: "correct",
          rationale: validRationale,
          reviewerLabel: "Test reviewer",
          evidenceReferences: [{ url: evidenceUrl }],
          correctedObservations: { interpretation: "not an object" },
        }),
      ).rejects.toThrow();
      const review = await reviewFramingAssessment({
        assessmentId,
        decision: "correct",
        rationale: validRationale,
        reviewerLabel: "Test reviewer",
        evidenceReferences: [{ url: evidenceUrl }],
        correctedObservations: corrected,
      });
      expect(review.correctedObservations?.interpretation.tone).toBe(
        "measured",
      );
      const [stored] = await testDb
        .select()
        .from(framingAssessments)
        .where(eq(framingAssessments.id, assessmentId));
      expect(
        (
          stored?.observations as {
            interpretation: { tone: string };
          }
        ).interpretation.tone,
      ).toBe("critical");
    } finally {
      await cleanupGraph(graph);
    }
  });

  it("rejects unknown assessments and short rationales", async () => {
    await expect(
      reviewFramingAssessment({
        assessmentId: randomUUID(),
        decision: "dispute",
        rationale: validRationale,
        reviewerLabel: "Test reviewer",
      }),
    ).rejects.toThrow(/not found/i);
    await expect(
      reviewFramingAssessment({
        assessmentId: randomUUID(),
        decision: "dispute",
        rationale: "Too short",
        reviewerLabel: "Test reviewer",
      }),
    ).rejects.toThrow(/at least 20 characters/i);
  });
});

afterAll(async () => {
  await client?.end();
});
