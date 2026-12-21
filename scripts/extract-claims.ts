import { stderr, stdout } from "node:process";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { closeDatabase, db } from "../src/server/db/index.ts";
import { contentItems } from "../src/server/db/schema.ts";
import {
  createAssignedProvider,
  resolveModelAssignment,
} from "../src/modules/agents/model-routing.ts";
import { extractCandidateClaims } from "../src/modules/claims/extraction.ts";
import {
  clampClaimExtractionOperatorLimit,
  claimExtractionOperatorDefaultLimit,
  resolveClaimExtractionOperatorMode,
  runClaimExtractionOperator,
  type ClaimExtractionOperatorExtraction,
  type ClaimExtractionOperatorProviderResolution,
} from "../src/modules/claims/extraction-operator.ts";
import { createSubqClaimExtractor } from "../src/modules/claims/subq-extraction.ts";
import {
  optional,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

/**
 * Prints accepted candidates and bounded counters only. Article excerpts and
 * rejected candidate text are never echoed.
 */
function printExtraction(extraction: ClaimExtractionOperatorExtraction): void {
  stdout.write(
    `\n${extraction.contentItemId}: ${extraction.persisted ? "persisted" : "preview"}; candidates=${extraction.candidates.length} rejected=${extraction.rejected.length} recorded=${extraction.recorded.length}\n`,
  );
  for (const candidate of extraction.candidates) {
    stdout.write(
      `- claim ${candidate.index} [${candidate.confidence.toFixed(2)}] ${JSON.stringify(candidate.text)}\n`,
    );
    if (candidate.span) {
      stdout.write(`  span: ${JSON.stringify(candidate.span)}\n`);
    }
    if (candidate.reviewFlag) {
      stdout.write(`  review: ${candidate.reviewFlag}\n`);
    }
  }
  if (extraction.candidates.length === 0) {
    stdout.write("- no candidate claims\n");
  }
  for (const rejected of extraction.rejected) {
    stdout.write(
      `- rejected provider index ${rejected.providerIndex}: ${rejected.reason}\n`,
    );
  }
  for (const recorded of extraction.recorded) {
    stdout.write(
      `- recorded claim ${recorded.claimId} (${recorded.created ? "created" : "existing"}, ${recorded.reviewStatus})\n`,
    );
  }
}

runOperatorCommand("Claim extraction", async () => {
  const args = parseArguments(process.argv.slice(2), {
    article: {},
    limit: {},
    persist: { flag: true },
    "dry-run": { flag: true },
  });
  const articleId = optional(args, "article")
    ? z.uuid().parse(required(args, "article"))
    : undefined;
  const limit = clampClaimExtractionOperatorLimit(
    args.limit
      ? Number(required(args, "limit"))
      : claimExtractionOperatorDefaultLimit,
  );
  const mode = resolveClaimExtractionOperatorMode({
    dryRun: Boolean(args["dry-run"]),
    persist: Boolean(args.persist),
  });
  try {
    const result = await runClaimExtractionOperator({
      mode,
      limit,
      articleId,
      listTargets: ({ limit: boundedLimit, articleId: targetArticleId }) =>
        db
          .select({
            contentItemId: contentItems.id,
            title: contentItems.title,
          })
          .from(contentItems)
          .where(
            targetArticleId ? eq(contentItems.id, targetArticleId) : undefined,
          )
          .orderBy(
            desc(contentItems.publishedAt),
            desc(contentItems.collectedAt),
            desc(contentItems.id),
          )
          .limit(boundedLimit),
      resolveProvider:
        async (): Promise<ClaimExtractionOperatorProviderResolution> => {
          const assignment = await resolveModelAssignment("claim_extraction");
          if (assignment.providerKey !== "subq") {
            return {
              status: "unsupported_provider",
              providerKey: assignment.providerKey,
              message: `claim_extraction is assigned to ${assignment.providerKey} (${assignment.modelIdentifier}), not subq. This command only runs SubQ Snap and will not substitute another provider.`,
            };
          }
          const assigned = await createAssignedProvider(assignment);
          if (!("decisionProvider" in assigned)) {
            return {
              status: "unsupported_provider",
              providerKey: assigned.providerKey,
              message: `The ${assigned.providerKey} assignment cannot serve claim_extraction through SubQ Snap.`,
            };
          }
          return {
            status: "ready",
            providerKey: assigned.providerKey,
            provider: createSubqClaimExtractor(assigned.decisionProvider),
          };
        },
      extract: (input) => extractCandidateClaims(input),
    });
    stdout.write(
      `Mode ${result.mode}; ${result.targets.length} article(s) selected (limit ${result.limit}).\n`,
    );
    for (const target of result.targets) {
      stdout.write(`- ${target.contentItemId} ${target.title.slice(0, 120)}\n`);
    }
    if (result.mode === "dry_run") {
      stdout.write("Dry run: no model request was made.\n");
      return;
    }
    for (const extraction of result.extractions) {
      printExtraction(extraction);
    }
    if (result.stopped) {
      stderr.write(`${result.stopped.message}\n`);
      process.exitCode = 1;
    }
  } finally {
    await closeDatabase();
  }
});
