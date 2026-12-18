import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  normalizeCandidateEndpointUrl,
  parseSourceDirectoryCsv,
} from "@/modules/source-directory/csv";

describe("parseSourceDirectoryCsv", () => {
  it("preserves quoted commas, escaped quotes, blank rows, and empty fields", () => {
    const result = parseSourceDirectoryCsv(
      [
        "Name,Type,Coverage / focus,Website,RSS / feed URL,Feed status,Social presence / notes,Verification note,,Notes",
        '"A, Publisher",Digital news,"Quotes ""and"" commas",,https://example.test/feed.xml,Feedspot-listed (not tested),,,,""',
        ",,,,,,,,,",
        "Missing optional fields,Regional",
      ].join("\r\n"),
    );

    expect(result.parsedRows).toBe(3);
    expect(result.blankRows).toBe(1);
    expect(result.rejectedRows).toEqual([]);
    expect(result.records).toHaveLength(2);
    expect(result.records[0]).toMatchObject({
      name: "A, Publisher",
      coverageFocus: 'Quotes "and" commas',
      websiteUrl: "",
      feedUrl: "https://example.test/feed.xml",
      feedStatus: "Feedspot-listed (not tested)",
      rawCells: expect.arrayContaining([""]),
    });
    expect(result.missingFields.websiteUrl).toBe(2);
    expect(result.missingFields.feedUrl).toBe(1);
  });

  it("rejects duplicate names and non-empty unnamed columns", () => {
    const result = parseSourceDirectoryCsv(
      [
        "Name,Type,,Website",
        "One,Regional,,",
        " one ,Other,,",
        "Two,Regional,unexpected,",
      ].join("\n"),
    );

    expect(result.records.map((record) => record.name)).toEqual(["One"]);
    expect(result.rejectedRows).toEqual([
      { rowNumber: 3, reason: "Duplicate source name: one" },
      {
        rowNumber: 4,
        reason: "Row contains a value under an unnamed CSV column",
      },
    ]);
  });

  it("reports the supplied research CSV without changing it", async () => {
    const csv = await readFile(
      "data/source-directory/Philippine News Sources Directory - Directory.csv",
      "utf8",
    );
    const result = parseSourceDirectoryCsv(csv);

    expect(result.parsedRows).toBe(78);
    expect(result.blankRows).toBe(2);
    expect(result.records).toHaveLength(76);
    expect(result.rejectedRows).toEqual([]);
    expect(result.missingFields).toMatchObject({
      name: 0,
      sourceType: 0,
      coverageFocus: 0,
      websiteUrl: 4,
      feedUrl: 54,
      socialNotes: 50,
      verificationNote: 0,
      notes: 73,
    });
    const inquirerRecord = result.records.find(
      (record) => record.name === "Philippine Daily Inquirer",
    );
    expect(inquirerRecord?.feedStatus).toContain("Live-tested");
    expect(inquirerRecord?.verificationNote).toContain("Feed fetched");
  });
});

describe("normalizeCandidateEndpointUrl", () => {
  it("normalizes public HTTP URLs and rejects credentials or other schemes", () => {
    expect(
      normalizeCandidateEndpointUrl("HTTPS://EXAMPLE.TEST:443/feed#latest"),
    ).toBe("https://example.test/feed");
    expect(() =>
      normalizeCandidateEndpointUrl("https://user:pass@example.test/feed"),
    ).toThrow("Endpoint URLs must not contain credentials");
    expect(() => normalizeCandidateEndpointUrl("file:///etc/passwd")).toThrow(
      "Only HTTP and HTTPS endpoint URLs are supported",
    );
  });
});
