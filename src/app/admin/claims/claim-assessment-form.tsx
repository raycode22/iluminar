"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import {
  claimAssessmentOutcomes,
  claimRelations,
  describeClaimFailure,
  postClaimJson,
  type ClaimAssessmentOutcome,
  type ClaimEvidenceLink,
  type ClaimRelation,
} from "./claim-detail-api";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

type Selection = {
  relation: ClaimRelation;
  rationale: string;
};

function asRelation(value: string): ClaimRelation {
  return claimRelations.includes(value as ClaimRelation)
    ? (value as ClaimRelation)
    : "supports";
}

export function ClaimAssessmentForm({
  claimId,
  evidenceLinks,
  onAssessed,
}: {
  claimId: string;
  evidenceLinks: ClaimEvidenceLink[];
  onAssessed: () => void;
}) {
  const fieldId = useId();
  const [outcome, setOutcome] = useState<ClaimAssessmentOutcome | "">("");
  const [rationale, setRationale] = useState("");
  const [methodologyVersionId, setMethodologyVersionId] = useState("");
  const [confidence, setConfidence] = useState("");
  const [selected, setSelected] = useState<Record<string, Selection>>({});
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  function toggleEvidence(link: ClaimEvidenceLink, checked: boolean) {
    setSelected((current) => {
      if (!checked) {
        const next = { ...current };
        delete next[link.evidenceItemId];
        return next;
      }
      return {
        ...current,
        [link.evidenceItemId]: current[link.evidenceItemId] ?? {
          relation: asRelation(link.relation),
          rationale: "",
        },
      };
    });
  }

  function updateSelection(evidenceItemId: string, patch: Partial<Selection>) {
    setSelected((current) => ({
      ...current,
      [evidenceItemId]: { ...current[evidenceItemId], ...patch },
    }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    if (!outcome) {
      setNotice({ tone: "error", message: "Choose an assessment outcome." });
      return;
    }
    if (rationale.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "A rationale of at least 10 characters is required.",
      });
      return;
    }
    if (!uuidPattern.test(methodologyVersionId.trim())) {
      setNotice({
        tone: "error",
        message: "Enter the methodology version UUID to cite.",
      });
      return;
    }
    const evidence = Object.entries(selected);
    if (evidence.length === 0) {
      setNotice({
        tone: "error",
        message: "Select at least one linked evidence record.",
      });
      return;
    }
    for (const [, selection] of evidence) {
      if (selection.rationale.trim().length < 5) {
        setNotice({
          tone: "error",
          message:
            "Each selected evidence record needs a rationale of at least 5 characters.",
        });
        return;
      }
    }
    let parsedConfidence: number | undefined;
    if (confidence.trim() !== "") {
      const value = Number(confidence);
      if (!Number.isInteger(value) || value < 0 || value > 100) {
        setNotice({
          tone: "error",
          message: "Confidence must be a whole number from 0 to 100.",
        });
        return;
      }
      parsedConfidence = value;
    }

    setPending(true);
    try {
      const result = await postClaimJson(
        `/api/admin/claims/${encodeURIComponent(claimId)}/assessments`,
        {
          outcome,
          rationale: rationale.trim(),
          methodologyVersionId: methodologyVersionId.trim(),
          ...(parsedConfidence === undefined
            ? {}
            : { confidence: parsedConfidence }),
          evidence: evidence.map(([evidenceItemId, selection]) => ({
            evidenceItemId,
            relation: selection.relation,
            rationale: selection.rationale.trim(),
          })),
        },
      );
      if (!result.ok) {
        const described = describeClaimFailure(result.failure, "assessment");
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
          "Assessment recorded as a new version. A prior assessment is superseded by reference, never rewritten.",
      });
      setOutcome("");
      setRationale("");
      setConfidence("");
      setSelected({});
      onAssessed();
    } finally {
      setPending(false);
    }
  }

  const linkedCount = evidenceLinks.length;

  return (
    <div className="grid gap-2 rounded-xl border border-base-300 p-3">
      <h3 className="m-0 text-sm font-semibold">Record an assessment</h3>
      <p className="m-0 text-xs opacity-70">
        An assessment cites linked evidence and a methodology version. It is a
        reviewed judgement with uncertainty, not a truth value.
      </p>
      {linkedCount === 0 ? (
        <p className="m-0 text-sm opacity-70">
          This claim has no linked evidence, and an assessment requires at least
          one. Link evidence first.
        </p>
      ) : (
        <form className="grid gap-3" onSubmit={onSubmit}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Outcome
              <select
                className="select select-bordered select-sm w-full min-w-0"
                value={outcome}
                onChange={(event) =>
                  setOutcome(event.target.value as ClaimAssessmentOutcome | "")
                }
              >
                <option value="">Choose outcome</option>
                {claimAssessmentOutcomes.map((value) => (
                  <option key={value} value={value}>
                    {value.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Confidence (optional, 0–100)
              <input
                className="input input-bordered input-sm w-full min-w-0"
                type="number"
                min={0}
                max={100}
                step={1}
                inputMode="numeric"
                value={confidence}
                onChange={(event) => setConfidence(event.target.value)}
              />
            </label>
          </div>
          <label className="grid gap-1 text-sm">
            Assessment rationale (at least 10 characters)
            <textarea
              className="textarea textarea-bordered w-full min-w-0"
              rows={3}
              maxLength={3000}
              value={rationale}
              onChange={(event) => setRationale(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Methodology version UUID
            <input
              className="input input-bordered input-sm w-full min-w-0 font-mono"
              type="text"
              spellCheck={false}
              autoCapitalize="none"
              placeholder="00000000-0000-0000-0000-000000000000"
              aria-describedby={`${fieldId}-methodology-hint`}
              value={methodologyVersionId}
              onChange={(event) => setMethodologyVersionId(event.target.value)}
            />
          </label>
          <span
            id={`${fieldId}-methodology-hint`}
            className="text-xs opacity-70"
          >
            No methodology list API is exposed to this page. Copy the UUID from{" "}
            <Link className="link" href="/admin/methodologies">
              Control Center → Methodologies
            </Link>{" "}
            or use{" "}
            <code className="rounded bg-base-200 px-1">
              corepack pnpm operator:assess-claim
            </code>
            .
          </span>

          <fieldset className="grid gap-2 rounded-lg border border-base-300 p-2">
            <legend className="px-1 text-sm font-semibold">
              Evidence cited by this assessment
            </legend>
            {evidenceLinks.map((link) => {
              const selection = selected[link.evidenceItemId];
              return (
                <div key={link.evidenceItemId} className="grid gap-1">
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      className="checkbox checkbox-sm mt-0.5"
                      type="checkbox"
                      checked={Boolean(selection)}
                      onChange={(event) =>
                        toggleEvidence(link, event.target.checked)
                      }
                    />
                    <span className="min-w-0 break-all">
                      {link.sourceUrl} · linked as {link.relation}
                    </span>
                  </label>
                  {selection ? (
                    <div className="ml-6 grid gap-1 sm:grid-cols-[10rem_minmax(0,1fr)]">
                      <label className="grid gap-1 text-xs">
                        Relation
                        <select
                          className="select select-bordered select-xs w-full min-w-0"
                          value={selection.relation}
                          onChange={(event) =>
                            updateSelection(link.evidenceItemId, {
                              relation: event.target.value as ClaimRelation,
                            })
                          }
                        >
                          {claimRelations.map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="grid gap-1 text-xs">
                        Rationale (at least 5 characters)
                        <input
                          className="input input-bordered input-xs w-full min-w-0"
                          type="text"
                          maxLength={2000}
                          value={selection.rationale}
                          onChange={(event) =>
                            updateSelection(link.evidenceItemId, {
                              rationale: event.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </fieldset>

          <button
            className="btn btn-primary btn-sm justify-self-start"
            type="submit"
            disabled={pending}
          >
            {pending ? "Recording…" : "Record assessment"}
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
