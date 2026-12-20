import { stdout } from "node:process";
import { z } from "zod";
import { cleanupAuthArtifacts } from "../src/modules/auth/retention.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  optional,
  parseArguments,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Auth artifact prune", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "batch-size": {},
  });
  const batchSize = optional(args, "batch-size")
    ? z.coerce
        .number()
        .int()
        .min(1)
        .max(1000)
        .parse(optional(args, "batch-size"))
    : undefined;

  try {
    const result = await cleanupAuthArtifacts({
      force: true,
      batchSize,
    });
    if (result.skipped) {
      stdout.write("Auth artifact cleanup was skipped.\n");
      return;
    }
    stdout.write(
      `Pruned ${result.loginAttempts} login attempt(s), ${result.rateWindows} rate-window row(s), and ${result.sessions} session(s).\n`,
    );
  } finally {
    await closeDatabase();
  }
});
