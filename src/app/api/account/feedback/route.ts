import { db } from "@/server/db";
import { disputes } from "@/server/db/schema";
import { accountFeedbackSchema } from "@/modules/auth/account";
import {
  enforceAccountMutationLimit,
  publicClientKey,
} from "@/modules/auth/request-rate-limit";
import { getSession } from "@/modules/auth/session";
import {
  apiError,
  handleApiError,
  readJsonBody,
  recordAuditEvent,
  validateMutationOrigin,
} from "@/server/api";

/**
 * Reuses the disputes table for correction/dispute feedback. There is no
 * general feedback table, so untargeted feedback is refused with 501 instead
 * of inventing storage.
 */
export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  try {
    const body = accountFeedbackSchema.parse(await readJsonBody(request));
    const user = await getSession(request);

    const subject = user ? `user:${user.id}` : publicClientKey(request);
    if (subject) {
      const limited = await enforceAccountMutationLimit(
        db,
        subject,
        "feedback",
      );
      if (limited) return limited;
    }

    if (body.targetType && body.targetId) {
      const evidenceReferences = [...body.evidenceReferences];
      if (!user && body.email) {
        // No contact column exists on disputes; keep the bounded address as a
        // labeled reference rather than silently discarding it.
        evidenceReferences.push({
          kind: "submitter_contact_email",
          value: body.email,
        });
      }
      const [row] = await db
        .insert(disputes)
        .values({
          targetType: body.targetType,
          targetId: body.targetId,
          submitterUserId: user?.id ?? null,
          description: body.message,
          evidenceReferences,
        })
        .returning({ id: disputes.id });
      await recordAuditEvent(
        request,
        user?.id ?? null,
        "account.feedback_dispute",
        body.targetType,
        body.targetId,
        { disputeId: row.id, authenticated: Boolean(user) },
      );
      return Response.json(
        { data: { id: row.id, kind: "dispute" } },
        { status: 201 },
      );
    }

    return apiError(
      501,
      "FEEDBACK_STORAGE_UNAVAILABLE",
      "General feedback is not stored yet. A feedback_submissions table (id, user_id, contact_email, message, created_at) is required. Targeted corrections can be submitted with targetType and targetId.",
    );
  } catch (error) {
    return handleApiError(error);
  }
}
