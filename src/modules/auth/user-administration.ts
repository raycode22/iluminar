import { z } from "zod";
import { users, userRoleEnum } from "@/server/db/schema";

export const userRoleSchema = z.enum(userRoleEnum.enumValues);

/** Statuses an administrator may assign; only `active` can authenticate. */
export const userStatusSchema = z.enum(["active", "inactive", "suspended"]);

export const userIdParamsSchema = z.object({ userId: z.string().uuid() });

/** Credential-free user projection shared by the administration routes. */
export const userSummaryProjection = {
  id: users.id,
  email: users.email,
  displayName: users.displayName,
  role: users.role,
  status: users.status,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
} as const;

export type UserSummary = {
  id: string;
  email: string;
  displayName: string;
  role: (typeof userRoleEnum.enumValues)[number];
  status: string;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * True when the change would leave no active administrator. Callers pass the
 * count of active administrators observed inside the same transaction.
 */
export function removesLastActiveAdministrator(input: {
  activeAdministrators: number;
  targetRole: string;
  targetStatus: string;
  nextRole?: string;
  nextStatus?: string;
}): boolean {
  const targetIsActiveAdministrator =
    input.targetRole === "administrator" && input.targetStatus === "active";
  if (!targetIsActiveAdministrator) return false;
  const nextIsActiveAdministrator =
    (input.nextRole ?? input.targetRole) === "administrator" &&
    (input.nextStatus ?? input.targetStatus) === "active";
  return !nextIsActiveAdministrator && input.activeAdministrators <= 1;
}
