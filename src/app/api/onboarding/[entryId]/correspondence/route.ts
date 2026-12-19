import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import {
  publisherCorrespondence,
  sourceDirectoryEntries,
} from "@/server/db/schema";
import {
  apiError,
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const correspondenceSchema = z.object({
  direction: z.enum(["inbound", "outbound", "internal"]),
  kind: z.enum([
    "research_note",
    "request_prepared",
    "request_submitted",
    "publisher_response",
    "clarification",
    "permission_granted",
    "permission_declined",
    "permission_withdrawn",
    "internal_note",
  ]),
  occurredAt: z.string().datetime(),
  contactLabel: z.string().trim().max(300).optional(),
  subject: z.string().trim().min(1).max(500),
  reference: z.string().trim().max(500).optional(),
  summary: z.string().trim().min(10).max(5000),
  evidenceUrl: z
    .string()
    .url()
    .max(2048)
    .refine((value) => {
      const url = new URL(value);
      return (
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      );
    }, "Evidence URLs must be credential-free HTTP or HTTPS")
    .optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ entryId: string }> },
) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const { entryId } = z
      .object({ entryId: z.string().uuid() })
      .parse(await context.params);
    const body = correspondenceSchema.parse(await request.json());
    const [entry] = await db
      .select({ endpointId: sourceDirectoryEntries.endpointId })
      .from(sourceDirectoryEntries)
      .where(eq(sourceDirectoryEntries.id, entryId))
      .limit(1);
    if (!entry) return apiError(404, "NOT_FOUND", "Source entry not found");
    if (!entry.endpointId) {
      return apiError(
        409,
        "NO_ENDPOINT",
        "Correspondence requires a registered endpoint",
      );
    }
    const [record] = await db
      .insert(publisherCorrespondence)
      .values({
        sourceEndpointId: entry.endpointId,
        direction: body.direction,
        kind: body.kind,
        occurredAt: new Date(body.occurredAt),
        contactLabel: body.contactLabel ?? null,
        subject: body.subject,
        reference: body.reference ?? null,
        summary: body.summary,
        evidenceUrl: body.evidenceUrl ?? null,
        recordedByLabel: `user:${authorization.user.id}`,
        reviewerUserId: authorization.user.id,
      })
      .returning();
    await recordAuditEvent(
      request,
      authorization.user.id,
      "publisher.correspondence.record",
      "source_endpoint",
      entry.endpointId,
      {
        correspondenceId: record.id,
        kind: record.kind,
        direction: record.direction,
      },
    );
    return Response.json({ data: record }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
