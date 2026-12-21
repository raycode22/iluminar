import { stdout } from "node:process";
import { db, closeDatabase } from "../src/server/db/index.ts";
import { runRelevanceBackfill } from "../src/modules/articles/relevance-backfill.ts";
import {
  optional,
  parseArguments,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Relevance backfill", async () => {
  const args = parseArguments(process.argv.slice(2), {
    limit: {},
    "dry-run": { flag: true },
    reclassify: { flag: true },
  });
  const rawLimit = optional(args, "limit");
  const limit = rawLimit === undefined ? undefined : Number(rawLimit);
  if (limit !== undefined && !Number.isFinite(limit)) {
    throw new Error("--limit must be a number");
  }
  try {
    const result = await runRelevanceBackfill(db, {
      limit,
      dryRun: Boolean(args["dry-run"]),
      reclassify: Boolean(args.reclassify),
    });
    stdout.write(
      `Relevance backfill: mode=${result.mode}, limit=${result.limit}${result.dryRun ? ", dry run" : ""}.\n`,
    );
    for (const outcome of result.outcomes) {
      if (outcome.status === "skipped_reviewed") {
        stdout.write(
          `- ${outcome.contentItemId}: skipped (human review, ${outcome.classification ?? "unreviewed"})\n`,
        );
      } else if (outcome.status === "unchanged") {
        stdout.write(
          `- ${outcome.contentItemId}: unchanged (concurrent change)\n`,
        );
      } else {
        stdout.write(
          `- ${outcome.contentItemId}: ${outcome.classification} (confidence ${outcome.confidence})${outcome.quarantined ? " [quarantined]" : ""}${outcome.persisted ? "" : " [not persisted]"}\n`,
        );
      }
    }
    stdout.write(
      `Counts: confirmed=${result.counts.confirmed}, probable=${result.counts.probable}, uncertain=${result.counts.uncertain}, not_relevant=${result.counts.not_relevant}, skipped_reviewed=${result.counts.skippedReviewed}, unchanged=${result.counts.unchanged}.\n`,
    );
    stdout.write(
      `Persisted ${result.persisted} record(s); ${result.quarantined} quarantined as not_relevant.\n`,
    );
  } finally {
    await closeDatabase();
  }
});
