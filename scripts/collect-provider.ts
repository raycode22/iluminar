import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase } from "../src/server/db/index.ts";
import { collectFromProvider } from "../src/modules/providers/collect.ts";
import { providerKeys } from "../src/modules/providers/types.ts";
import {
  optional,
  parseArguments,
  repeated,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Provider collection", async () => {
  const args = parseArguments(process.argv.slice(2), {
    provider: { required: true },
    "publisher-domain": { repeatable: true },
    "page-size": {},
    production: {},
    "window-hours": {},
  });
  const providerKey = z.enum(providerKeys).parse(required(args, "provider"));
  try {
    const result = await collectFromProvider(providerKey, {
      publisherDomains: repeated(args, "publisher-domain"),
      pageSize: optional(args, "page-size")
        ? Number(required(args, "page-size"))
        : undefined,
      production: Boolean(optional(args, "production")),
      windowHours: optional(args, "window-hours")
        ? Number(required(args, "window-hours"))
        : undefined,
    });
    stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (result.status === "failed") process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
});
