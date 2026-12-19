import { stdout } from "node:process";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { entities } from "../src/server/db/schema.ts";
import { normalizeSourceFeedConfig } from "../src/modules/ingestion/source-config.ts";
import { registerRssSource } from "../src/modules/source-operations/registration.ts";
import {
  createLocalDatabase,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Source registration", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "entity-id": { required: true },
    url: { required: true },
    "poll-interval-seconds": {},
    language: {},
  });
  const ownerEntityId = z.string().uuid().parse(required(args, "entity-id"));
  const { client, db } = createLocalDatabase();
  try {
    const [entity] = await db
      .select({ id: entities.id, name: entities.canonicalName })
      .from(entities)
      .where(eq(entities.id, ownerEntityId))
      .limit(1);
    if (!entity) throw new Error("Source entity was not found");
    const config = normalizeSourceFeedConfig({
      ownerEntityId,
      url: required(args, "url"),
      pollIntervalSeconds: args["poll-interval-seconds"]
        ? Number(required(args, "poll-interval-seconds"))
        : 3600,
      termsReviewed: false,
      language: args.language ? required(args, "language") : undefined,
    });
    const result = await registerRssSource(db, config);
    if (result.kind === "conflict") {
      throw new Error(
        "This endpoint URL is already registered to another source entity",
      );
    }
    stdout.write(
      `Publisher: ${entity.name}\nEndpoint ${result.row.id}: ${result.kind === "created" ? "registered" : "already registered"} at ${result.row.url}\n`,
    );
  } finally {
    await client.end();
  }
});
