export const philippinesClassifierVersion = "ph-relevance-v1";

export const philippineRelevanceClassifications = [
  "confirmed",
  "probable",
  "uncertain",
  "not_relevant",
] as const;
export type PhilippineRelevanceClassification =
  (typeof philippineRelevanceClassifications)[number];

export type RelevanceEvidence = {
  signal: string;
  weight: number;
  detail?: string;
};

export type RelevanceAssessment = {
  classification: PhilippineRelevanceClassification;
  score: number;
  confidence: number;
  evidence: RelevanceEvidence[];
  classifierVersion: string;
  assessedAt: string;
};

const institutions = [
  "malacañang",
  "malacanang",
  "senate of the philippines",
  "house of representatives",
  "supreme court",
  "sandiganbayan",
  "court of appeals",
  "department of justice",
  "philippine national police",
  "armed forces of the philippines",
  "bangko sentral",
  "department of foreign affairs",
  "commission on elections",
  "ombudsman",
  "national bureau of investigation",
  "department of health",
  "department of agriculture",
  "department of education",
  "social security system",
  "government service insurance system",
];

const places = [
  "manila",
  "quezon city",
  "cebu",
  "davao",
  "iloilo",
  "baguio",
  "zamboanga",
  "cagayan de oro",
  "general santos",
  "tacloban",
  "legazpi",
  "naga",
  "bacolod",
  "dumaguete",
  "butuan",
  "cotabato",
  "marawi",
  "palawan",
  "mindanao",
  "visayas",
  "luzon",
  "batangas",
  "pampanga",
  "bulacan",
  "laguna",
  "leyte",
  "samar",
  "panay",
  "negros",
  "bicol",
  "cordillera",
  "sulu",
  "tawi-tawi",
  "basilan",
];

const foreignCountries = [
  "united states",
  "china",
  "japan",
  "india",
  "russia",
  "ukraine",
  "france",
  "germany",
  "united kingdom",
  "australia",
  "canada",
  "indonesia",
  "malaysia",
  "thailand",
  "vietnam",
  "south korea",
  "north korea",
  "israel",
  "iran",
  "brazil",
  "mexico",
];

function includesAny(haystack: string, needles: string[]): string[] {
  return needles.filter((needle) => haystack.includes(needle));
}

export function assessPhilippineRelevance(input: {
  title: string;
  description?: string;
  url: string;
  publisherName?: string;
  publisherDomain?: string | null;
  language?: string;
  providerCountry?: string;
  now?: Date;
}): RelevanceAssessment {
  const text = `${input.title} ${input.description ?? ""}`.toLocaleLowerCase();
  const evidence: RelevanceEvidence[] = [];
  const domain = input.publisherDomain?.toLocaleLowerCase() ?? "";
  const providerCountry = input.providerCountry?.toLocaleLowerCase();

  if (domain.endsWith(".ph")) {
    evidence.push({ signal: "philippine_domain", weight: 3, detail: domain });
  }
  if (/\bphilippines?\b|\bfilipino\b|\bpinoy\b|\bpilipinas\b/.test(text)) {
    evidence.push({ signal: "philippines_named", weight: 2 });
  }
  const foundInstitutions = includesAny(text, institutions);
  for (const institution of foundInstitutions.slice(0, 3)) {
    evidence.push({
      signal: "philippine_institution",
      weight: 2,
      detail: institution,
    });
  }
  const foundPlaces = includesAny(text, places);
  for (const place of foundPlaces.slice(0, 3)) {
    evidence.push({ signal: "philippine_place", weight: 1.5, detail: place });
  }
  if (/\b(php|₱|peso)\b/.test(text)) {
    evidence.push({ signal: "philippine_currency", weight: 1 });
  }
  if (input.language && /^(fil|tl|ceb|ilo|hil|war)$/i.test(input.language)) {
    evidence.push({
      signal: "philippine_language",
      weight: 1,
      detail: input.language,
    });
  }
  if (providerCountry === "ph") {
    evidence.push({ signal: "provider_country_filter", weight: 0.5 });
  }
  const foundForeign = includesAny(text, foreignCountries);
  if (foundForeign.length > 0 && evidence.length === 0) {
    evidence.push({
      signal: "foreign_subject_without_philippine_connection",
      weight: -2,
      detail: foundForeign.join(", "),
    });
  }

  const score = Math.max(
    0,
    evidence.reduce((total, item) => total + item.weight, 0),
  );
  const classification: PhilippineRelevanceClassification =
    score >= 5
      ? "confirmed"
      : score >= 3
        ? "probable"
        : score >= 1
          ? "uncertain"
          : "not_relevant";
  return {
    classification,
    score,
    confidence: Math.min(0.95, Math.round((score / 8) * 100) / 100),
    evidence,
    classifierVersion: philippinesClassifierVersion,
    assessedAt: (input.now ?? new Date()).toISOString(),
  };
}

/**
 * Only confirmed Philippine relevance may enter definitive Philippine-only
 * analytics. Probable and uncertain records are retained for review, not
 * discarded.
 */
export function isDefinitivePhilippineCoverage(
  classification: PhilippineRelevanceClassification,
): boolean {
  return classification === "confirmed";
}
