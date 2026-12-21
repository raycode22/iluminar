import { stdout } from "node:process";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  registerDefaultAgents,
  type DefaultAgentRegistration,
} from "../src/modules/agents/default-roster-registration.ts";
import {
  parseArguments,
  repeated,
  runOperatorCommand,
} from "./operator-common.ts";

function printTable(rows: DefaultAgentRegistration[]): void {
  const header = ["KEY", "ACTIVE", "AUTONOMY", "CAPABILITIES"];
  const body = rows.map((row) => [
    row.agentKey,
    row.active ? "yes" : "no",
    row.autonomyLevel,
    row.allowedCapabilities.length > 0
      ? row.allowedCapabilities.join(", ")
      : "-",
  ]);
  const widths = header.map((cell, index) =>
    Math.max(cell.length, ...body.map((row) => row[index].length)),
  );
  const format = (cells: string[]) =>
    cells.map((cell, index) => cell.padEnd(widths[index])).join("  ");
  stdout.write(`${format(header)}\n`);
  for (const row of body) stdout.write(`${format(row)}\n`);
}

runOperatorCommand("Default agent registration", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "dry-run": { flag: true },
    activate: { flag: true },
    only: { repeatable: true },
  });
  const dryRun = Boolean(args["dry-run"]);
  try {
    const results = await registerDefaultAgents({
      dryRun,
      activate: Boolean(args.activate),
      only: repeated(args, "only"),
    });
    if (dryRun) {
      stdout.write("Dry run: no definitions or audit events were written.\n");
    }
    printTable(results);
  } finally {
    await closeDatabase();
  }
});
