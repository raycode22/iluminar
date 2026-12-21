import { z } from "zod";

const maximumCsvBytes = 2_000_000;
const maximumCsvRows = 10_000;
const maximumCsvColumns = 50;

const sourceDirectoryRecordSchema = z.object({
  name: z.string().trim().min(1).max(300),
  sourceType: z.string().max(300),
  coverageFocus: z.string().max(10_000),
  websiteUrl: z.string().max(2048),
  feedUrl: z.string().max(2048),
  feedStatus: z.string().max(1000),
  socialNotes: z.string().max(5000),
  verificationNote: z.string().max(5000),
  notes: z.string().max(10_000),
  rawHeaders: z.array(z.string().max(1000)).max(maximumCsvColumns),
  rawCells: z.array(z.string().max(20_000)).max(maximumCsvColumns),
  rowNumber: z.number().int().positive(),
});

export type SourceDirectoryCsvRecord = z.infer<
  typeof sourceDirectoryRecordSchema
>;

export type SourceDirectoryCsvReject = {
  rowNumber: number;
  reason: string;
};

export type SourceDirectoryCsvResult = {
  headers: string[];
  records: SourceDirectoryCsvRecord[];
  parsedRows: number;
  blankRows: number;
  rejectedRows: SourceDirectoryCsvReject[];
  missingFields: Record<string, number>;
  typeCounts: Record<string, number>;
  feedStatusCounts: Record<string, number>;
};

const fieldHeaders = {
  name: "name",
  sourceType: "type",
  coverageFocus: "coverage / focus",
  websiteUrl: "website",
  feedUrl: "rss / feed url",
  feedStatus: "feed status",
  socialNotes: "social presence / notes",
  verificationNote: "verification note",
  notes: "notes",
} as const;

type FieldName = keyof typeof fieldHeaders;

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export function parseCsvRows(input: string): string[][] {
  const contents = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let closedQuote = false;

  const finishField = () => {
    row.push(field);
    field = "";
    closedQuote = false;
  };
  const finishRow = () => {
    finishField();
    rows.push(row);
    row = [];
    if (rows.length > maximumCsvRows + 1) {
      throw new Error(`CSV exceeds the ${maximumCsvRows} row limit`);
    }
  };

  for (let index = 0; index < contents.length; index += 1) {
    const character = contents[index];
    if (inQuotes) {
      if (character === '"') {
        if (contents[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          closedQuote = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (closedQuote) {
      if (character === ",") {
        finishField();
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && contents[index + 1] === "\n") index += 1;
        finishRow();
      } else if (!/\s/.test(character)) {
        throw new Error(`Unexpected character after quoted field at ${index}`);
      }
      continue;
    }

    if (character === '"' && field.length === 0) {
      inQuotes = true;
    } else if (character === '"') {
      throw new Error(`Unexpected quote inside unquoted field at ${index}`);
    } else if (character === ",") {
      finishField();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && contents[index + 1] === "\n") index += 1;
      finishRow();
    } else {
      field += character;
    }
  }

  if (inQuotes) throw new Error("CSV ends inside a quoted field");
  if (row.length > 0 || field.length > 0 || closedQuote) finishRow();
  return rows;
}

export function normalizeSourceName(name: string): string {
  return name
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("en");
}

function increment(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

export function parseSourceDirectoryCsv(
  input: string,
): SourceDirectoryCsvResult {
  if (Buffer.byteLength(input, "utf8") > maximumCsvBytes) {
    throw new Error(`CSV exceeds the ${maximumCsvBytes} byte limit`);
  }

  const parsedRows = parseCsvRows(input);
  const headers = parsedRows.shift();
  if (!headers?.length) throw new Error("CSV is empty");
  if (headers.length > maximumCsvColumns) {
    throw new Error(`CSV exceeds the ${maximumCsvColumns} column limit`);
  }

  const normalizedHeaders = headers.map(normalizeHeader);
  const indexes = new Map<string, number>();
  for (const [index, header] of normalizedHeaders.entries()) {
    if (!header) continue;
    if (indexes.has(header)) throw new Error(`Duplicate CSV header: ${header}`);
    indexes.set(header, index);
  }
  if (!indexes.has(fieldHeaders.name)) {
    throw new Error("CSV must include a Name column");
  }

  const records: SourceDirectoryCsvRecord[] = [];
  const rejectedRows: SourceDirectoryCsvReject[] = [];
  const missingFields = Object.fromEntries(
    Object.keys(fieldHeaders).map((field) => [field, 0]),
  );
  const typeCounts: Record<string, number> = {};
  const feedStatusCounts: Record<string, number> = {};
  const seenNames = new Set<string>();
  let blankRows = 0;

  for (const [index, cells] of parsedRows.entries()) {
    const rowNumber = index + 2;
    if (cells.every((cell) => cell.trim() === "")) {
      blankRows += 1;
      continue;
    }

    if (cells.length > headers.length) {
      rejectedRows.push({
        rowNumber,
        reason: "Row contains cells beyond the CSV header",
      });
      continue;
    }

    const rawCells = headers.map((_, cellIndex) => cells[cellIndex] ?? "");
    const unnamedColumns = normalizedHeaders
      .map((header, cellIndex) => ({ header, cellIndex }))
      .filter(({ header }) => !header);
    if (
      unnamedColumns.some(
        ({ cellIndex }) => (rawCells[cellIndex] ?? "").trim() !== "",
      )
    ) {
      rejectedRows.push({
        rowNumber,
        reason: "Row contains a value under an unnamed CSV column",
      });
      continue;
    }

    const values: Record<FieldName, string> = {
      name: "",
      sourceType: "",
      coverageFocus: "",
      websiteUrl: "",
      feedUrl: "",
      feedStatus: "",
      socialNotes: "",
      verificationNote: "",
      notes: "",
    };
    for (const [field, header] of Object.entries(fieldHeaders) as [
      FieldName,
      (typeof fieldHeaders)[FieldName],
    ][]) {
      const cellIndex = indexes.get(header);
      values[field] =
        cellIndex === undefined ? "" : (rawCells[cellIndex] ?? "");
      if (!values[field].trim()) increment(missingFields, field);
    }

    const result = sourceDirectoryRecordSchema.safeParse({
      ...values,
      rawHeaders: headers,
      rawCells,
      rowNumber,
    });
    if (!result.success) {
      rejectedRows.push({
        rowNumber,
        reason: result.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; "),
      });
      continue;
    }

    const sourceKey = normalizeSourceName(result.data.name);
    if (seenNames.has(sourceKey)) {
      rejectedRows.push({
        rowNumber,
        reason: `Duplicate source name: ${result.data.name}`,
      });
      continue;
    }
    seenNames.add(sourceKey);
    records.push(result.data);

    increment(typeCounts, result.data.sourceType.trim() || "(blank)");
    increment(feedStatusCounts, result.data.feedStatus.trim() || "(blank)");
  }

  return {
    headers,
    records,
    parsedRows: parsedRows.length,
    blankRows,
    rejectedRows,
    missingFields,
    typeCounts,
    feedStatusCounts,
  };
}

export function normalizeCandidateEndpointUrl(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only HTTP and HTTPS endpoint URLs are supported");
  }
  if (url.username || url.password) {
    throw new Error("Endpoint URLs must not contain credentials");
  }
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  if (
    (url.protocol === "https:" && url.port === "443") ||
    (url.protocol === "http:" && url.port === "80")
  ) {
    url.port = "";
  }
  return url.toString();
}
