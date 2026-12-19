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
