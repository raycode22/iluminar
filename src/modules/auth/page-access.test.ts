import { describe, expect, it } from "vitest";
import {
  ADMINISTRATOR_PAGE_FALLBACK_PATH,
  decideAdministratorPageAccess,
} from "@/modules/auth/page-access";
import type { AuthenticatedUser } from "@/modules/auth/session";

const baseUser = {
  id: "9f19dfe4-5eae-47e1-a36f-6cf463d8028f",
  email: "user@example.test",
  displayName: "Synthetic user",
};

const administrator: AuthenticatedUser = {
  ...baseUser,
  role: "administrator",
};

describe("administrator page access", () => {
  it("redirects unauthenticated visitors to login with the next path", () => {
    expect(decideAdministratorPageAccess(null)).toEqual({
      kind: "redirect",
      destination: `/login?next=${encodeURIComponent(ADMINISTRATOR_PAGE_FALLBACK_PATH)}`,
    });
    expect(decideAdministratorPageAccess(null, "/admin/audit?page=2")).toEqual({
      kind: "redirect",
      destination: "/login?next=%2Fadmin%2Faudit%3Fpage%3D2",
    });
  });

  it("denies every authenticated non-administrator role", () => {
    for (const role of [
      "editor",
      "reviewer",
      "analyst",
      "read_only",
    ] as const) {
      expect(decideAdministratorPageAccess({ ...baseUser, role })).toEqual({
        kind: "redirect",
        destination: "/",
      });
    }
  });

  it("allows administrators", () => {
    expect(decideAdministratorPageAccess(administrator)).toEqual({
      kind: "allow",
      user: administrator,
    });
  });
});
