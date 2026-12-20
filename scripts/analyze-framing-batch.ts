import { stdout } from "node:process";
import { env } from "../src/server/env.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  clampFramingBatchLimit,
  framingBatchDefaultLimit,
  runFramingBatch,
  selectFramingBatchCandidates,
  type FramingBatchOutcome,
} from "../src/modules/framing/batch.ts";
import { GemmaModelProvider } from "../src/modules/agents/gemini-gemma.ts";
import { agentUsageLimitsFromEnvironment } from "../src/modules/agents/usage-limits.ts";
import {
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

function describeOutcome(outcome: FramingBatchOutcome): string {
  const detail =
    outcome.status === "created" || outcome.status === "cached"
      ? ` assessment=${outcome.assessmentId}`
      : outcome.message
        ? ` ${outcome.message}`
        : "";
  return `${outcome.contentItemId}: ${outcome.status}${detail}`;
}

runOperatorCommand("Framing batch analysis", async () => {
  const args = parseArguments(process.argv.slice(2), {
    limit: {},
    "dry-run": { flag: true },
  });
  const limit = clampFramingBatchLimit(
    args.limit ? Number(required(args, "limit")) : framingBatchDefaultLimit,
  );
  const dryRun = Boolean(args["dry-run"]);
  try {
    const candidates = await selectFramingBatchCandidates({ limit });
    stdout.write(
      `Selected ${candidates.length} article(s) for framing analysis (limit ${limit}${dryRun ? ", dry run" : ""}).\n`,
    );
    for (const candidate of candidates) {
      stdout.write(
        `- ${candidate.contentItemId} [${candidate.relevanceClassification}, ${candidate.reason}] ${candidate.title.slice(0, 120)}\n`,
      );
    }
    if (dryRun) return;
    if (!candidates.length) return;
    if (!env.GEMINI_API_KEY) {
      stdout.write(
        "GEMINI_API_KEY is not configured; no framing model calls were made.\n",
      );
      process.exitCode = 1;
      return;
    }
    const result = await runFramingBatch({
      candidates,
      model: new GemmaModelProvider({
        apiKey: env.GEMINI_API_KEY,
        modelIdentifier: env.GEMINI_MODEL,
      }),
      limits: agentUsageLimitsFromEnvironment(env),
      timeoutSeconds: env.AGENT_MODEL_TIMEOUT_SECONDS,
      onOutcome: (outcome) => stdout.write(`${describeOutcome(outcome)}\n`),
    });
    if (result.stopped) {
      stdout.write(
        `Stopped (${result.stopped.reason}): ${result.stopped.message}. ${result.stopped.unprocessed} article(s) were not processed.\n`,
      );
      process.exitCode = 1;
    }
  } finally {
    await closeDatabase();
  }
});
