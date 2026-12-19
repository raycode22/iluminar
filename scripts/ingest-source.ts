import { stdout } from "node:process";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { entities, sourceEndpoints } from "../src/server/db/schema.ts";
import {
  claimIngestionJob,
  enqueueIngestionJob,
  startIngestionJob,
} from "../src/modules/ingestion/jobs.ts";
import { executeFeedIngestion } from "../src/modules/ingestion/ingest-source.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  createLocalDatabase,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Controlled source ingestion", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "endpoint-id": { required: true },
    "idempotency-key": { required: true },
  });
  const endpointId = z.string().uuid().parse(required(args, "endpoint-id"));
  const idempotencyKey = z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9._:-]+$/)
    .parse(required(args, "idempotency-key"));

  const { client, db } = createLocalDatabase();
  try {
    const [endpoint] = await db
      .select()
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, endpointId))
      .limit(1);
    if (!endpoint) throw new Error("Source endpoint was not found");
    if (
      endpoint.status !== "active" ||
      endpoint.deactivatedAt ||
      endpoint.validationStatus !== "validated" ||
      !endpoint.termsReviewed
    ) {
      throw new Error(
        "The endpoint must be active, validated, and policy-reviewed before ingestion",
      );
    }
    const [entity] = await db
      .select({ name: entities.canonicalName })
      .from(entities)
      .where(eq(entities.id, endpoint.ownerEntityId))
      .limit(1);
    stdout.write(
      `Publisher: ${entity?.name ?? endpoint.ownerEntityId}\nFeed: ${endpoint.url}\nIdempotency key: ${idempotencyKey}\n`,
    );

    const now = new Date();
    const job = await enqueueIngestionJob(db, {
      endpointId,
      idempotencyKey: `local:${endpointId}:${idempotencyKey}`,
      scheduledAt: now,
      availableAt: now,
    });
    if (job.status !== "pending") {
      throw new Error(
        `Job ${job.id} is ${job.status}; this idempotency key was already processed`,
      );
    }
    const claim = await claimIngestionJob(db, job.id, now);
    if (!claim) throw new Error("The ingestion job could not be claimed");
    const started = await startIngestionJob(db, claim.job.id, claim.leaseToken);
    if (!started) throw new Error("The ingestion job lease was not accepted");

    const result = await executeFeedIngestion({
      endpoint,
      job: started,
      actor: { userId: null, label: "local_operator" },
    });
    stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) {
      throw new Error(
        `${result.errorCode ?? "INGESTION_FAILED"}: ${result.errorMessage ?? "ingestion failed"}`,
      );
    }
  } finally {
    await client.end();
    await closeDatabase();
  }
});
