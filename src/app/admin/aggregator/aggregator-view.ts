import {
  hardBlockedHostname,
  isHardBlockedHostname,
  tier1Label,
  tier2Label,
  tier3Label,
  type AggregatorCatalog,
  type AggregatorCatalogEntry,
} from "@/modules/sources/aggregator-catalog";
import { parseCsvRows } from "@/modules/source-directory/csv";

/**
 * Presentation-only helpers for the aggregator catalog page. Catalog
 * acceptance, tiering, rejection, and URL policy all come from
 * `@/modules/sources/aggregator-catalog`; nothing here re-implements them.
 */

export type AggregatorTierOption = { value: string; label: string };

/** Columns Core's catalog entry deliberately leaves out of its data model. */
export type AggregatorDisplayFields = {
  subType: string;
  feedStatus: string;
  securityFlag: string;
};

export type AggregatorTableRow = {
  rowNumber: number;
  outletName: string;
  category: string;
  tier: string;
  tierLabel: string;
  tierLevel: 1 | 2 | 3 | null;
  recommendedIngestion: string;
  nativeFeedUrl: string;
  nativeHref: string | null;
  nativeMentionsHardBlockedHost: boolean;
  bridgeFeedUrl: string;
  bridgeHref: string | null;
  bridgeMentionsHardBlockedHost: boolean;
  primaryWebsite: string;
  coverageFocus: string;
  subType: string;
  feedStatus: string;
  securityFlag: string;
  securityMentionsHardBlockedHost: boolean;
};

export function tierLevel(tier: string): 1 | 2 | 3 | null {
  if (tier === tier1Label) return 1;
  if (tier === tier2Label) return 2;
  if (tier === tier3Label) return 3;
  return null;
}

/**
 * Returns a usable href only for http(s) URLs whose host is not hard-blocked.
 * Everything else stays plain text in the interface.
 */
export function safeExternalHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (isHardBlockedHostname(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** True when free text or a URL mentions the hard-blocked PHIVOLCS host. */
export function mentionsHardBlockedHost(value: string): boolean {
  if (!value) return false;
  if (value.toLowerCase().includes(hardBlockedHostname)) return true;
  try {
    return isHardBlockedHostname(new URL(value).hostname);
  } catch {
    return false;
  }
}

/**
 * Display-only enrichment. Core's entry does not carry Sub_Type, Feed_Status,
 * or Security_and_Ops_Flag, so they are read with the generic CSV row parser
 * and joined by row number. They are never used for acceptance, rejection, or
 * URL decisions, and every value is rendered as text.
 */
export function readDisplayOnlyFields(
  csv: string,
): Map<number, AggregatorDisplayFields> {
  const rows = parseCsvRows(csv);
  const header = rows.shift();
  const fields = new Map<number, AggregatorDisplayFields>();
  if (!header) return fields;

  const indexes = new Map(
    header.map((name, index) => [name.replace(/^\uFEFF/, "").trim(), index]),
  );
  const cell = (cells: string[], name: string): string => {
    const index = indexes.get(name);
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };

  for (const [index, cells] of rows.entries()) {
    fields.set(index + 2, {
      subType: cell(cells, "Sub_Type"),
      feedStatus: cell(cells, "Feed_Status"),
      securityFlag: cell(cells, "Security_and_Ops_Flag"),
    });
  }
  return fields;
}

export function buildTableRows(
  catalog: AggregatorCatalog,
  display: Map<number, AggregatorDisplayFields>,
): AggregatorTableRow[] {
  return catalog.entries.map((entry) => {
    const fields = display.get(entry.rowNumber);
    return {
      rowNumber: entry.rowNumber,
      outletName: entry.outletName,
      category: entry.category,
      tier: entry.tier,
      tierLabel: entry.tier,
      tierLevel: tierLevel(entry.tier),
      recommendedIngestion: entry.recommendedIngestion,
      nativeFeedUrl: entry.nativeFeedUrl ?? "",
      nativeHref: safeExternalHref(entry.nativeFeedUrl ?? ""),
      nativeMentionsHardBlockedHost: mentionsHardBlockedHost(
        entry.nativeFeedUrl ?? "",
      ),
      bridgeFeedUrl: entry.googleNewsBridgeUrl ?? "",
      bridgeHref: safeExternalHref(entry.googleNewsBridgeUrl ?? ""),
      bridgeMentionsHardBlockedHost: mentionsHardBlockedHost(
        entry.googleNewsBridgeUrl ?? "",
      ),
      primaryWebsite: entry.primaryWebsite,
      coverageFocus: entry.coverageFocus,
      subType: fields?.subType ?? "",
      feedStatus: fields?.feedStatus ?? "",
      securityFlag: fields?.securityFlag ?? "",
      securityMentionsHardBlockedHost: mentionsHardBlockedHost(
        `${entry.primaryWebsite} ${fields?.securityFlag ?? ""}`,
      ),
    };
  });
}

export function categoryOptions(entries: AggregatorCatalogEntry[]): string[] {
  return [
    ...new Set(entries.map((entry) => entry.category).filter(Boolean)),
  ].sort((left, right) => left.localeCompare(right));
}

export function tierOptions(
  entries: AggregatorCatalogEntry[],
): AggregatorTierOption[] {
  const present = new Set(entries.map((entry) => entry.tier));
  const allTiers = [tier1Label, tier2Label, tier3Label] as const;
  return allTiers
    .filter((tier) => present.has(tier))
    .map((tier) => ({ value: tier, label: tier }));
}
