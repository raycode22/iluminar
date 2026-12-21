import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { hashPassword } from "@/modules/auth/password";
import { READER_ROLE, registerAccountSchema } from "@/modules/auth/account";
import {
  readLoginThrottle,
  recordLoginAttempt,
} from "@/modules/auth/login-throttle";
import { cleanupAuthArtifacts } from "@/modules/auth/retention";
import { clientAddressHash } from "@/modules/auth/session";
import { getConfigurationValue } from "@/modules/configuration/settings";
import {
  apiError,
  handleApiError,
  readJsonBody,
  recordAuditEvent,
  validateMutationOrigin,
} from "@/server/api";

/**
 * Deliberately indistinguishable for a new address and an existing one: the
 * platform has no email delivery, so revealing "account exists" would be a
 * pure enumeration oracle. No user object or credential is ever returned.
 */
function acceptedResponse() {
  return Response.json({ data: { accepted: true } }, { status: 202 });
}

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  try {
    const body = registerAccountSchema.parse(await readJsonBody(request));
    // Opportunistic, bounded cleanup shared with login.
    await cleanupAuthArtifacts().catch(() => undefined);
    const ipHash = clientAddressHash(request) ?? null;

    const throttle = await readLoginThrottle(db, { email: body.email, ipHash });
    if (throttle.limited) {
      const response = apiError(
        429,
        "REGISTRATION_RATE_LIMITED",
        "Too many attempts. Try again later.",
      );
      response.headers.set("retry-after", String(throttle.retryAfterSeconds));
      return response;
    }

    const policy = await getConfigurationValue("registration.policy");
    if (policy === "invite_only") {
      // No invitation table or code mechanism exists, so this is an honest
      // refusal rather than a silently ignored field.
      return apiError(
        403,
        "REGISTRATION_INVITE_ONLY",
        "Registration requires an invitation, and no self-serve invitation mechanism is available.",
      );
    }
    if (policy !== "open") {
      return apiError(403, "REGISTRATION_CLOSED", "Registration is closed.");
    }

    // Pay the hashing cost before the existence check so both paths take the
    // same expensive step.
    const credentials = await hashPassword(body.password);
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (existing) {
      await recordLoginAttempt(db, {
        email: body.email,
        ipHash,
        succeeded: false,
      });
      return acceptedResponse();
    }

    let created: { id: string } | undefined;
    try {
      [created] = await db
        .insert(users)
        .values({
          email: body.email,
          displayName: body.displayName,
          passwordHash: credentials.hash,
          passwordSalt: credentials.salt,
          role: READER_ROLE,
        })
        .returning({ id: users.id });
    } catch (error) {
      // A concurrent registration won the unique email index; answer exactly
      // like the ordinary duplicate path.
      if ((error as { code?: string }).code === "23505") {
        await recordLoginAttempt(db, {
          email: body.email,
          ipHash,
          succeeded: false,
        });
        return acceptedResponse();
      }
      throw error;
    }

    await recordLoginAttempt(db, {
      email: body.email,
      ipHash,
      succeeded: true,
    });
    await recordAuditEvent(request, null, "auth.register", "user", created.id, {
      role: READER_ROLE,
      policy,
    });
    return acceptedResponse();
  } catch (error) {
    return handleApiError(error);
  }
}
