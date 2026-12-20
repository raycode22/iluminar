import { stdout } from "node:process";
import { z } from "zod";
import { env } from "../src/server/env.ts";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  analyzeArticleFraming,
  getArticleFramingView,
} from "../src/modules/framing/assessment.ts";
import {
  createAssignedProvider,
  resolveModelAssignment,
} from "../src/modules/agents/model-routing.ts";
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
  const articleId = z.uuid().parse(required(args, "article"));
  try {
    const assignment = await resolveModelAssignment("article_framing");
    const assigned = await createAssignedProvider(assignment);
    const result = await analyzeArticleFraming({
      contentItemId: articleId,
      model: "model" in assigned ? assigned.model : undefined,
      decisionProvider:
        "decisionProvider" in assigned ? assigned.decisionProvider : undefined,
      assignment,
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
