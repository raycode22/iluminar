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
  parseArguments(process.argv.slice(2), { once: {} });
  if (!env.GEMINI_API_KEY) {
    throw new Error(
      "GEMINI_API_KEY is not configured in the local environment",
    );
  }
  const model = new GemmaModelProvider({
    apiKey: env.GEMINI_API_KEY,
    modelIdentifier: env.GEMINI_MODEL,
  });
  const limits = agentUsageLimitsFromEnvironment(env);
  try {
    const recovered = await recoverAbandonedTasks();
    const claim = await claimAgentTask({});
    if (!claim) {
      stdout.write(
        `No queued agent tasks. Recovered ${recovered} abandoned task(s).\n`,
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
    stdout.write(
      `Task ${claim.task.id} (${claim.task.taskType}) -> ${result.status}${result.reason ? `: ${result.reason}` : ""}. Recovered ${recovered}.\n`,
    );
  } finally {
    await closeDatabase();
  }
});
