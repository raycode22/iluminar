import { describe, expect, it } from "vitest";
import { ModelInvocationError } from "@/modules/agents/model";
import {
  type SubqAnswer,
  type SubqAnswers,
  type SubqDecisionProvider,
  type SubqDecisionRequest,
  type SubqQuestions,
} from "@/modules/agents/subq-snap";
import { type ClaimExtractionSourceMaterial } from "@/modules/claims/extraction";
import {
  buildSubqClaimExtractionQuestions,
  composeSubqClaimExtraction,
  createSubqClaimExtractor,
  isVerbatimMaterialSpan,
} from "@/modules/claims/subq-extraction";

const material: ClaimExtractionSourceMaterial = {
  title: "Ferry terminal closed after inspection",
  excerpt:
    "Inspectors found structural damage at the terminal. The port authority closed it on Friday.",
  language: "en",
};

const materialText = `${material.title}\n${material.excerpt ?? ""}`;

function noul(value: number): SubqAnswer {
  return { type: "noul", noul: value };
}

function score(value: number): SubqAnswer {
  return {
    type: "score",
    score: value,
    legend: {},
    probabilities: {},
    confidence: 0.8,
  };
}

function choice(value: string, confidence = 0.7): SubqAnswer {
  return { type: "choice", choice: value, probabilities: {}, confidence };
}

function answersFor(
  questions: SubqQuestions,
  overrides: Record<string, SubqAnswer> = {},
): SubqAnswers {
  const answers: SubqAnswers = {};
  for (const [name, question] of Object.entries(questions)) {
    const override = overrides[name];
    if (override) {
      answers[name] = override;
      continue;
    }
    if (question.type === "noul") {
      answers[name] = noul(0);
    } else if (question.type === "score") {
      answers[name] = score(0);
    } else {
      answers[name] = choice(Object.keys(question.criteria)[0] ?? "none");
    }
  }
  return answers;
}

function fakeDecisionProvider(
  handler: (request: SubqDecisionRequest) => SubqAnswers | Promise<SubqAnswers>,
  received: SubqDecisionRequest[] = [],
): SubqDecisionProvider {
  return {
    provider: "subq",
    modelIdentifier: "fake-subq-snap",
    async decide(request) {
      received.push(request);
      return {
        provider: "subq",
        modelIdentifier: "fake-subq-snap",
        answers: await handler(request),
        usage: {},
        metadata: {},
      };
    },
  };
}

describe("SubQ claim extraction questions", () => {
  it("sends one bounded decision request with named questions", async () => {
    const received: SubqDecisionRequest[] = [];
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider(
        (request) => answersFor(request.questions),
        received,
      ),
    );
    await extractor.extract(material);

    expect(received).toHaveLength(1);
    const request = received[0]!;
    expect(request.store).toBe(false);
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(typeof request.state).toBe("string");
    expect(request.state).toContain("Ferry terminal closed after inspection");
    expect(request.state).toContain("Inspectors found structural damage");

    const names = Object.keys(request.questions);
    expect(names.slice(0, 3)).toEqual(["has_claim", "claim_count", "language"]);
    expect(names).toContain("claim_text_1");
    expect(request.questions.has_claim.type).toBe("noul");
    expect(request.questions.claim_count.type).toBe("score");
    const language = request.questions.language;
    expect(language.type).toBe("choice");
    if (language.type === "choice") {
      expect(Object.keys(language.criteria)).toEqual([
        "english",
        "filipino",
        "mixed",
      ]);
    }
    const count = request.questions.claim_count;
    if (count.type === "score") {
      expect(count.criteria).toHaveLength(6);
    }
  });

  it("offers only verbatim sentence spans as claim options", () => {
    const { spans, questions, claimQuestionNames } =
      buildSubqClaimExtractionQuestions(material);
    expect(spans.length).toBeGreaterThanOrEqual(3);
    expect(claimQuestionNames).toEqual([
      "claim_text_1",
      "claim_text_2",
      "claim_text_3",
    ]);
    for (const name of claimQuestionNames) {
      const question = questions[name];
      if (!question || question.type !== "choice") {
        throw new Error(`${name} should be a choice question`);
      }
      expect(question.criteria.none).toBeNull();
      for (const [key, value] of Object.entries(question.criteria)) {
        if (key === "none") continue;
        expect(value).not.toBeNull();
        expect(materialText).toContain(value as string);
      }
    }
  });

  it("adds no claim questions when the material has no usable span", () => {
    const { questions, claimQuestionNames } = buildSubqClaimExtractionQuestions(
      {
        title: "Short",
        excerpt: null,
        language: null,
      },
    );
    expect(claimQuestionNames).toEqual([]);
    expect(Object.keys(questions)).toEqual([
      "has_claim",
      "claim_count",
      "language",
    ]);
  });
});

describe("SubQ claim extraction composition", () => {
  it("maps a chosen span into a claim with the choice confidence", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider((request) => {
        const question = request.questions.claim_text_1;
        const spanKey =
          question && question.type === "choice"
            ? Object.keys(question.criteria)[0]!
            : "span_0";
        return answersFor(request.questions, {
          has_claim: noul(0.95),
          claim_count: score(1),
          claim_text_1: choice(spanKey, 0.83),
        });
      }),
    );
    const result = await extractor.extract(material);
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0]?.confidence).toBeCloseTo(0.83);
    expect(result.claims[0]?.text).toBe(
      "Ferry terminal closed after inspection",
    );
    expect(result.claims[0]?.span).toBe(result.claims[0]?.text);
    expect(materialText).toContain(result.claims[0]!.text);
  });

  it("reads up to the claim_count band and caps confidence at one", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider((request) =>
        answersFor(request.questions, {
          has_claim: noul(1),
          claim_count: score(2),
          claim_text_1: choice("span_0", 0.9),
          claim_text_2: choice("span_1", 1.4),
          claim_text_3: choice("span_2", 0.4),
        }),
      ),
    );
    const result = await extractor.extract(material);
    expect(result.claims).toHaveLength(3);
    expect(result.claims.map((claim) => claim.confidence)).toEqual([
      0.9, 1, 0.4,
    ]);
  });

  it("returns no claims when has_claim is false", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider((request) =>
        answersFor(request.questions, {
          has_claim: noul(0.2),
          claim_count: score(5),
          // Even a malformed candidate answer must not be read.
          claim_text_1: choice("span_999"),
        }),
      ),
    );
    await expect(extractor.extract(material)).resolves.toEqual({ claims: [] });
  });

  it("returns no claims when the claim_count band is zero", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider((request) =>
        answersFor(request.questions, {
          has_claim: noul(0.9),
          claim_count: score(0),
        }),
      ),
    );
    await expect(extractor.extract(material)).resolves.toEqual({ claims: [] });
  });

  it("rejects an option key that was not supplied", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider((request) =>
        answersFor(request.questions, {
          has_claim: noul(1),
          claim_count: score(1),
          claim_text_1: choice("span_999"),
        }),
      ),
    );
    await expect(extractor.extract(material)).rejects.toMatchObject({
      name: "ModelInvocationError",
      category: "invalid_response",
    });
  });

  it("rejects span text that does not appear verbatim in the material", () => {
    const questionSet = buildSubqClaimExtractionQuestions(material);
    const forged = {
      ...questionSet,
      spans: [{ key: "span_0", text: "A claim never stated in the article." }],
      claimQuestionNames: ["claim_text_1"],
      questions: {
        ...questionSet.questions,
        claim_text_1: {
          type: "choice" as const,
          instructions: "Choose a span.",
          criteria: {
            span_0: "A claim never stated in the article.",
            none: null,
          },
        },
      },
    };
    expect(isVerbatimMaterialSpan(materialText, forged.spans[0]!.text)).toBe(
      false,
    );
    expect(() =>
      composeSubqClaimExtraction({
        material,
        questionSet: forged,
        answers: {
          has_claim: noul(1),
          claim_count: score(1),
          claim_text_1: choice("span_0"),
        },
      }),
    ).toThrow(ModelInvocationError);
  });
});

describe("SubQ claim extraction provider errors", () => {
  it("normalizes a timeout into the timeout category", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider(() => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }),
    );
    await expect(extractor.extract(material)).rejects.toMatchObject({
      name: "ModelInvocationError",
      category: "timeout",
    });
  });

  it("normalizes an unknown failure into the unknown category", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider(() => {
        throw new Error("socket reset");
      }),
    );
    await expect(extractor.extract(material)).rejects.toMatchObject({
      name: "ModelInvocationError",
      category: "unknown",
    });
  });

  it("preserves an already typed provider error", async () => {
    const extractor = createSubqClaimExtractor(
      fakeDecisionProvider(() => {
        throw new ModelInvocationError(
          "SubQ rate limit reached",
          "rate_limited",
        );
      }),
    );
    await expect(extractor.extract(material)).rejects.toMatchObject({
      name: "ModelInvocationError",
      category: "rate_limited",
      message: "SubQ rate limit reached",
    });
  });
});
