export type FramingSignals = {
  availableMaterial: "headline_only" | "headline_and_excerpt";
  headline: {
    wordCount: number;
    isQuestion: boolean;
    isExclamation: boolean;
    allCapsWords: string[];
    quotedPhrases: string[];
    numbers: string[];
    loadedTerms: string[];
    attributionVerbs: string[];
    hedgeTerms: string[];
  };
  excerpt: {
    wordCount: number;
    sentenceCount: number;
    loadedTerms: string[];
    hedgeTerms: string[];
    attributionVerbs: string[];
  };
  /** Explainable 0-100 indicator derived only from the counts above. */
  deterministicIntensity: {
    score: number;
    reasons: string[];
  };
};

const loadedTerms = [
  "alarm",
  "anger",
  "backlash",
  "battle",
  "blasts",
  "blood",
  "brutal",
  "chaos",
  "clash",
  "collapse",
  "crisis",
  "damn",
  "deadly",
  "defiant",
  "disaster",
  "disgrace",
  "fury",
  "hails",
  "horror",
  "killer",
  "lockdown",
  "outrage",
  "panic",
  "plunge",
  "ridicule",
  "scandal",
  "slam",
  "slammed",
  "slams",
  "shock",
  "shocking",
  "slaughter",
  "storm",
  "stunned",
  "surge",
  "sweeping",
  "war",
  "worst",
];

const attributionVerbs = [
  "according",
  "announced",
  "confirmed",
  "denied",
  "said",
  "says",
  "stated",
  "told",
  "warned",
];

const hedgeTerms = [
  "alleged",
  "allegedly",
  "appears",
  "claimed",
  "claims",
  "could",
  "may",
  "might",
  "possible",
  "possibly",
  "reportedly",
  "rumor",
  "unconfirmed",
];

function tokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^\p{L}\p{N}-]+/u)
    .filter(Boolean);
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function matchingWords(value: string, vocabulary: string[]): string[] {
  const words = tokens(value);
  return unique(vocabulary.filter((term) => words.includes(term)));
}

export function extractFramingSignals(input: {
  title: string;
  excerpt: string | null;
}): FramingSignals {
  const excerpt = input.excerpt?.trim() ?? "";
  const words = input.title.split(/\s+/).filter(Boolean);
  const headline = {
    wordCount: words.length,
    isQuestion: input.title.includes("?"),
    isExclamation: input.title.includes("!"),
    allCapsWords: unique(
      words
        .map((word) => word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""))
        .filter(
          (word) =>
            word.length >= 3 &&
            word === word.toUpperCase() &&
            /[A-Z]/.test(word),
        ),
    ).slice(0, 8),
    quotedPhrases: [...input.title.matchAll(/[“"']([^”"']{3,80})[”"']/g)]
      .map((match) => match[1]!)
      .slice(0, 5),
    numbers: [...input.title.matchAll(/\d[\d,.%]*/g)]
      .map((match) => match[0])
      .slice(0, 8),
    loadedTerms: matchingWords(input.title, loadedTerms),
    attributionVerbs: matchingWords(input.title, attributionVerbs),
    hedgeTerms: matchingWords(input.title, hedgeTerms),
  };
  const excerptSignals = {
    wordCount: excerpt ? excerpt.split(/\s+/).filter(Boolean).length : 0,
    sentenceCount: excerpt
      ? excerpt.split(/[.!?]+/).filter((sentence) => sentence.trim()).length
      : 0,
    loadedTerms: matchingWords(excerpt, loadedTerms),
    hedgeTerms: matchingWords(excerpt, hedgeTerms),
    attributionVerbs: matchingWords(excerpt, attributionVerbs),
  };

  let score = 10;
  const reasons: string[] = [];
  if (headline.isExclamation) {
    score += 15;
    reasons.push("Headline uses an exclamation mark");
  }
  if (headline.isQuestion) {
    score += 8;
    reasons.push("Headline is phrased as a question");
  }
  if (headline.allCapsWords.length > 0) {
    score += Math.min(15, headline.allCapsWords.length * 5);
    reasons.push(
      `${headline.allCapsWords.length} all-capitalized headline word(s)`,
    );
  }
  if (headline.loadedTerms.length > 0) {
    score += Math.min(30, headline.loadedTerms.length * 10);
    reasons.push(`Loaded headline term(s): ${headline.loadedTerms.join(", ")}`);
  }
  if (excerptSignals.loadedTerms.length > 0) {
    score += Math.min(15, excerptSignals.loadedTerms.length * 5);
    reasons.push(
      `Loaded excerpt term(s): ${excerptSignals.loadedTerms.join(", ")}`,
    );
  }
  if (headline.quotedPhrases.length > 0) {
    score += Math.min(10, headline.quotedPhrases.length * 5);
    reasons.push("Headline includes a direct quotation");
  }
  if (headline.numbers.length > 0) {
    score += 5;
    reasons.push("Headline includes a specific number");
  }
  if (headline.hedgeTerms.length > 0 || excerptSignals.hedgeTerms.length > 0) {
    score -= 5;
    reasons.push("Hedging language is present");
  }
  if (reasons.length === 0) reasons.push("No intensity markers were detected");

  return {
    availableMaterial: excerpt ? "headline_and_excerpt" : "headline_only",
    headline,
    excerpt: excerptSignals,
    deterministicIntensity: {
      score: Math.max(0, Math.min(100, score)),
      reasons,
    },
  };
}
