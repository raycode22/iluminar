import { z } from "zod";
import { parseCsvRows } from "@/modules/source-directory/csv";

export const aggregatorCatalogPath =
  "data/Philippine_News_Sources_Aggregator_Ready_2026.csv";

export const tier1Label = "Tier 1 - Native RSS / API Ready";
export const tier2Label = "Tier 2 - Google News RSS Bridge";
export const tier3Label = "Tier 3 - Excluded / Defunct";

export const aggregatorTierSchema = z.enum([
  tier1Label,
  tier2Label,
  tier3Label,
]);
export type AggregatorTier = z.infer<typeof aggregatorTierSchema>;

export const nativeRssIngestion = "Native RSS/XML";
export const googleNewsIngestion = "Google News RSS Bridge";

/**
 * Host that was compromised with injected spam (Dec 2026). It must never be
 * fetched, not even as a fallback, so any catalog row carrying it is rejected.
 */
export const hardBlockedHostname = "gso.phivolcs.dost.gov.ph";

export function isHardBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, "");
  return (
    normalized === hardBlockedHostname ||
    normalized.endsWith(`.${hardBlockedHostname}`)
  );
}

export type AggregatorCatalogRejectionCode =
  "tier3_excluded" | "security_hard_block" | "invalid_row" | "invalid_url";

export type AggregatorCatalogRejection = {
  rowNumber: number;
  outletName: string;
  code: AggregatorCatalogRejectionCode;
  detail: string;
};

export type AggregatorCatalogEntry = {
  rowNumber: number;
  outletName: string;
  category: string;
  tier: AggregatorTier;
  recommendedIngestion: string;
  nativeFeedUrl: string | null;
  googleNewsBridgeUrl: string | null;
  primaryWebsite: string;
  coverageFocus: string;
};

export type AggregatorCatalogSummary = {
  dataRows: number;
  acceptedEntries: number;
  excludedTier3: number;
  rejectedHardBlock: number;
  rejectedInvalidRow: number;
  rejectedInvalidUrl: number;
  tierCounts: Record<string, number>;
  categoryCounts: Record<string, number>;
  nativeFeedEntries: number;
  bridgeFeedEntries: number;
  entriesWithoutFetchableUrl: number;
};

export type AggregatorCatalog = {
  entries: AggregatorCatalogEntry[];
  rejections: AggregatorCatalogRejection[];
  summary: AggregatorCatalogSummary;
};

export class AggregatorCatalogError extends Error {
  constructor(
    readonly code: "empty_csv" | "missing_headers" | "malformed_csv",
    message: string,
  ) {
    super(message);
    this.name = "AggregatorCatalogError";
  }
}

const columnNames = {
  tier: "Tier",
  category: "Category",
  subType: "Sub_Type",
  outletName: "Outlet_Name",
  primaryWebsite: "Primary_Website",
  secondaryPortal: "Secondary_Portal",
  recommendedIngestion: "Recommended_Ingestion",
  nativeFeedUrl: "Native_Feed_or_API_URL",
  googleNewsBridgeUrl: "Google_News_RSS_Bridge",
  feedStatus: "Feed_Status",
  siteStatus: "Site_Status_Dec2026",
  coverageFocus: "Coverage_Focus",
  socialNotes: "Social_and_Notes",
  verificationNote: "Verification_Note",
  securityAndOpsFlag: "Security_and_Ops_Flag",
} as const;

const catalogRowSchema = z.object({
  tier: aggregatorTierSchema,
  category: z.string().trim().max(300),
  subType: z.string().trim().max(300),
  outletName: z.string().trim().min(1).max(300),
  primaryWebsite: z.string().trim().max(2048),
  secondaryPortal: z.string().trim().max(2048),
  recommendedIngestion: z.string().trim().max(200),
  nativeFeedUrl: z.string().trim().max(2048),
  googleNewsBridgeUrl: z.string().trim().max(2048),
  feedStatus: z.string().trim().max(5_000),
  siteStatus: z.string().trim().max(5_000),
  coverageFocus: z.string().trim().max(20_000),
  socialNotes: z.string().trim().max(20_000),
  verificationNote: z.string().trim().max(20_000),
  securityAndOpsFlag: z.string().trim().max(20_000),
});

type CatalogRow = z.infer<typeof catalogRowSchema>;

function parseHttpUrl(value: string): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** `site:` targets inside a Google News bridge query, e.g. `site:a.com/path`. */
function bridgeSiteHosts(value: string): string[] {
  const url = parseHttpUrl(value);
  if (!url) return [];
  const query = url.searchParams.get("q") ?? "";
  return [...query.matchAll(/site:([^\s()]+)/gi)]
    .map((match) => match[1].split("/")[0].toLowerCase().replace(/\.$/, ""))
    .filter((host) => host.length > 0);
}

function blockedHost(
  urls: { label: string; value: string }[],
): { label: string; host: string } | null {
  for (const { label, value } of urls) {
    if (!value) continue;
    const url = parseHttpUrl(value);
    if (url && isHardBlockedHostname(url.hostname)) {
      return { label, host: url.hostname.toLowerCase() };
    }
    if (label === columnNames.googleNewsBridgeUrl) {
      const blocked = bridgeSiteHosts(value).find(isHardBlockedHostname);
      if (blocked) return { label, host: blocked };
    }
  }
  return null;
}

function invalidUrlLabel(
  urls: { label: string; value: string }[],
): string | null {
  for (const { label, value } of urls) {
    if (value && !parseHttpUrl(value)) return label;
  }
  return null;
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/**
 * Parses the aggregator-ready catalog CSV. The UTF-8 BOM is stripped, rows are
 * validated with Zod, Tier 3 rows are excluded, and any row touching the
 * hard-blocked PHIVOLCS host is rejected before it can yield a fetchable URL.
 */
export function parseAggregatorCatalog(csv: string): AggregatorCatalog {
  const contents = csv.replace(/^\uFEFF/, "");
  let rows: string[][];
  try {
    rows = parseCsvRows(contents);
  } catch (error) {
    throw new AggregatorCatalogError(
      "malformed_csv",
      error instanceof Error ? error.message : "CSV could not be parsed",
    );
  }
  const header = rows.shift();
  if (!header || header.every((cell) => cell.trim() === "")) {
    throw new AggregatorCatalogError("empty_csv", "CSV is empty");
  }
  const normalizedHeaders = header.map((cell) =>
    cell.replace(/^\uFEFF/, "").trim(),
  );
  const indexes = new Map(
    normalizedHeaders.map((name, index) => [name, index] as const),
  );
  const missing = Object.values(columnNames).filter(
    (name) => !indexes.has(name),
  );
  if (missing.length > 0) {
    throw new AggregatorCatalogError(
      "missing_headers",
      `CSV is missing required columns: ${missing.join(", ")}`,
    );
  }

  const entries: AggregatorCatalogEntry[] = [];
  const rejections: AggregatorCatalogRejection[] = [];
  const summary: AggregatorCatalogSummary = {
    dataRows: 0,
    acceptedEntries: 0,
    excludedTier3: 0,
    rejectedHardBlock: 0,
    rejectedInvalidRow: 0,
    rejectedInvalidUrl: 0,
    tierCounts: {},
    categoryCounts: {},
    nativeFeedEntries: 0,
    bridgeFeedEntries: 0,
    entriesWithoutFetchableUrl: 0,
  };

  for (const [index, cells] of rows.entries()) {
    const rowNumber = index + 2;
    if (cells.every((cell) => cell.trim() === "")) continue;
    summary.dataRows += 1;
    const outletName = (
      cells[indexes.get(columnNames.outletName)!] ?? ""
    ).trim();

    const rawRow: Record<string, string> = {};
    for (const [field, column] of Object.entries(columnNames) as [
      keyof CatalogRow,
      string,
    ][]) {
      rawRow[field] = cells[indexes.get(column)!] ?? "";
    }

    const parsed = catalogRowSchema.safeParse(rawRow);
    if (!parsed.success) {
      summary.rejectedInvalidRow += 1;
      rejections.push({
        rowNumber,
        outletName,
        code: "invalid_row",
        detail: parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
      });
      continue;
    }
    const row = parsed.data;
    increment(summary.tierCounts, row.tier);

    if (row.tier === tier3Label) {
      summary.excludedTier3 += 1;
      rejections.push({
        rowNumber,
        outletName: row.outletName,
        code: "tier3_excluded",
        detail: "Tier 3 rows are excluded from ingestion",
      });
      continue;
    }

    const urls = [
      { label: columnNames.primaryWebsite, value: row.primaryWebsite },
      { label: columnNames.secondaryPortal, value: row.secondaryPortal },
      { label: columnNames.nativeFeedUrl, value: row.nativeFeedUrl },
      {
        label: columnNames.googleNewsBridgeUrl,
        value: row.googleNewsBridgeUrl,
      },
    ];
    const blocked = blockedHost(urls);
    if (blocked) {
      summary.rejectedHardBlock += 1;
      rejections.push({
        rowNumber,
        outletName: row.outletName,
        code: "security_hard_block",
        detail: `${blocked.label} targets hard-blocked host ${blocked.host}`,
      });
      continue;
    }

    const invalid = invalidUrlLabel(urls);
    if (invalid) {
      summary.rejectedInvalidUrl += 1;
      rejections.push({
        rowNumber,
        outletName: row.outletName,
        code: "invalid_url",
        detail: `${invalid} is not an absolute HTTP(S) URL`,
      });
      continue;
    }

    const nativeFeedUrl = row.nativeFeedUrl || null;
    const googleNewsBridgeUrl = row.googleNewsBridgeUrl || null;
    if (nativeFeedUrl && row.recommendedIngestion === nativeRssIngestion) {
      summary.nativeFeedEntries += 1;
    }
    if (googleNewsBridgeUrl) summary.bridgeFeedEntries += 1;
    if (!nativeFeedUrl && !googleNewsBridgeUrl) {
      summary.entriesWithoutFetchableUrl += 1;
    }
    increment(summary.categoryCounts, row.category || "(blank)");
    summary.acceptedEntries += 1;
    entries.push({
      rowNumber,
      outletName: row.outletName,
      category: row.category,
      tier: row.tier,
      recommendedIngestion: row.recommendedIngestion,
      nativeFeedUrl,
      googleNewsBridgeUrl,
      primaryWebsite: row.primaryWebsite,
      coverageFocus: row.coverageFocus,
    });
  }

  return { entries, rejections, summary };
}
