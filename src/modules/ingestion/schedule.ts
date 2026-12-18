import { z } from "zod";

export const ingestionScheduleContractSchema = z.object({
  sourceEndpointId: z.string().uuid(),
  runAt: z.string().datetime(),
  idempotencyKey: z.string().min(1).max(200),
  retryPolicy: z.object({
    attempts: z.number().int().min(1).max(10),
    baseDelaySeconds: z.number().int().min(1).max(3600),
  }),
});

export type IngestionScheduleContract = z.infer<
  typeof ingestionScheduleContractSchema
>;

export function createIngestionScheduleContract(
  sourceEndpointId: string,
  now: Date,
  pollIntervalSeconds: number,
): IngestionScheduleContract {
  const runAt = new Date(now.getTime() + pollIntervalSeconds * 1000);
  return ingestionScheduleContractSchema.parse({
    sourceEndpointId,
    runAt: runAt.toISOString(),
    idempotencyKey: `source:${sourceEndpointId}:${runAt.toISOString()}`,
    retryPolicy: {
      attempts: 3,
      baseDelaySeconds: 30,
    },
  });
}
