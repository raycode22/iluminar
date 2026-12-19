import { stdout } from "node:process";
import { z } from "zod";
import { db, closeDatabase } from "../src/server/db/index.ts";
import { auditEvents, ingestionProviders } from "../src/server/db/schema.ts";
import { providerAdapters } from "../src/modules/providers/registry.ts";
import { providerKeys } from "../src/modules/providers/types.ts";
import {
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Provider configuration", async () => {
  const args = parseArguments(process.argv.slice(2), {
    provider: { required: true },
    enabled: {},
    eligibility: {},
  });
  const providerKey = z.enum(providerKeys).parse(required(args, "provider"));
  const adapter = providerAdapters[providerKey];
  const enabled = args.enabled
    ? z.enum(["true", "false"]).parse(required(args, "enabled")) === "true"
    : false;
  const requestedEligibility = args.eligibility
    ? z
        .enum(["development_only", "production_eligible"])
        .parse(required(args, "eligibility"))
    : "development_only";
  // NewsAPI.org's Developer plan is development and testing only.
  const eligibility =
    providerKey === "newsapi_org" ? "development_only" : requestedEligibility;
  if (
    providerKey === "newsapi_org" &&
    requestedEligibility === "production_eligible"
  ) {
    stdout.write(
      "NewsAPI.org remains development-only under its Developer plan.\n",
    );
  }
  try {
    await db
      .insert(ingestionProviders)
      .values({
        providerKey,
        displayName: adapter.displayName,
        enabled,
        eligibility,
        docsUrl: adapter.docsUrl,
      })
      .onConflictDoUpdate({
        target: ingestionProviders.providerKey,
        set: {
          enabled,
          eligibility,
          displayName: adapter.displayName,
          docsUrl: adapter.docsUrl,
          lastConfiguredAt: new Date(),
        },
      });
    await db.insert(auditEvents).values({
      actorUserId: null,
      action: "provider.configure.local_operator",
      targetType: "ingestion_provider",
      targetId: providerKey,
      metadata: {
        invocationSource: "local_operator",
        enabled,
        eligibility,
        requestedEligibility,
      },
    });
    stdout.write(
      `${adapter.displayName}: enabled=${enabled}, eligibility=${eligibility}. Credential is read only from the environment.\n`,
    );
  } finally {
    await closeDatabase();
  }
});
