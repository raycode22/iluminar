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
