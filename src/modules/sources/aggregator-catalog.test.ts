import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  aggregatorCatalogPath,
  isHardBlockedHostname,
  parseAggregatorCatalog,
  tier3Label,
} from "@/modules/sources/aggregator-catalog";

const headers = [
  "Tier",
  "Category",
  "Sub_Type",
  "Outlet_Name",
  "Primary_Website",
  "Secondary_Portal",
  "Recommended_Ingestion",
  "Native_Feed_or_API_URL",
  "Google_News_RSS_Bridge",
  "Feed_Status",
  "Site_Status_Dec2026",
  "Coverage_Focus",
  "Social_and_Notes",
  "Verification_Note",
  "Security_and_Ops_Flag",
];

function row(overrides: Partial<Record<string, string>> = {}): string {
  const values: Record<string, string> = {
    Tier: "Tier 1 - Native RSS / API Ready",
    Category: "News",
    Sub_Type: "Online",
    Outlet_Name: "Example News",
    Primary_Website: "https://example.com",
    Secondary_Portal: "",
    Recommended_Ingestion: "Native RSS/XML",
    Native_Feed_or_API_URL: "https://example.com/feed.xml",
    Google_News_RSS_Bridge:
      "https://news.google.com/rss/search?q=site%3Aexample.com&hl=en-PH&gl=PH&ceid=PH:en",
    Feed_Status: "",
    Site_Status_Dec2026: "",
    Coverage_Focus: "",
    Social_and_Notes: "",
    Verification_Note: "",
    Security_and_Ops_Flag: "",
    ...overrides,
  };
  return headers
    .map((header) => {
      const value = values[header] ?? "";
      return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    })
    .join(",");
}

function csv(rows: string[], bom = true): string {
  return `${bom ? "\uFEFF" : ""}${headers.join(",")}\n${rows.join("\n")}\n`;
}

describe("parseAggregatorCatalog", () => {
  it("strips the UTF-8 BOM and parses the shipped catalog", () => {
    const raw = readFileSync(aggregatorCatalogPath, "utf8");
    expect(raw.charCodeAt(0)).toBe(0xfeff);
    const catalog = parseAggregatorCatalog(raw);
    expect(catalog.summary.dataRows).toBe(78);
    expect(catalog.summary.acceptedEntries).toBe(75);
    expect(catalog.summary.excludedTier3).toBe(3);
    expect(catalog.summary.rejectedHardBlock).toBe(0);
    expect(catalog.entries[0]).toMatchObject({
      outletName: "ABS-CBN News",
      tier: "Tier 1 - Native RSS / API Ready",
      nativeFeedUrl: "https://news.abs-cbn.com/rss/mobile/latest-news",
    });
    expect(catalog.summary.nativeFeedEntries).toBe(31);
    expect(catalog.summary.bridgeFeedEntries).toBe(75);
  });

  it("excludes Tier 3 rows and reports the excluded count", () => {
    const catalog = parseAggregatorCatalog(
      csv([
        row({ Outlet_Name: "Active News" }),
        row({ Tier: tier3Label, Outlet_Name: "Defunct News" }),
      ]),
    );
    expect(catalog.entries.map((entry) => entry.outletName)).toEqual([
      "Active News",
    ]);
    expect(catalog.summary.excludedTier3).toBe(1);
    expect(catalog.summary.tierCounts[tier3Label]).toBe(1);
    expect(
      catalog.rejections.find(
        (rejection) => rejection.code === "tier3_excluded",
      ),
    ).toMatchObject({ outletName: "Defunct News" });
  });

  it.each([
    ["https://gso.phivolcs.dost.gov.ph/feed.xml"],
    ["https://mirror.gso.phivolcs.dost.gov.ph/feed.xml"],
  ])("hard-blocks the PHIVOLCS spam host %s", (nativeUrl) => {
    const catalog = parseAggregatorCatalog(
      csv([
        row({ Outlet_Name: "Blocked News", Native_Feed_or_API_URL: nativeUrl }),
        row({ Outlet_Name: "Safe News" }),
      ]),
    );
    expect(catalog.summary.rejectedHardBlock).toBe(1);
    expect(catalog.entries.map((entry) => entry.outletName)).toEqual([
      "Safe News",
    ]);
    expect(
      catalog.rejections.find(
        (rejection) => rejection.code === "security_hard_block",
      )?.detail,
    ).toContain("gso.phivolcs.dost.gov.ph");
    expect(
      catalog.entries.some(
        (entry) =>
          entry.nativeFeedUrl?.includes("gso.phivolcs") ||
          entry.googleNewsBridgeUrl?.includes("gso.phivolcs"),
      ),
    ).toBe(false);
  });

  it("hard-blocks a bridge query that targets the PHIVOLCS spam host", () => {
    const catalog = parseAggregatorCatalog(
      csv([
        row({
          Outlet_Name: "Bridge Blocked",
          Native_Feed_or_API_URL: "",
          Recommended_Ingestion: "Google News RSS Bridge",
          Google_News_RSS_Bridge:
            "https://news.google.com/rss/search?q=site%3Agso.phivolcs.dost.gov.ph&hl=en-PH&gl=PH&ceid=PH:en",
        }),
      ]),
    );
    expect(catalog.entries).toHaveLength(0);
    expect(catalog.summary.rejectedHardBlock).toBe(1);
  });

  it("rejects unknown tiers and non-HTTP URLs", () => {
    const catalog = parseAggregatorCatalog(
      csv([
        row({ Outlet_Name: "Unknown Tier", Tier: "Tier 9 - Unknown" }),
        row({
          Outlet_Name: "Bad URL",
          Native_Feed_or_API_URL: "ftp://example.com/feed",
        }),
      ]),
    );
    expect(catalog.entries).toHaveLength(0);
    expect(catalog.summary.rejectedInvalidRow).toBe(1);
    expect(catalog.summary.rejectedInvalidUrl).toBe(1);
  });

  it("treats only the blocked host and its subdomains as hard-blocked", () => {
    expect(isHardBlockedHostname("gso.phivolcs.dost.gov.ph")).toBe(true);
    expect(isHardBlockedHostname("GSO.Phivolcs.DOST.gov.ph.")).toBe(true);
    expect(isHardBlockedHostname("a.gso.phivolcs.dost.gov.ph")).toBe(true);
    expect(isHardBlockedHostname("phivolcs.dost.gov.ph")).toBe(false);
    expect(isHardBlockedHostname("gso.phivolcs.dost.gov.ph.evil.com")).toBe(
      false,
    );
  });
});
