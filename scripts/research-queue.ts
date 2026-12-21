import { stdout } from "node:process";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  buildResearchQueue,
  summarizeResearchQueue,
} from "../src/modules/research/planner.ts";
import {
  optional,
  parseArguments,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Research queue", async () => {
  const args = parseArguments(process.argv.slice(2), {
    limit: {},
    subject: {},
    json: { flag: true },
  });
  try {
    const limitValue = optional(args, "limit");
    const items = await buildResearchQueue({
      limit: limitValue === undefined ? undefined : Number(limitValue),
      subjectEntityId: optional(args, "subject"),
    });
    const summary = summarizeResearchQueue(items);
    if (args.json) {
      stdout.write(`${JSON.stringify({ summary, items }, null, 2)}\n`);
      return;
    }
    stdout.write(
      `Research queue: ${summary.totalItems} item(s) — planning heuristic only, not an assessment of any publisher.\n`,
    );
    stdout.write(
      `Priority bands: high=${summary.byPriorityBand.high} medium=${summary.byPriorityBand.medium} low=${summary.byPriorityBand.low}\n`,
    );
    for (const item of items) {
      stdout.write(
        `\n${item.subjectName} [${item.priorityBand}] score ${item.priorityScore}\n`,
      );
      for (const reason of item.reasons) {
        stdout.write(
          `  - ${reason.kind} (+${reason.weight}): ${reason.observed}\n`,
        );
      }
      if (item.reasons.length === 0) {
        stdout.write("  - no observed planning gaps\n");
      }
      stdout.write(
        `  Evidence to seek: ${item.requiredEvidenceKinds.join(", ") || "none"}\n`,
      );
      stdout.write(
        `  Existing findings: ${item.existingFindings.total} total, ${item.existingFindings.verified} verified, ${item.existingFindings.open} open, ${item.existingFindings.rejected} rejected; priority credit -${item.existingFindings.creditApplied}\n`,
      );
    }
    const reasonCounts = Object.entries(summary.byReason)
      .filter(([, count]) => count > 0)
      .map(([kind, count]) => `${kind}=${count}`)
      .join(", ");
    stdout.write(`\nReason counts: ${reasonCounts || "none"}\n`);
    stdout.write(`${summary.disclosure}\n`);
  } finally {
    await closeDatabase();
  }
});
