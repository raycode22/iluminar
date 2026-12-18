import { z } from "zod";

const environmentSchema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .default("postgres://iluminar:iluminar@localhost:5432/iluminar"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  ILUMINAR_APP_ORIGIN: z.string().url().optional(),
});

export const env = environmentSchema.parse(process.env);
