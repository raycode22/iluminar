import { z } from "zod";
import {
  contentRoleSchema,
  sourceRoleAssignmentSchema,
} from "@/modules/sources/taxonomy";

export const editorialOrientationCategories = [
  "grassroots_progressive_left",
  "opposition_administration_critical",
  "institutional_corporate_center",
  "establishment_pro_administration",
  "populist_factional_partisan",
  "mixed_issue_dependent",
] as const;

export const editorialOrientationLabels: Record<
  (typeof editorialOrientationCategories)[number],
  string
> = {
  grassroots_progressive_left: "Grassroots / Progressive Left",
  opposition_administration_critical: "Opposition / Administration-Critical",
  institutional_corporate_center: "Institutional / Corporate Center",
  establishment_pro_administration: "Establishment / Pro-Administration",
  populist_factional_partisan: "Populist / Factional-Partisan",
  mixed_issue_dependent: "Mixed / Issue-Dependent",
};

export const editorialOrientationCategorySchema = z.enum(
  editorialOrientationCategories,
);

export const orientationStateSchema = z.enum([
  "category_assigned",
  "unclassified",
  "insufficient_evidence",
  "under_review",
]);

export const coverageBucketSchema = z.enum([
  "grassroots_watchdog",
  "institutional_corporate",
  "establishment_factional",
]);

export const orientationBucketMap: Record<
  (typeof editorialOrientationCategories)[number],
  CoverageBucket | null
> = {
  grassroots_progressive_left: "grassroots_watchdog",
  opposition_administration_critical: "grassroots_watchdog",
  institutional_corporate_center: "institutional_corporate",
  establishment_pro_administration: "establishment_factional",
  populist_factional_partisan: "establishment_factional",
  mixed_issue_dependent: null,
};

export const sourceProfileSchema = z.object({
  id: z.string().min(1),
  publisherId: z.string().min(1),
  publisherName: z.string().min(1),
  endpointId: z.string().min(1),
  endpointName: z.string().min(1),
  canonicalUrl: z.string().url(),
  entityType: z.enum(["publisher", "newsroom", "program", "creator"]),
  sourceTypes: z.array(z.string().min(1)),
  sourceRoles: sourceRoleAssignmentSchema.array(),
  mediaFormats: z.array(z.string().min(1)),
  geographicFocus: z.array(z.string().min(1)),
  languages: z.array(z.string().min(1)),
  orientationState: orientationStateSchema,
  orientationCategory: editorialOrientationCategorySchema.optional(),
  orientationScope: z.string().min(1),
  orientationPeriod: z.string().min(1),
  orientationMethodology: z.string().min(1),
  orientationReviewStatus: z.string().min(1),
  synthetic: z.literal(true),
});

export const normalizedArticleSchema = z.object({
  id: z.string().min(1),
  storyId: z.string().min(1),
  sourceId: z.string().min(1),
  publisherId: z.string().min(1),
  headline: z.string().min(1),
  canonicalUrl: z.string().url(),
  publishedAt: z.string().datetime(),
  updatedAt: z.string().datetime().optional(),
  contentMode: z.string().min(1),
  contentRole: contentRoleSchema,
  language: z.string().min(1),
  synthetic: z.literal(true),
  eligible: z.boolean().default(true),
  exclusionReason: z.string().min(1).optional(),
});

export const storyFixtureSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  location: z.string().min(1),
  topic: z.string().min(1),
  startedAt: z.string().datetime(),
  clusterMethod: z.string().min(1),
  clusterReviewStatus: z.string().min(1),
  synthetic: z.literal(true),
});

export const framingObservationSchema = z.object({
  articleId: z.string().min(1),
  comparisonContext: z.string().min(1),
  evaluativeWording: z.string().min(1),
  quotedVoices: z.array(z.string().min(1)),
  emphasizedFacts: z.array(z.string().min(1)),
  includedContext: z.array(z.string().min(1)),
  missingContext: z.array(z.string().min(1)),
  narrativeNote: z.string().min(1),
  methodVersion: z.string().min(1),
  reviewStatus: z.string().min(1),
  synthetic: z.literal(true),
});

export type EditorialOrientationCategory = z.infer<
  typeof editorialOrientationCategorySchema
>;
export type OrientationState = z.infer<typeof orientationStateSchema>;
export type CoverageBucket = z.infer<typeof coverageBucketSchema>;
export type SourceProfile = z.infer<typeof sourceProfileSchema>;
export type NormalizedArticle = z.infer<typeof normalizedArticleSchema>;
export type StoryFixture = z.infer<typeof storyFixtureSchema>;
export type FramingObservation = z.infer<typeof framingObservationSchema>;

export const demonstrationMethodologyVersion = "synthetic-demo-v1";

export const syntheticSources = sourceProfileSchema.array().parse([
  {
    id: "endpoint-kalawit",
    publisherId: "publisher-kalawit",
    publisherName: "Kalawit Lantern News",
    endpointId: "endpoint-kalawit",
    endpointName: "Kalawit Lantern News — public feed",
    canonicalUrl: "https://news.kalawit.example/feed.xml",
    entityType: "publisher",
    sourceTypes: ["fictional regional newsroom", "digital publisher"],
    sourceRoles: [
      { role: "news_publisher", reviewStatus: "synthetic_fixture" },
    ],
    mediaFormats: ["website", "RSS"],
    geographicFocus: ["Fictional Kalawit Province", "community"],
    languages: ["Filipino", "English"],
    orientationState: "category_assigned",
    orientationCategory: "grassroots_progressive_left",
    orientationScope: "Fictional publisher; demonstration only",
    orientationPeriod: "Synthetic fixture period",
    orientationMethodology: demonstrationMethodologyVersion,
    orientationReviewStatus: "Synthetic fixture; not human-reviewed",
    synthetic: true,
  },
  {
    id: "endpoint-amihan",
    publisherId: "publisher-amihan",
    publisherName: "Amihan Current",
    endpointId: "endpoint-amihan",
    endpointName: "Amihan Current — newsroom feed",
    canonicalUrl: "https://amihancurrent.example/rss",
    entityType: "publisher",
    sourceTypes: ["fictional commercial newsroom"],
    sourceRoles: [
      { role: "news_publisher", reviewStatus: "synthetic_fixture" },
    ],
    mediaFormats: ["website", "RSS"],
    geographicFocus: ["Fictional Malaya Shoal"],
    languages: ["English"],
    orientationState: "category_assigned",
    orientationCategory: "institutional_corporate_center",
    orientationScope: "Fictional publisher; demonstration only",
    orientationPeriod: "Synthetic fixture period",
    orientationMethodology: demonstrationMethodologyVersion,
    orientationReviewStatus: "Synthetic fixture; not human-reviewed",
    synthetic: true,
  },
  {
    id: "endpoint-sulyap",
    publisherId: "publisher-sulyap",
    publisherName: "Sulyap Provincial Ledger",
    endpointId: "endpoint-sulyap",
    endpointName: "Sulyap Provincial Ledger — sample feed",
    canonicalUrl: "https://sulyapledger.example/feed",
    entityType: "newsroom",
    sourceTypes: ["fictional local newsroom", "watchdog"],
    sourceRoles: [
      { role: "news_publisher", reviewStatus: "synthetic_fixture" },
      { role: "media_watchdog", reviewStatus: "synthetic_fixture" },
    ],
    mediaFormats: ["website", "RSS"],
    geographicFocus: ["Fictional Kalawit Province"],
    languages: ["Filipino"],
    orientationState: "category_assigned",
    orientationCategory: "opposition_administration_critical",
    orientationScope: "Fictional newsroom; demonstration only",
    orientationPeriod: "Synthetic fixture period",
    orientationMethodology: demonstrationMethodologyVersion,
    orientationReviewStatus: "Synthetic fixture; not human-reviewed",
    synthetic: true,
  },
  {
    id: "endpoint-bituin",
    publisherId: "publisher-bituin",
    publisherName: "Bituin Shoreline Journal",
    endpointId: "endpoint-bituin",
    endpointName: "Bituin Shoreline Journal — sample feed",
    canonicalUrl: "https://bituinshore.example/rss.xml",
    entityType: "publisher",
    sourceTypes: ["fictional community publisher"],
    sourceRoles: [
      { role: "news_publisher", reviewStatus: "synthetic_fixture" },
    ],
    mediaFormats: ["website", "RSS"],
    geographicFocus: ["Fictional Malaya Shoal", "community"],
    languages: ["Cebuano", "Filipino"],
    orientationState: "unclassified",
    orientationScope: "Fictional publisher; demonstration only",
    orientationPeriod: "Synthetic fixture period",
    orientationMethodology: demonstrationMethodologyVersion,
    orientationReviewStatus: "No category assigned",
    synthetic: true,
  },
  {
    id: "endpoint-tanod",
    publisherId: "publisher-tanod",
    publisherName: "Tanod Signal Desk",
    endpointId: "endpoint-tanod",
    endpointName: "Tanod Signal Desk — sample channel",
    canonicalUrl: "https://tanodsignal.example/channel",
    entityType: "program",
    sourceTypes: ["fictional commentary program"],
    sourceRoles: [
      { role: "other_unclassified", reviewStatus: "synthetic_fixture" },
    ],
    mediaFormats: ["video channel"],
    geographicFocus: ["Fictional Kalawit Province"],
    languages: ["Filipino"],
    orientationState: "under_review",
    orientationScope: "Fictional program; demonstration only",
    orientationPeriod: "Synthetic fixture period",
    orientationMethodology: demonstrationMethodologyVersion,
    orientationReviewStatus: "Under review in synthetic fixture",
    synthetic: true,
  },
]);

export const syntheticStories = storyFixtureSchema.array().parse([
  {
    id: "story-malaya-terminal",
    title: "Fictional ferry terminal closure in Malaya Shoal",
    summary:
      "A fictional coastal ferry terminal is temporarily closed after inspection teams report structural damage.",
    location: "Fictional Malaya Shoal",
    topic: "Transport and public infrastructure",
    startedAt: "2026-04-03T08:00:00.000Z",
    clusterMethod: "Manually grouped synthetic fixture",
    clusterReviewStatus: "Illustrative only; not a reviewed real-world cluster",
    synthetic: true,
  },
  {
    id: "story-kalawit-waterworks",
    title: "Fictional Kalawit waterworks hearing",
    summary:
      "A fictional provincial committee schedules a public hearing on a proposed waterworks budget.",
    location: "Fictional Kalawit Province",
    topic: "Local government and public services",
    startedAt: "2026-04-04T03:30:00.000Z",
    clusterMethod: "Manually grouped synthetic fixture",
    clusterReviewStatus: "Illustrative only; not a reviewed real-world cluster",
    synthetic: true,
  },
]);

export const syntheticArticles = normalizedArticleSchema.array().parse([
  {
    id: "demo-item-001",
    storyId: "story-malaya-terminal",
    sourceId: "endpoint-kalawit",
    publisherId: "publisher-kalawit",
    headline: "Inspection closes Malaya Shoal ferry terminal pending repairs",
    canonicalUrl: "https://news.kalawit.example/terminal-inspection",
    publishedAt: "2026-04-03T08:15:00.000Z",
    updatedAt: "2026-04-03T10:20:00.000Z",
    contentMode: "original reporting",
    contentRole: "journalism_reporting",
    language: "Filipino",
    synthetic: true,
  },
  {
    id: "demo-item-002",
    storyId: "story-malaya-terminal",
    sourceId: "endpoint-amihan",
    publisherId: "publisher-amihan",
    headline: "Ferry service suspended after terminal inspection",
    canonicalUrl: "https://amihancurrent.example/terminal-service",
    publishedAt: "2026-04-03T08:40:00.000Z",
    contentMode: "original reporting",
    contentRole: "journalism_reporting",
    language: "English",
    synthetic: true,
  },
  {
    id: "demo-item-003",
    storyId: "story-malaya-terminal",
    sourceId: "endpoint-sulyap",
    publisherId: "publisher-sulyap",
    headline: "Residents ask for repair timetable after ferry terminal closure",
    canonicalUrl: "https://sulyapledger.example/terminal-residents",
    publishedAt: "2026-04-03T09:10:00.000Z",
    contentMode: "interview",
    contentRole: "journalism_reporting",
    language: "Filipino",
    synthetic: true,
  },
  {
    id: "demo-item-004",
    storyId: "story-malaya-terminal",
    sourceId: "endpoint-bituin",
    publisherId: "publisher-bituin",
    headline: "Ferry passengers seek updates on alternate departures",
    canonicalUrl: "https://bituinshore.example/alternate-departures",
    publishedAt: "2026-04-03T10:00:00.000Z",
    contentMode: "community report",
    contentRole: "journalism_reporting",
    language: "Cebuano",
    synthetic: true,
  },
  {
    id: "demo-item-005",
    storyId: "story-malaya-terminal",
    sourceId: "endpoint-tanod",
    publisherId: "publisher-tanod",
    headline: "Terminal closure raises questions over inspection schedule",
    canonicalUrl: "https://tanodsignal.example/inspection-schedule",
    publishedAt: "2026-04-03T11:30:00.000Z",
    contentMode: "commentary",
    contentRole: "commentary_opinion",
    language: "Filipino",
    synthetic: true,
  },
  {
    id: "demo-item-006",
    storyId: "story-kalawit-waterworks",
    sourceId: "endpoint-kalawit",
    publisherId: "publisher-kalawit",
    headline: "Public hearing set for Kalawit waterworks proposal",
    canonicalUrl: "https://news.kalawit.example/waterworks-hearing",
    publishedAt: "2026-04-04T03:45:00.000Z",
    contentMode: "original reporting",
    contentRole: "journalism_reporting",
    language: "Filipino",
    synthetic: true,
  },
  {
    id: "demo-item-007",
    storyId: "story-kalawit-waterworks",
    sourceId: "endpoint-amihan",
    publisherId: "publisher-amihan",
    headline: "Committee schedules review of waterworks budget",
    canonicalUrl: "https://amihancurrent.example/waterworks-budget",
    publishedAt: "2026-04-04T04:20:00.000Z",
    contentMode: "original reporting",
    contentRole: "journalism_reporting",
    language: "English",
    synthetic: true,
  },
  {
    id: "demo-item-008",
    storyId: "story-kalawit-waterworks",
    sourceId: "endpoint-sulyap",
    publisherId: "publisher-sulyap",
    headline: "Kalawit residents request cost breakdown before hearing",
    canonicalUrl: "https://sulyapledger.example/waterworks-costs",
    publishedAt: "2026-04-04T05:10:00.000Z",
    contentMode: "interview",
    contentRole: "journalism_reporting",
    language: "Filipino",
    synthetic: true,
  },
  {
    id: "demo-item-009",
    storyId: "story-malaya-terminal",
    sourceId: "endpoint-amihan",
    publisherId: "publisher-amihan",
    headline: "Archived notice about an unrelated terminal",
    canonicalUrl: "https://amihancurrent.example/unrelated-notice",
    publishedAt: "2026-04-03T09:30:00.000Z",
    contentMode: "repost",
    contentRole: "aggregated_republished_content",
    language: "English",
    eligible: false,
    exclusionReason: "Not about the clustered event",
    synthetic: true,
  },
]);

export const syntheticFramingObservations = framingObservationSchema
  .array()
  .parse([
    {
      articleId: "demo-item-001",
      comparisonContext: "Compared with the synthetic terminal cluster.",
      evaluativeWording: "No wording assessment in this fixture.",
      quotedVoices: ["Fictional inspection team"],
      emphasizedFacts: ["Inspection findings", "temporary closure"],
      includedContext: ["Repair work is pending"],
      missingContext: [],
      narrativeNote:
        "Descriptive synthetic example; no editorial intent is inferred.",
      methodVersion: demonstrationMethodologyVersion,
      reviewStatus: "Synthetic fixture; not human-reviewed",
      synthetic: true,
    },
    {
      articleId: "demo-item-002",
      comparisonContext: "Compared with the synthetic terminal cluster.",
      evaluativeWording: "No wording assessment in this fixture.",
      quotedVoices: ["Fictional transport operator"],
      emphasizedFacts: ["Service suspension", "passenger notice"],
      includedContext: ["Temporary service change"],
      missingContext: ["Repair timetable is not included in this sample"],
      narrativeNote:
        "Difference in emphasis only; absence is not evidence of intent.",
      methodVersion: demonstrationMethodologyVersion,
      reviewStatus: "Synthetic fixture; not human-reviewed",
      synthetic: true,
    },
    {
      articleId: "demo-item-003",
      comparisonContext: "Compared with the synthetic terminal cluster.",
      evaluativeWording: "No wording assessment in this fixture.",
      quotedVoices: ["Fictional residents"],
      emphasizedFacts: ["Requests for a repair timetable"],
      includedContext: ["Resident questions"],
      missingContext: [],
      narrativeNote:
        "Descriptive synthetic example; no editorial intent is inferred.",
      methodVersion: demonstrationMethodologyVersion,
      reviewStatus: "Synthetic fixture; not human-reviewed",
      synthetic: true,
    },
  ]);

export const syntheticClaim = {
  id: "claim-terminal-repair",
  statement:
    "The fictional terminal can reopen within five days after repairs begin.",
  articleId: "demo-item-001",
  status: "unresolved",
  rationale:
    "The fictional evidence set contains a conditional estimate and does not establish a confirmed reopening date.",
  methodVersion: demonstrationMethodologyVersion,
  reviewStatus: "Synthetic fixture; not human-reviewed",
  evidence: [
    {
      id: "evidence-inspection-note",
      label: "Fictional inspection note",
      relation: "qualifies",
      source: "Malaya Shoal inspection office (fictional)",
      publishedAt: "2026-04-03T07:45:00.000Z",
    },
    {
      id: "evidence-repair-estimate",
      label: "Fictional repair estimate",
      relation: "supports",
      source: "Kalawit repair unit (fictional)",
      publishedAt: "2026-04-03T09:00:00.000Z",
    },
  ],
  synthetic: true,
} as const;

export const syntheticOwnershipIllustration = {
  entities: [
    { id: "fictional-network", name: "Malaya Shoal Civic Network" },
    { id: "fictional-newsroom", name: "Bituin Shoreline Journal" },
  ],
  relationship: {
    type: "illustrative parent / newsroom relationship",
    status: "Not assessed — synthetic illustration only",
    sourceReference: "Synthetic training reference; no external source",
    effectivePeriod: "Fictional dates omitted",
    rationale:
      "This row demonstrates the interface only and is not an ownership finding.",
    synthetic: true,
  },
} as const;
