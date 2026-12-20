export const CLOSED_DISPUTE_STATUSES = ["resolved", "rejected"] as const;

export type DisputeResolutionCheck =
  | { ok: true }
  | {
      ok: false;
      code: "SELF_RESOLUTION" | "ALREADY_CLOSED";
      message: string;
    };

export function checkDisputeResolution(
  dispute: { status: string; submitterUserId: string | null },
  actorUserId: string,
): DisputeResolutionCheck {
  if ((CLOSED_DISPUTE_STATUSES as readonly string[]).includes(dispute.status)) {
    return {
      ok: false,
      code: "ALREADY_CLOSED",
      message: "The dispute is already closed",
    };
  }
  if (dispute.submitterUserId === actorUserId) {
    return {
      ok: false,
      code: "SELF_RESOLUTION",
      message: "A dispute cannot be resolved by its submitter",
    };
  }
  return { ok: true };
}
