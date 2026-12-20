import { stdout } from "node:process";
import { env } from "../src/server/env.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  claimAgentTask,
  executeAgentTask,
  recoverAbandonedTasks,
} from "../src/modules/agents/executor.ts";
import { GemmaModelProvider } from "../src/modules/agents/gemini-gemma.ts";
import { agentUsageLimitsFromEnvironment } from "../src/modules/agents/usage-limits.ts";
import { parseArguments, runOperatorCommand } from "./operator-common.ts";

runOperatorCommand("Agent worker", async () => {
  const args = parseArguments(process.argv.slice(2), {
    once: {},
    "max-tasks": {},
  });
  if (!env.GEMINI_API_KEY) {
    throw new Error(
      "GEMINI_API_KEY is not configured in the local environment",
    );
  }
  const once = Boolean(args.once);
  const maxTasks = Math.max(
    1,
    Math.min(100, Number(args["max-tasks"]?.[0] ?? (once ? 1 : 10))),
  );
  const model = new GemmaModelProvider({
    apiKey: env.GEMINI_API_KEY,
    modelIdentifier: env.GEMINI_MODEL,
  });
  const limits = agentUsageLimitsFromEnvironment(env);
  try {
    const recovered = await recoverAbandonedTasks();
    stdout.write(`Recovered ${recovered} abandoned task(s).\n`);
    let processed = 0;
    while (processed < maxTasks) {
      const claim = await claimAgentTask({});
      if (!claim) {
        stdout.write(
          `No queued agent tasks after ${processed} processed task(s).\n`,
        );
        return;
      }
      const result = await executeAgentTask({
        taskId: claim.task.id,
        leaseToken: claim.leaseToken,
        model,
        limits,
        modelTimeoutSeconds: env.AGENT_MODEL_TIMEOUT_SECONDS,
      });
      processed += 1;
      stdout.write(
        `Task ${claim.task.id} (${claim.task.taskType}) -> ${result.status}${result.reason ? `: ${result.reason}` : ""}.\n`,
      );
      if (
        result.status === "retry_wait" ||
        result.status === "quota_exhausted"
      ) {
        stdout.write(
          "Stopping this worker pass; the task needs a later retry.\n",
        );
        return;
      }
    }
    stdout.write(`Worker pass finished after ${processed} task(s).\n`);
  } finally {
    await closeDatabase();
  }
});
