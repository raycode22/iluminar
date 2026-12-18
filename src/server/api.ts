import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { env } from "@/server/env";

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

export function requireEditor(request: Request) {
  if (!env.ILUMINAR_EDITOR_KEY) {
    return apiError(
      503,
      "EDITOR_AUTH_NOT_CONFIGURED",
      "Editorial mutations require server-side authorization",
    );
  }
  const supplied = request.headers.get("x-iluminar-editor-key");
  if (!supplied || supplied !== env.ILUMINAR_EDITOR_KEY) {
    return apiError(
      401,
      "UNAUTHORIZED",
      "Valid editorial authorization is required",
    );
  }
  return null;
}
