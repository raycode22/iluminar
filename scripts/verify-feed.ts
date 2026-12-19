import { stdout } from "node:process";
import { z } from "zod";
import { verifySourceFeed } from "../src/modules/source-directory/verify-feed.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Feed verification", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "endpoint-id": { required: true },
  });
  const endpointId = z.string().uuid().parse(required(args, "endpoint-id"));
  let result: Awaited<ReturnType<typeof verifySourceFeed>>;
  try {
    result = await verifySourceFeed(endpointId, {
      userId: null,
      ipHash: null,
    });
  } finally {
    await closeDatabase();
  }
  stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.kind !== "verified") {
    throw new Error(`Verification did not complete: ${result.kind}`);
  }
});
