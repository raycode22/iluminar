import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  auditEvents,
  entities,
  publisherCorrespondence,
  sourceActivationHistory,
  sourceCollectionPolicyReviews,
  sourceDirectoryEntries,
  sourceEndpoints,
} from "@/server/db/schema";
import { apiError, handleApiError, requirePermission } from "@/server/api";

export async function GET(
  request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const { entryId } = z
      .object({ entryId: z.string().uuid() })
      .parse(await context.params);
    const [entry] = await db
      .select({
        entry: sourceDirectoryEntries,
        entity: entities,
        endpoint: sourceEndpoints,
      })
      .from(sourceDirectoryEntries)
      .innerJoin(entities, eq(sourceDirectoryEntries.entityId, entities.id))
      .leftJoin(
        sourceEndpoints,
        eq(sourceDirectoryEntries.endpointId, sourceEndpoints.id),
      )
      .where(eq(sourceDirectoryEntries.id, entryId))
      .limit(1);
    if (!entry) return apiError(404, "NOT_FOUND", "Source entry not found");
    if (!entry.endpoint) {
      return Response.json({
        data: {
          entry: entry.entry,
          entity: { id: entry.entity.id, name: entry.entity.canonicalName },
          endpoint: null,
          policyHistory: [],
          correspondence: [],
          activationHistory: [],
          auditHistory: [],
        },
      });
    }

    const [policyHistory, correspondence, activationHistory, auditHistory] =
      await Promise.all([
        db
          .select()
          .from(sourceCollectionPolicyReviews)
          .where(
            eq(
              sourceCollectionPolicyReviews.sourceEndpointId,
              entry.endpoint.id,
            ),
          )
          .orderBy(desc(sourceCollectionPolicyReviews.reviewedAt)),
        db
          .select()
          .from(publisherCorrespondence)
          .where(
            eq(publisherCorrespondence.sourceEndpointId, entry.endpoint.id),
          )
          .orderBy(desc(publisherCorrespondence.occurredAt)),
        db
          .select()
          .from(sourceActivationHistory)
          .where(
            eq(sourceActivationHistory.sourceEndpointId, entry.endpoint.id),
          )
          .orderBy(desc(sourceActivationHistory.createdAt)),
        db
          .select()
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.targetType, "source_endpoint"),
              eq(auditEvents.targetId, entry.endpoint.id),
            ),
          )
          .orderBy(desc(auditEvents.createdAt))
          .limit(100),
      ]);

    return Response.json({
      data: {
        entry: entry.entry,
        entity: { id: entry.entity.id, name: entry.entity.canonicalName },
        endpoint: entry.endpoint,
        policyHistory,
        correspondence,
        activationHistory,
        auditHistory,
      },
      disclosure: {
        audience: "operator_only",
        note: "Correspondence and research notes are private operator records and are not part of the public source directory API.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
