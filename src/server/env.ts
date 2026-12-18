import { z } from "zod";

const environmentSchema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .default("postgres://iluminar:iluminar@localhost:5432/iluminar"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  ILUMINAR_EDITOR_KEY: z
    .union([z.literal("").transform(() => undefined), z.string().min(16)])
    .optional(),
});

export const env = environmentSchema.parse(process.env);
