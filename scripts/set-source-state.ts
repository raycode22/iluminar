import { stdout } from "node:process";
import { z } from "zod";
import { setSourceActivationState } from "../src/modules/source-operations/approval.ts";
import {
  createLocalDatabase,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Source state change", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "endpoint-id": { required: true },
    state: { required: true },
    reason: { required: true },
    "reviewer-label": { required: true },
  });
  const endpointId = z.string().uuid().parse(required(args, "endpoint-id"));
  const state = z
    .enum(["active", "inactive", "suspended"])
    .parse(required(args, "state"));
  const reason = z.string().trim().min(10).parse(required(args, "reason"));
  const reviewerLabel = required(args, "reviewer-label").slice(0, 200);

  const { client, db } = createLocalDatabase();
  try {
    const result = await setSourceActivationState(db, {
      endpointId,
      nextState: state,
      reason,
      reviewerLabel,
    });
    if (result.kind !== "updated") throw new Error(result.message);
    stdout.write(
      `Endpoint ${result.endpointId}: ${result.previousState} -> ${result.nextState}.\n`,
    );
  } finally {
    await client.end();
  }
});
