import { z } from "zod";

export const ingestionScheduleContractSchema = z.object({
  jobId: z.string().uuid(),
  sourceEndpointId: z.string().uuid(),
  runAt: z.string().datetime(),
  idempotencyKey: z.string().min(1).max(200),
  leaseToken: z.string().min(32).max(128),
  leaseExpiresAt: z.string().datetime(),
  retryPolicy: z.object({
    attempts: z.number().int().min(1).max(10),
    baseDelaySeconds: z.number().int().min(1).max(3600),
  }),
});

export type IngestionScheduleContract = z.infer<
  typeof ingestionScheduleContractSchema
>;

export function createIngestionScheduleContract(
  jobId: string,
  sourceEndpointId: string,
  scheduledAt: Date,
  idempotencyKey: string,
  leaseToken: string,
  leaseExpiresAt: Date,
  attempts: number,
): IngestionScheduleContract {
  return ingestionScheduleContractSchema.parse({
    jobId,
    sourceEndpointId,
    runAt: scheduledAt.toISOString(),
    idempotencyKey,
    leaseToken,
    leaseExpiresAt: leaseExpiresAt.toISOString(),
    retryPolicy: {
      attempts,
      baseDelaySeconds: 30,
    },
  });
}
