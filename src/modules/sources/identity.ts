import { and, asc, eq, sql } from "drizzle-orm";
import {
  auditEvents,
  entities,
  entityRelationships,
  relationshipStatusEnum,
  sourceDirectoryEntries,
} from "@/server/db/schema";

export const sourceIdentityRoles = [
  "publisher",
  "parent_organization",
  "newsroom",
  "distribution_channel",
  "content_syndicator",
  "api_provider",
  "feed_endpoint",
  "social_account",
] as const;

export type SourceIdentityRole = (typeof sourceIdentityRoles)[number];

export function normalizePublisherDomain(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase().replace(/\.$/, "");
  if (!trimmed) return null;
  let host = trimmed;
  try {
    host = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`)
      .hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "");
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ? host : null;
}

export function normalizePublisherName(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en");
}

export type PublisherIdentityCandidate = {
  entityId: string;
  name: string;
  aliases: string[];
  domain: string | null;
};

/**
 * Identity is only asserted from an exact normalized name/alias or an exact
 * normalized domain. Similar names, shared branding, or overlapping domains do
 * not establish common ownership.
 */
export function comparePublisherIdentity(
  left: PublisherIdentityCandidate,
  right: PublisherIdentityCandidate,
): {
  sameIdentity: boolean;
  basis: "domain" | "name" | "none";
  reason: string;
} {
  const leftDomain = normalizePublisherDomain(left.domain);
  const rightDomain = normalizePublisherDomain(right.domain);
  if (leftDomain && rightDomain && leftDomain === rightDomain) {
    return {
      sameIdentity: true,
      basis: "domain",
      reason: `Exact canonical domain match: ${leftDomain}`,
    };
  }
  const leftNames = new Set(
    [left.name, ...left.aliases].map(normalizePublisherName),
  );
  const rightNames = new Set(
    [right.name, ...right.aliases].map(normalizePublisherName),
  );
  const shared = [...leftNames].find((name) => rightNames.has(name));
  if (shared) {
    return {
      sameIdentity: true,
      basis: "name",
      reason: `Exact name or alias: ${shared}`,
    };
  }
  return {
    sameIdentity: false,
    basis: "none",
    reason:
      "No exact domain or name match; ownership must not be inferred from similarity",
  };
}

export const publisherIdentityRule =
  "Similar names, shared branding, or shared content never establish common ownership. Identity is asserted only from an exact normalized domain or an exact name/alias, and even then only after human review.";

/**
 * The database is imported lazily so the pure comparison helpers above remain
 * usable without a configured database, for example in unit tests.
 */
async function getDatabase() {
  const { db } = await import("@/server/db");
  return db;
}

export const publisherMatchStrengths = [
  "verified_domain",
  "exact_name",
  "similar_name",
] as const;

export type PublisherMatchStrength = (typeof publisherMatchStrengths)[number];

export type PublisherIdentityMatchReason =
  | { kind: "normalized_domain"; value: string }
  | { kind: "exact_name"; value: string }
  | { kind: "alias"; value: string }
  | { kind: "similar_name"; value: string };

export type PublisherIdentityCandidateMatch = {
  entityId: string;
  name: string;
  entityType: string;
  entityStatus: string;
  identityRole: string;
  aliases: string[];
  canonicalDomain: string | null;
  matchStrength: PublisherMatchStrength;
  reasons: PublisherIdentityMatchReason[];
};

const genericNameTokens = new Set([
  "the",
  "and",
  "of",
  "for",
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "co",
  "ltd",
  "llc",
  "group",
  "holdings",
  "holding",
  "media",
  "philippines",
  "philippine",
  "ph",
]);

function distinctiveNameTokens(value: string): string[] {
  return normalizePublisherName(value)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0 && !genericNameTokens.has(token));
}

/**
 * Lexical similarity only. It is a lead for human review and must never be
 * treated as evidence of common ownership.
 */
export function publisherNamesAreSimilar(left: string, right: string): boolean {
  const leftTokens = distinctiveNameTokens(left);
  const rightTokens = distinctiveNameTokens(right);
  if (leftTokens.length === 0 || rightTokens.length === 0) return false;
  const rightSet = new Set(rightTokens);
  const shared = leftTokens.filter((token) => rightSet.has(token));
  if (shared.length === 0) return false;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  if (shared.length / union >= 0.5) return true;
  const shorter =
    leftTokens.length <= rightTokens.length ? leftTokens : rightTokens;
  const longer =
    leftTokens.length <= rightTokens.length ? rightTokens : leftTokens;
  return shorter.every((token, index) => longer[index] === token);
}

const strengthRank: Record<PublisherMatchStrength, number> = {
  verified_domain: 0,
  exact_name: 1,
  similar_name: 2,
};

/**
 * Finds registered entities that may be the same publisher as the supplied
 * name/domain. This only reports candidates with explicit reasons; it never
 * merges or relinks any record.
 */
export async function findPublisherIdentityCandidates(input: {
  name: string;
  domain?: string | null;
}): Promise<PublisherIdentityCandidateMatch[]> {
  const inputName = normalizePublisherName(input.name);
  if (!inputName) throw new Error("A publisher name is required");
  const inputDomain = normalizePublisherDomain(input.domain);
  const db = await getDatabase();
  const rows = await db
    .select({
      entityId: entities.id,
      name: entities.canonicalName,
      aliases: entities.aliases,
      canonicalDomain: entities.canonicalDomain,
      entityType: entities.entityType,
      entityStatus: entities.status,
      identityRole: entities.identityRole,
      directoryDisplayName: sourceDirectoryEntries.displayName,
      directoryWebsiteUrl: sourceDirectoryEntries.websiteUrl,
    })
    .from(entities)
    .leftJoin(
      sourceDirectoryEntries,
      eq(sourceDirectoryEntries.entityId, entities.id),
    )
    .where(eq(entities.status, "active"))
    .orderBy(asc(entities.canonicalName));

  const matches: PublisherIdentityCandidateMatch[] = [];
  for (const row of rows) {
    const resolvedDomain =
      normalizePublisherDomain(row.canonicalDomain) ??
      normalizePublisherDomain(row.directoryWebsiteUrl);
    const names = [
      row.name,
      ...row.aliases,
      ...(row.directoryDisplayName ? [row.directoryDisplayName] : []),
    ];
    const reasons: PublisherIdentityMatchReason[] = [];
    if (inputDomain && resolvedDomain && inputDomain === resolvedDomain) {
      reasons.push({ kind: "normalized_domain", value: resolvedDomain });
    }
    for (const name of names) {
      const normalized = normalizePublisherName(name);
      if (!normalized) continue;
      if (normalized === inputName) {
        reasons.push({
          kind:
            normalized === normalizePublisherName(row.name)
              ? "exact_name"
              : "alias",
          value: name,
        });
      } else if (
        publisherNamesAreSimilar(input.name, name) &&
        !reasons.some(
          (reason) =>
            reason.kind === "similar_name" &&
            normalizePublisherName(reason.value) === normalized,
        )
      ) {
        reasons.push({ kind: "similar_name", value: name });
      }
    }
    if (reasons.length === 0) continue;
    const matchStrength: PublisherMatchStrength = reasons.some(
      (reason) => reason.kind === "normalized_domain",
    )
      ? "verified_domain"
      : reasons.some(
            (reason) => reason.kind === "exact_name" || reason.kind === "alias",
          )
        ? "exact_name"
        : "similar_name";
    matches.push({
      entityId: row.entityId,
      name: row.name,
      entityType: row.entityType,
      entityStatus: row.entityStatus,
      identityRole: row.identityRole,
      aliases: row.aliases,
      canonicalDomain: resolvedDomain,
      matchStrength,
      reasons,
    });
  }
  return matches.sort(
    (left, right) =>
      strengthRank[left.matchStrength] - strengthRank[right.matchStrength] ||
      left.name.localeCompare(right.name),
  );
}

export type PublisherRegistryIdentity = {
  entityId: string;
  name: string;
  aliases?: string[];
  domain?: string | null;
};

export type AttributedPublisherName = { name: string; count?: number };

export type AttributionIdentityEntry = {
  observedName: string;
  normalizedName: string;
  count: number;
  disposition: "registered" | "attribution_only";
  registeredEntityId: string | null;
  registeredEntityName: string | null;
  ambiguous: boolean;
  similarRegisteredNames: string[];
};

export type AttributionIdentitySummary = {
  totalObservations: number;
  registeredObservations: number;
  attributionOnlyObservations: number;
  entries: AttributionIdentityEntry[];
  rule: string;
};

/**
 * Maps observed publisher names to a registered identity only on an exact
 * name/alias match. Similar names and shared content stay attribution-only;
 * ambiguous exact matches are never resolved arbitrarily.
 */
export function summarizeAttributionIdentity(
  attributedNames: AttributedPublisherName[],
  registeredIdentities: PublisherRegistryIdentity[] = [],
): AttributionIdentitySummary {
  const grouped = new Map<string, { name: string; count: number }>();
  for (const attributed of attributedNames) {
    const normalized = normalizePublisherName(attributed.name);
    if (!normalized) continue;
    const current = grouped.get(normalized);
    if (current) current.count += attributed.count ?? 1;
    else
      grouped.set(normalized, {
        name: attributed.name.trim(),
        count: attributed.count ?? 1,
      });
  }
  const entries: AttributionIdentityEntry[] = [...grouped.entries()]
    .map(([normalizedName, observed]) => {
      const exact = registeredIdentities.filter((identity) =>
        [identity.name, ...(identity.aliases ?? [])].some(
          (name) => normalizePublisherName(name) === normalizedName,
        ),
      );
      const similar = registeredIdentities
        .filter((identity) =>
          [identity.name, ...(identity.aliases ?? [])].some((name) =>
            publisherNamesAreSimilar(observed.name, name),
          ),
        )
        .map((identity) => identity.name);
      const registered = exact.length === 1 ? exact[0] : undefined;
      return {
        observedName: observed.name,
        normalizedName,
        count: observed.count,
        disposition: registered
          ? ("registered" as const)
          : ("attribution_only" as const),
        registeredEntityId: registered?.entityId ?? null,
        registeredEntityName: registered?.name ?? null,
        ambiguous: exact.length > 1,
        similarRegisteredNames: [
          ...new Set(similar.filter((name) => name !== registered?.name)),
        ],
      };
    })
    .sort(
      (left, right) =>
        right.count - left.count ||
        left.observedName.localeCompare(right.observedName),
    );
  const totalObservations = entries.reduce(
    (sum, entry) => sum + entry.count,
    0,
  );
  const registeredObservations = entries
    .filter((entry) => entry.disposition === "registered")
    .reduce((sum, entry) => sum + entry.count, 0);
  return {
    totalObservations,
    registeredObservations,
    attributionOnlyObservations: totalObservations - registeredObservations,
    entries,
    rule: publisherIdentityRule,
  };
}

export const publisherRelationshipStatuses = relationshipStatusEnum.enumValues;

export async function recordPublisherAlias(input: {
  entityId: string;
  alias: string;
  confirmed: boolean;
  reviewerLabel?: string;
  initiatedByUserId?: string | null;
}): Promise<{ recorded: boolean; reason: string | null; aliases: string[] }> {
  const db = await getDatabase();
  const alias = input.alias.trim().replace(/\s+/g, " ");
  if (!alias) throw new Error("An alias is required");
  return db.transaction(async (transaction) => {
    const [entity] = await transaction
      .select({
        id: entities.id,
        name: entities.canonicalName,
        aliases: entities.aliases,
      })
      .from(entities)
      .where(eq(entities.id, input.entityId))
      .limit(1)
      .for("update");
    if (!entity) throw new Error("Publisher entity was not found");
    if (!input.confirmed) {
      return {
        recorded: false,
        reason: "confirmation_required",
        aliases: entity.aliases,
      };
    }
    const normalized = normalizePublisherName(alias);
    if (
      normalized === normalizePublisherName(entity.name) ||
      entity.aliases.some(
        (existing) => normalizePublisherName(existing) === normalized,
      )
    ) {
      return {
        recorded: false,
        reason: "already_present",
        aliases: entity.aliases,
      };
    }
    const aliases = [...entity.aliases, alias];
    await transaction
      .update(entities)
      .set({ aliases, updatedAt: new Date() })
      .where(eq(entities.id, entity.id));
    await transaction.insert(auditEvents).values({
      actorUserId: input.initiatedByUserId ?? null,
      action: "source.identity.alias_recorded",
      targetType: "entity",
      targetId: entity.id,
      metadata: {
        alias,
        reviewerLabel: input.reviewerLabel ?? null,
        rule: publisherIdentityRule,
      },
    });
    return { recorded: true, reason: null, aliases };
  });
}

export async function recordPublisherRelationship(input: {
  subjectEntityId: string;
  relatedEntityId: string;
  relationshipType: string;
  status?: (typeof publisherRelationshipStatuses)[number];
  rationale: string;
  confirmed: boolean;
  reviewerLabel?: string;
  initiatedByUserId?: string | null;
}): Promise<{
  recorded: boolean;
  reason: string | null;
  relationshipId: string | null;
}> {
  const db = await getDatabase();
  const relationshipType = input.relationshipType.trim();
  if (!relationshipType) throw new Error("A relationship type is required");
  if (input.subjectEntityId === input.relatedEntityId) {
    throw new Error("A publisher cannot be related to itself");
  }
  const rationale = input.rationale.trim();
  if (rationale.length < 10) {
    throw new Error("A rationale of at least 10 characters is required");
  }
  return db.transaction(async (transaction) => {
    const referenced = await transaction
      .select({ id: entities.id })
      .from(entities)
      .where(
        sql`${entities.id} in (${input.subjectEntityId}::uuid, ${input.relatedEntityId}::uuid)`,
      );
    if (referenced.length !== 2) {
      throw new Error("Both publisher entities must exist");
    }
    if (!input.confirmed) {
      return {
        recorded: false,
        reason: "confirmation_required",
        relationshipId: null,
      };
    }
    const [existing] = await transaction
      .select({ id: entityRelationships.id })
      .from(entityRelationships)
      .where(
        and(
          eq(entityRelationships.subjectEntityId, input.subjectEntityId),
          eq(entityRelationships.relatedEntityId, input.relatedEntityId),
          eq(entityRelationships.relationshipType, relationshipType),
        ),
      )
      .limit(1);
    if (existing) {
      return {
        recorded: false,
        reason: "already_exists",
        relationshipId: existing.id,
      };
    }
    const [relationship] = await transaction
      .insert(entityRelationships)
      .values({
        subjectEntityId: input.subjectEntityId,
        relatedEntityId: input.relatedEntityId,
        relationshipType,
        status: input.status ?? "unknown",
        rationale,
        reviewStatus: "under_review",
        evidenceStatus: "unresolved",
      })
      .returning({ id: entityRelationships.id });
    if (!relationship) throw new Error("Relationship could not be stored");
    await transaction.insert(auditEvents).values({
      actorUserId: input.initiatedByUserId ?? null,
      action: "source.identity.relationship_recorded",
      targetType: "entity",
      targetId: input.subjectEntityId,
      metadata: {
        relationshipId: relationship.id,
        relatedEntityId: input.relatedEntityId,
        relationshipType,
        status: input.status ?? "unknown",
        reviewerLabel: input.reviewerLabel ?? null,
        rule: publisherIdentityRule,
      },
    });
    return {
      recorded: true,
      reason: null,
      relationshipId: relationship.id,
    };
  });
}
