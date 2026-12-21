import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { env } from "@/server/env";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema";
import { clientAddressHash, getSession } from "@/modules/auth/session";
import { roleHasPermission } from "@/modules/auth/roles";
import { decideMutationOrigin } from "@/modules/auth/request-origin";
import type { AuthenticatedUser } from "@/modules/auth/session";

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  return NextResponse.json(
    { error: { code, message, ...(details ? { details } : {}) } },
    { status },
  );
}

/** Bounded JSON body limit for auth, account, and administration routes. */
export const MAX_JSON_BODY_BYTES = 256 * 1024;

export class InvalidJsonBodyError extends Error {
  constructor() {
    super("Request body is not valid JSON");
    this.name = "InvalidJsonBodyError";
  }
}

export class RequestBodyTooLargeError extends Error {
  constructor() {
    super("Request body exceeds the accepted limit");
    this.name = "RequestBodyTooLargeError";
  }
}

/**
 * Reads a JSON request body with a hard size cap so an unauthenticated caller
 * cannot force unbounded buffering. Malformed JSON is a client error, not a
 * server failure.
 */
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES,
): Promise<unknown> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new RequestBodyTooLargeError();
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new RequestBodyTooLargeError();
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidJsonBodyError();
  }
}

export function handleApiError(error: unknown) {
  if (error instanceof ZodError) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      error.issues,
    );
  }
  if (error instanceof InvalidJsonBodyError) {
    return apiError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
  if (error instanceof RequestBodyTooLargeError) {
    return apiError(
      413,
      "PAYLOAD_TOO_LARGE",
      "Request body exceeds the accepted limit",
    );
  }
  // `request.json()` throws SyntaxError for malformed JSON: a client error,
  // never a 500.
  if (error instanceof SyntaxError && /json/i.test(error.message)) {
    return apiError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
  console.error("Unhandled API error", {
    name: error instanceof Error ? error.name : "Unknown",
  });
  return apiError(500, "INTERNAL_ERROR", "An unexpected error occurred");
}

export async function requirePermission(
  request: Request,
  permission: string,
): Promise<
  { ok: true; user: AuthenticatedUser } | { ok: false; response: NextResponse }
> {
  const user = await getSession(request);
  if (!user) {
    return {
      ok: false,
      response: apiError(401, "UNAUTHENTICATED", "Authentication is required"),
    };
  }
  if (!roleHasPermission(user.role, permission)) {
    return {
      ok: false,
      response: apiError(
        403,
        "FORBIDDEN",
        "The authenticated role lacks this permission",
      ),
    };
  }
  return { ok: true, user };
}

/**
 * Administrator-only API guard for Control Center endpoints. Returns 401 when
 * unauthenticated and 403 when the session lacks the administrator role.
 */
export async function requireAdministratorApi(
  request: Request,
): Promise<
  { ok: true; user: AuthenticatedUser } | { ok: false; response: NextResponse }
> {
  const authorization = await requirePermission(request, "users.manage");
  if (!authorization.ok) return authorization;
  if (authorization.user.role !== "administrator") {
    return {
      ok: false,
      response: apiError(403, "FORBIDDEN", "Administrator role is required"),
    };
  }
  return authorization;
}

/**
 * Claim-administration API guard. Administrators and editors may administer
 * claim records; reviewers keep `editorial.mutate` for assessment proposals
 * elsewhere but cannot administer the claim lifecycle. Returns 401 when
 * unauthenticated and 403 for every other ineligible role.
 */
export async function requireAdministratorOrEditorApi(
  request: Request,
): Promise<
  { ok: true; user: AuthenticatedUser } | { ok: false; response: NextResponse }
> {
  const authorization = await requirePermission(request, "editorial.mutate");
  if (!authorization.ok) return authorization;
  const { role } = authorization.user;
  if (role !== "administrator" && role !== "editor") {
    return {
      ok: false,
      response: apiError(
        403,
        "FORBIDDEN",
        "Administrator or editor role is required",
      ),
    };
  }
  return authorization;
}

export function validateMutationOrigin(request: Request): NextResponse | null {
  const decision = decideMutationOrigin({
    method: request.method,
    origin: request.headers.get("origin"),
    host: request.headers.get("host") ?? "",
    requestUrl: request.url,
    forwardedProto: request.headers.get("x-forwarded-proto"),
    allowedOrigin: env.ILUMINAR_APP_ORIGIN ?? null,
    production: env.NODE_ENV === "production",
  });
  if (decision.allowed) return null;
  if (decision.reason === "missing-origin") {
    return apiError(403, "CSRF_REJECTED", "A same-origin request is required");
  }
  if (decision.reason === "opaque-origin") {
    return apiError(403, "CSRF_REJECTED", "Opaque request origins are denied");
  }
  return apiError(
    403,
    "CSRF_REJECTED",
    "Cross-origin mutation is not permitted",
  );
}

export async function recordAuditEvent(
  request: Request,
  userId: string | null,
  action: string,
  targetType: string,
  targetId: string | null,
  metadata: Record<string, unknown> = {},
) {
  await db.insert(auditEvents).values({
    actorUserId: userId,
    action,
    targetType,
    targetId,
    metadata,
    ipHash: clientAddressHash(request),
  });
}
