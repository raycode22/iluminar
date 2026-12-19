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
});

export const env = environmentSchema.parse(process.env);
