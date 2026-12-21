"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  claimRelations,
  describeClaimFailure,
  postClaimJson,
  type ClaimRelation,
} from "./claim-detail-api";

export type EvidenceOption = {
  id: string;
  sourceUrl: string;
  evidenceType: string;
  reviewStatus: string;
};

export type EvidenceAvailability = "loading" | "ready" | "unavailable";

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

function hostOf(value: string) {
  try {
    return new URL(value).hostname;
  } catch {
    return value;
  }
}

export function ClaimEvidenceForm({
  claimId,
  evidence,
  evidenceState,
  onLinked,
}: {
  claimId: string;
  evidence: EvidenceOption[];
  evidenceState: EvidenceAvailability;
  onLinked: () => void;
}) {
  const fieldId = useId();
  const [evidenceItemId, setEvidenceItemId] = useState("");
  const [relation, setRelation] = useState<ClaimRelation | "">("");
  const [rationale, setRationale] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    if (!evidenceItemId || !relation) {
      setNotice({
        tone: "error",
        message: "Choose an evidence record and a relation.",
      });
      return;
    }
    if (rationale.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "A rationale of at least 10 characters is required.",
      });
      return;
    }
    setPending(true);
    try {
      const result = await postClaimJson(
        `/api/admin/claims/${encodeURIComponent(claimId)}/evidence`,
        {
          evidenceItemId,
          relation,
          rationale: rationale.trim(),
        },
      );
      if (!result.ok) {
        const described = describeClaimFailure(result.failure, "evidence");
        setNotice({
          tone: "error",
          message: described.message,
          signIn: described.signIn,
        });
        return;
      }
      setNotice({
        tone: "success",
        message:
          "Evidence link recorded. It is a documented reference, not proof that the claim is true.",
      });
      setEvidenceItemId("");
      setRelation("");
      setRationale("");
      onLinked();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-2 rounded-xl border border-base-300 p-3">
      <h3 className="m-0 text-sm font-semibold">Link evidence</h3>
      {evidenceState === "loading" ? (
        <p role="status" className="m-0 text-sm opacity-70">
          Loading evidence records…
        </p>
      ) : evidenceState === "unavailable" ? (
        <p className="m-0 text-sm opacity-70">
          The evidence API is unavailable, so no evidence can be selected here.
          Use{" "}
          <code className="rounded bg-base-200 px-1">
            corepack pnpm operator:record-evidence
          </code>{" "}
          and{" "}
          <code className="rounded bg-base-200 px-1">
            corepack pnpm operator:record-claim
          </code>{" "}
          from the operator terminal.
        </p>
      ) : evidence.length === 0 ? (
        <p className="m-0 text-sm opacity-70">
          No evidence records are available to link. Record evidence first in{" "}
          <Link className="link" href="/admin/evidence">
            Control Center → Evidence
          </Link>{" "}
          or with{" "}
          <code className="rounded bg-base-200 px-1">
            corepack pnpm operator:record-evidence
          </code>
          .
        </p>
      ) : (
        <form className="grid gap-2" onSubmit={onSubmit}>
          <label className="grid gap-1 text-sm">
            Evidence record
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={evidenceItemId}
              onChange={(event) => setEvidenceItemId(event.target.value)}
              aria-describedby={`${fieldId}-evidence-hint`}
            >
              <option value="">Choose evidence</option>
              {evidence.map((item) => (
                <option key={item.id} value={item.id}>
                  {hostOf(item.sourceUrl)} · {item.evidenceType} ·{" "}
                  {item.reviewStatus.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <span id={`${fieldId}-evidence-hint`} className="text-xs opacity-70">
            Bounded to the most recent 25 evidence records returned by the
            evidence API.
          </span>
          <label className="grid gap-1 text-sm">
            Relation
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={relation}
              onChange={(event) =>
                setRelation(event.target.value as ClaimRelation | "")
              }
            >
              <option value="">Choose relation</option>
              {claimRelations.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Rationale (at least 10 characters)
            <textarea
              className="textarea textarea-bordered w-full min-w-0"
              rows={2}
              maxLength={4000}
              value={rationale}
              onChange={(event) => setRationale(event.target.value)}
            />
          </label>
          <button
            className="btn btn-primary btn-sm justify-self-start"
            type="submit"
            disabled={pending}
          >
            {pending ? "Linking…" : "Link evidence"}
          </button>
        </form>
      )}
      {notice ? (
        <p
          role={notice.tone === "error" ? "alert" : "status"}
          className={`registry-message m-0${notice.tone === "error" ? " registry-error" : " registry-message-success"}`}
        >
          {notice.message}{" "}
          {notice.signIn ? (
            <Link className="link" href="/login?next=%2Fadmin%2Fclaims">
              Sign in
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
