import { stdout } from "node:process";
import { z } from "zod";
import { env } from "../src/server/env.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  analyzeArticleFraming,
  getArticleFramingView,
} from "../src/modules/framing/assessment.ts";
import { GemmaModelProvider } from "../src/modules/agents/gemini-gemma.ts";
import { agentUsageLimitsFromEnvironment } from "../src/modules/agents/usage-limits.ts";
import {
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Framing analysis", async () => {
  const args = parseArguments(process.argv.slice(2), {
    article: { required: true },
    force: {},
  });
  if (!env.GEMINI_API_KEY) {
    throw new Error(
      "GEMINI_API_KEY is not configured in the local environment",
    );
  }
  const articleId = z.uuid().parse(required(args, "article"));
  try {
    const model = new GemmaModelProvider({
      apiKey: env.GEMINI_API_KEY,
      modelIdentifier: env.GEMINI_MODEL,
    });
    const result = await analyzeArticleFraming({
      contentItemId: articleId,
      model,
      limits: agentUsageLimitsFromEnvironment(env),
      timeoutSeconds: env.AGENT_MODEL_TIMEOUT_SECONDS,
      force: Boolean(args.force),
    });
    stdout.write(`${JSON.stringify(result)}\n`);
    const view = await getArticleFramingView(articleId);
    stdout.write(
      view.state === "available"
        ? `Stored assessment ${view.assessmentId}: tone=${view.observations.interpretation.tone}, intensity=${view.observations.interpretation.headlineIntensity}, review=${view.reviewStatus}.\n`
        : `Current view: ${view.state}.\n`,
    );
  } finally {
    await closeDatabase();
  }
});
