import { z } from "zod";

const environmentSchema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .refine(
      (value) => ["postgres:", "postgresql:"].includes(new URL(value).protocol),
      "DATABASE_URL must use PostgreSQL",
    ),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  ILUMINAR_APP_ORIGIN: z.string().url().optional(),
  NEWSAPIORG_KEY: z.string().min(1).optional(),
  FREENEWSAPIIO_KEY: z.string().min(1).optional(),
  NEWSDATAIO_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_MODEL: z.string().min(1).default("gemma-4-31b-it"),
  SUBQ_API_KEY: z.string().min(1).optional(),
  SUBQ_BASE_URL: z.string().url().default("https://api.subq.ai"),
  SUBQ_SNAP_MODEL: z.string().min(1).default("subq-snap-1.3"),
  CONFIG_ENCRYPTION_KEY: z.string().min(1).optional(),
  AGENT_MAX_TOKENS_PER_REQUEST: z.coerce
    .number()
    .int()
    .positive()
    .default(4096),
  AGENT_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(2048),
  AGENT_MAX_REQUESTS_PER_TASK: z.coerce.number().int().positive().default(3),
  AGENT_MAX_REQUESTS_PER_DAY: z.coerce.number().int().positive().default(100),
  AGENT_MAX_TOKENS_PER_DAY: z.coerce.number().int().positive().default(200000),
  AGENT_MAX_CONCURRENT_CALLS: z.coerce.number().int().positive().default(1),
  AGENT_MODEL_TIMEOUT_SECONDS: z.coerce
    .number()
    .int()
    .min(5)
    .max(120)
    .default(30),
});

export const env = environmentSchema.parse(process.env);
