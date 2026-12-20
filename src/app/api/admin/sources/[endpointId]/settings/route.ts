import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditEvents, sourceEndpoints } from "@/server/db/schema";
import { setSourceActivationState } from "@/modules/source-operations/approval";
import {
  apiError,
  handleApiError,
  requireAdministratorApi,
  validateMutationOrigin,
} from "@/server/api";

const paramsSchema = z.object({ endpointId: z.string().uuid() });

const settingsSchema = z
  .object({
    active: z.boolean(),
    pollIntervalSeconds: z.number().int().min(300).max(86400).optional(),
    rationale: z.string().trim().min(10).max(3000),
  })
  .strict();

/**
 * Core's applySourceOperationalSettings is not available in this workspace.
 * Activation is delegated to the existing setSourceActivationState logic;
 * the poll interval is updated separately after activation succeeds.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ endpointId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const { endpointId } = paramsSchema.parse(await context.params);
    const body = settingsSchema.parse(await request.json());

    const [endpoint] = await db
      .select({
        id: sourceEndpoints.id,
        status: sourceEndpoints.status,
        deactivatedAt: sourceEndpoints.deactivatedAt,
        termsReviewed: sourceEndpoints.termsReviewed,
        validationStatus: sourceEndpoints.validationStatus,
        robotsDirective: sourceEndpoints.robotsDirective,
        pollIntervalSeconds: sourceEndpoints.pollIntervalSeconds,
      })
      .from(sourceEndpoints)
      .where(eq(sourceEndpoints.id, endpointId))
      .limit(1);
    if (!endpoint) {
      return apiError(404, "NOT_FOUND", "Source endpoint was not found");
    }

    const currentlyActive =
      endpoint.status === "active" && endpoint.deactivatedAt === null;
    const intervalChanged =
      body.pollIntervalSeconds !== undefined &&
      body.pollIntervalSeconds !== endpoint.pollIntervalSeconds;
    if (body.active === currentlyActive && !intervalChanged) {
      return apiError(
        409,
        "NO_SETTING_CHANGE",
        "The requested settings match the current state",
      );
    }

    let activation: {
      previousState: string;
      nextState: string;
    } | null = null;
    if (body.active !== currentlyActive) {
      if (body.active) {
        if (!endpoint.termsReviewed) {
          return apiError(
            409,
            "TERMS_NOT_REVIEWED",
            "Terms and rights review is required before activation",
          );
        }
        if (
          endpoint.robotsDirective &&
          /disallow|block/i.test(endpoint.robotsDirective)
        ) {
          return apiError(
            409,
            "ROBOTS_DISALLOWED",
            "The stored robots directive does not permit collection",
          );
        }
      }
      const result = await setSourceActivationState(db, {
        endpointId,
        nextState: body.active ? "active" : "inactive",
        reason: body.rationale,
        reviewerLabel: `user:${authorization.user.id}`,
      });
      if (result.kind === "not_found") {
        return apiError(
          409,
          "ACTIVATION_REQUIREMENTS_NOT_MET",
          result.message,
          {
            requirements: ["live_verified_feed", "approved_collection_policy"],
          },
        );
      }
      activation = {
        previousState: result.previousState,
        nextState: result.nextState,
      };
    }

    let pollIntervalSeconds = endpoint.pollIntervalSeconds;
    if (intervalChanged) {
      const [updated] = await db
        .update(sourceEndpoints)
        .set({ pollIntervalSeconds: body.pollIntervalSeconds })
        .where(eq(sourceEndpoints.id, endpointId))
        .returning({
          pollIntervalSeconds: sourceEndpoints.pollIntervalSeconds,
        });
      pollIntervalSeconds = updated.pollIntervalSeconds;
    }

    await db.insert(auditEvents).values({
      actorUserId: authorization.user.id,
      action: "source.operational_settings.updated",
      targetType: "source_endpoint",
      targetId: endpointId,
      metadata: {
        previousActive: currentlyActive,
        active: body.active,
        previousPollIntervalSeconds: endpoint.pollIntervalSeconds,
        pollIntervalSeconds: intervalChanged ? body.pollIntervalSeconds : null,
        rationale: body.rationale,
        activation,
      },
    });

    return Response.json({
      data: {
        endpointId,
        active: body.active,
        pollIntervalSeconds,
        activation,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
