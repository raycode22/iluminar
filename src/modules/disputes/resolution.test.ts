import { describe, expect, it } from "vitest";
import { checkDisputeResolution } from "@/modules/disputes/resolution";

const submitter = "11111111-1111-4111-8111-111111111111";
const reviewer = "22222222-2222-4222-8222-222222222222";

describe("dispute resolution authorization", () => {
  it("allows a different reviewer to resolve an open dispute", () => {
    expect(
      checkDisputeResolution(
        { status: "open", submitterUserId: submitter },
        reviewer,
      ),
    ).toEqual({ ok: true });
  });

  it("forbids the submitter from resolving their own dispute", () => {
    expect(
      checkDisputeResolution(
        { status: "open", submitterUserId: submitter },
        submitter,
      ),
    ).toMatchObject({ ok: false, code: "SELF_RESOLUTION" });
  });

  it("refuses to overwrite a resolved or rejected dispute", () => {
    for (const status of ["resolved", "rejected"]) {
      expect(
        checkDisputeResolution(
          { status, submitterUserId: submitter },
          reviewer,
        ),
      ).toMatchObject({ ok: false, code: "ALREADY_CLOSED" });
    }
  });

  it("still allows follow-up review of a needs_review dispute", () => {
    expect(
      checkDisputeResolution(
        { status: "needs_review", submitterUserId: submitter },
        reviewer,
      ),
    ).toEqual({ ok: true });
  });

  it("treats a dispute with no recorded submitter as resolvable", () => {
    expect(
      checkDisputeResolution(
        { status: "open", submitterUserId: null },
        reviewer,
      ),
    ).toEqual({ ok: true });
  });
});
