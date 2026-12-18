import { z } from "zod";

export const sourceRoleSchema = z.enum([
  "news_publisher",
  "broadcast_newsroom",
  "radio_newsroom",
  "state_broadcaster",
  "regional_local_publisher",
  "government_communications_agency",
  "official_data_public_information_agency",
  "investigative_organization",
  "fact_checking_organization",
  "media_watchdog",
  "alternative_grassroots_media",
  "news_aggregator",
  "international_news_organization",
  "diaspora_publication",
  "other_unclassified",
]);

export const sourceRoleReviewStatusSchema = z.enum([
  "suggested",
  "reviewed",
  "rejected",
  "superseded",
  "synthetic_fixture",
]);

export const sourceRoleAssignmentSchema = z.object({
  role: sourceRoleSchema,
  reviewStatus: sourceRoleReviewStatusSchema,
});

export const contentRoleSchema = z.enum([
  "journalism_reporting",
  "government_announcement",
  "official_statistical_release",
  "weather_disaster_advisory",
  "regulatory_institutional_document",
  "fact_check",
  "media_monitoring_report",
  "commentary_opinion",
  "aggregated_republished_content",
]);

export type SourceRole = z.infer<typeof sourceRoleSchema>;
export type SourceRoleReviewStatus = z.infer<
  typeof sourceRoleReviewStatusSchema
>;
export type SourceRoleAssignment = z.infer<typeof sourceRoleAssignmentSchema>;
export type ContentRole = z.infer<typeof contentRoleSchema>;

const roleLabels: Record<SourceRole, string> = {
  news_publisher: "News publisher",
  broadcast_newsroom: "Broadcast newsroom",
  radio_newsroom: "Radio newsroom",
  state_broadcaster: "State broadcaster",
  regional_local_publisher: "Regional / local publisher",
  government_communications_agency: "Government communications agency",
  official_data_public_information_agency:
    "Official data / public-information agency",
  investigative_organization: "Investigative organization",
  fact_checking_organization: "Fact-checking organization",
  media_watchdog: "Media watchdog",
  alternative_grassroots_media: "Alternative / grassroots media",
  news_aggregator: "News aggregator",
  international_news_organization: "International news organization",
  diaspora_publication: "Diaspora publication",
  other_unclassified: "Other / unclassified",
};

export function getSourceRoleLabel(role: SourceRole): string {
  return roleLabels[role];
}

export function suggestSourceRoles(sourceType: string): SourceRole[] {
  const type = sourceType.trim().toLocaleLowerCase("en");
  const roles = new Set<SourceRole>();

  if (type.includes("government wire")) {
    roles.add("government_communications_agency");
  }
  if (type.includes("official data agency")) {
    roles.add("official_data_public_information_agency");
  }
  if (type.includes("state") && type.includes("broadcast")) {
    roles.add("state_broadcaster");
  }
  if (type.includes("broadcast") || type.includes("cable")) {
    roles.add("broadcast_newsroom");
  }
  if (type.includes("radio")) roles.add("radio_newsroom");
  if (type.includes("regional")) roles.add("regional_local_publisher");
  if (type.includes("investigative")) {
    roles.add("investigative_organization");
  }
  if (/fact[\s-]*check/.test(type)) {
    roles.add("fact_checking_organization");
  }
  if (type.includes("watchdog")) roles.add("media_watchdog");
  if (type.includes("alternative") || type.includes("grassroots")) {
    roles.add("alternative_grassroots_media");
  }
  if (type.includes("aggregator")) roles.add("news_aggregator");
  if (type.includes("international")) {
    roles.add("international_news_organization");
  }
  if (type.includes("diaspora")) roles.add("diaspora_publication");
  if (
    type.includes("broadsheet") ||
    type.includes("tabloid") ||
    type.includes("digital-native") ||
    type.includes("digital news") ||
    type.includes("digital business news") ||
    type.includes("digital politics")
  ) {
    roles.add("news_publisher");
  }

  if (roles.size === 0) roles.add("other_unclassified");
  return [...roles];
}

const independentNewsroomRoles = new Set<SourceRole>([
  "news_publisher",
  "broadcast_newsroom",
  "radio_newsroom",
  "regional_local_publisher",
  "investigative_organization",
  "fact_checking_organization",
  "media_watchdog",
  "alternative_grassroots_media",
  "international_news_organization",
  "diaspora_publication",
]);

const nonIndependentSourceRoles = new Set<SourceRole>([
  "state_broadcaster",
  "government_communications_agency",
  "official_data_public_information_agency",
  "news_aggregator",
]);

const primaryInformationContentRoles = new Set<ContentRole>([
  "government_announcement",
  "official_statistical_release",
  "weather_disaster_advisory",
  "regulatory_institutional_document",
  "aggregated_republished_content",
]);

export function isIndependentNewsroomCoverage(input: {
  sourceRoles: SourceRoleAssignment[];
  contentRole: ContentRole;
}): boolean {
  if (primaryInformationContentRoles.has(input.contentRole)) return false;
  if (
    input.sourceRoles.some(
      ({ role, reviewStatus }) =>
        reviewStatus !== "rejected" && nonIndependentSourceRoles.has(role),
    )
  ) {
    return false;
  }
  if (input.contentRole !== "journalism_reporting") return false;
  return input.sourceRoles.some(
    ({ role, reviewStatus }) =>
      (reviewStatus === "reviewed" || reviewStatus === "synthetic_fixture") &&
      independentNewsroomRoles.has(role),
  );
}
