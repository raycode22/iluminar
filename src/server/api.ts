import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { env } from "@/server/env";
import { db } from "@/server/db";
import { auditEvents } from "@/server/db/schema";
import { getSession, hashRequestContext } from "@/modules/auth/session";
import { roleHasPermission } from "@/modules/auth/roles";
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

export function handleApiError(error: unknown) {
  if (error instanceof ZodError) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      error.issues,
    );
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

export function validateMutationOrigin(request: Request): NextResponse | null {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
    return null;
  }
  if (env.NODE_ENV !== "production") return null;
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) {
    return apiError(403, "CSRF_REJECTED", "A same-origin request is required");
  }
  try {
    const originUrl = new URL(origin);
    const expectedOrigin =
      env.ILUMINAR_APP_ORIGIN ?? `${originUrl.protocol}//${host}`;
    if (originUrl.origin !== new URL(expectedOrigin).origin) {
      return apiError(
        403,
        "CSRF_REJECTED",
        "Cross-origin mutation is not permitted",
      );
    }
  } catch {
    return apiError(403, "CSRF_REJECTED", "The request origin is invalid");
  }
  return null;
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
    ipHash: hashRequestContext(request.headers.get("x-forwarded-for")),
  });
}
