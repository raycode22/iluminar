import { stdout } from "node:process";
import { closeDatabase } from "../src/server/db/index.ts";
import { recordEvidence } from "../src/modules/evidence/record.ts";
import {
  optional,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Evidence recording", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "source-url": { required: true },
    "content-item": {},
    type: { required: true },
    method: { required: true },
    collector: { required: true },
    excerpt: {},
    independence: {},
    directness: {},
  });
  try {
    const result = await recordEvidence({
      sourceUrl: required(args, "source-url"),
      contentItemId: optional(args, "content-item"),
      evidenceType: required(args, "type"),
      permittedExcerpt: optional(args, "excerpt"),
      independence: optional(args, "independence"),
      directness: optional(args, "directness"),
      provenance: {
        method: required(args, "method"),
        collector: required(args, "collector"),
        collectedAt: new Date(),
      },
      actorLabel: "local_operator",
    });
    stdout.write(
      `${result.created ? "Recorded" : "Already recorded"} evidence ${result.evidence.id} (${result.evidence.evidenceType}, review ${result.evidence.reviewStatus}).\n`,
    );
    stdout.write(
      `Content item: ${result.evidence.contentItemId ?? "none"}; source entity: ${result.evidence.sourceEntityId ?? "none"}.\n`,
    );
  } finally {
    await closeDatabase();
  }
});
