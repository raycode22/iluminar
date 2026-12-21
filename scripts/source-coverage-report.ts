import { stdout } from "node:process";
import { closeDatabase } from "../src/server/db/index.ts";
import { getSourceCoverageReport } from "../src/modules/source-operations/coverage-report.ts";
import {
  optional,
  parseArguments,
  runOperatorCommand,
} from "./operator-common.ts";

function percentage(value: number | null): string {
  return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
}

runOperatorCommand("Source coverage", async () => {
  const args = parseArguments(process.argv.slice(2), {
    "window-days": {},
    json: { flag: true },
  });
  try {
    const report = await getSourceCoverageReport({
      windowDays: optional(args, "window-days")
        ? Number(optional(args, "window-days"))
        : undefined,
    });
    if (args.json) {
      stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      return;
    }
    const { totals } = report;
    stdout.write(
      `Window: ${report.window.start.toISOString()} to ${report.window.end.toISOString()} (${report.window.days} days)\n`,
    );
    stdout.write(`Method: ${report.methodVersion}\n`);
    stdout.write(`Registered RSS/Atom sources: ${totals.registeredSources}\n`);
    stdout.write(
      `Eligible (authorized + live-verified): ${totals.eligibleSources}\n`,
    );
    stdout.write(
      `Operational (persisted correctly attributed records in window): ${totals.operationalSources}\n`,
    );
    stdout.write(
      `Operational rate: ${percentage(totals.operationalRate)} (denominator ${totals.eligibleSources} eligible; failed eligible sources are not excluded)\n`,
    );
    stdout.write(
      `Eligible but not operational: ${totals.eligibleNotOperational}; not eligible: ${totals.notEligible}\n`,
    );
    const stageCounts = new Map<string, number>();
    for (const source of report.sources) {
      stageCounts.set(
        source.lifecycleStage,
        (stageCounts.get(source.lifecycleStage) ?? 0) + 1,
      );
    }
    stdout.write(
      `Lifecycle stages: ${[...stageCounts.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([stage, count]) => `${stage}=${count}`)
        .join(", ")}\n`,
    );
    for (const source of report.unavailable.slice(0, 40)) {
      stdout.write(
        `- ${source.publisherName}: ${source.blockers.join(", ") || "no blocker recorded"}\n`,
      );
    }
    if (report.unavailable.length > 40) {
      stdout.write(
        `- ... ${report.unavailable.length - 40} more unavailable source(s); use --json for the full projection\n`,
      );
    }
    stdout.write("Provider channels (kept separate, never publishers):\n");
    for (const channel of report.providerChannels.channels) {
      stdout.write(
        `- ${channel.displayName}: enabled=${channel.enabled} credential=${channel.credentialConfigured ? "configured" : "missing"} circuit=${channel.circuitState} records=${channel.provenanceRecordsInWindow} accepted=${channel.acceptedRecords} duplicates=${channel.duplicateRecords} rejected=${channel.rejectedRecords} attributed=${channel.correctlyAttributedRecords} conflicts=${channel.attributionConflicts}\n`,
      );
    }
    stdout.write(`${report.disclosure}\n`);
  } finally {
    await closeDatabase();
  }
});
