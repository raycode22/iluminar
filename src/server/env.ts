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
});

export const env = environmentSchema.parse(process.env);
