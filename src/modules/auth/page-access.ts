import type { AuthenticatedUser } from "@/modules/auth/session";
import { SESSION_COOKIE, getSessionByToken } from "@/modules/auth/session";

export type AdministratorPageDecision =
  | { kind: "allow"; user: AuthenticatedUser }
  | { kind: "redirect"; destination: string };

/** Default destination when a layout cannot know the current path. */
export const ADMINISTRATOR_PAGE_FALLBACK_PATH = "/admin";

/**
 * Pure page-access rule, kept separate from Next.js so it can be tested
 * without a request context.
 */
export function decideAdministratorPageAccess(
  user: AuthenticatedUser | null,
  nextPath: string = ADMINISTRATOR_PAGE_FALLBACK_PATH,
): AdministratorPageDecision {
  if (!user) {
    return {
      kind: "redirect",
      destination: `/login?next=${encodeURIComponent(nextPath)}`,
    };
  }
  if (user.role !== "administrator") {
    return { kind: "redirect", destination: "/" };
  }
  return { kind: "allow", user };
}

/**
 * Reads the session cookie through `next/headers` and resolves the user with
 * the shared session lookup (no duplicate hashing or expiry logic).
 */
export async function getPageSession(): Promise<AuthenticatedUser | null> {
  const { cookies } = await import("next/headers");
  const cookieStore = await cookies();
  return getSessionByToken(cookieStore.get(SESSION_COOKIE)?.value);
}

/**
 * Returns the authenticated administrator for a server component or layout.
 *
 * Redirects instead of returning when access is denied, using Next's
 * `redirect()` (it throws a NEXT_REDIRECT error):
 * - unauthenticated -> `/login?next=<nextPath>`
 * - authenticated non-administrator -> `/`
 *
 * Pass `nextPath` from a page that knows the current path; layouts default to
 * `/admin`.
 */
export async function requireAdministratorPage(
  options: { nextPath?: string } = {},
): Promise<AuthenticatedUser> {
  const decision = decideAdministratorPageAccess(
    await getPageSession(),
    options.nextPath,
  );
  if (decision.kind === "redirect") {
    const { redirect } = await import("next/navigation");
    redirect(decision.destination);
    throw new Error("redirect() must not return");
  }
  return decision.user;
}
