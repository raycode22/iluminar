"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { formatManilaDate, safeHttpUrl } from "@/lib/presentation";
import { ClaimAssessmentForm } from "./claim-assessment-form";
import {
  ClaimEvidenceForm,
  type EvidenceAvailability,
  type EvidenceOption,
} from "./claim-evidence-form";
import {
  describeClaimFailure,
  fetchClaimDetail,
  postClaimJson,
  reassessmentResponseSchema,
  type ClaimCorrectionEntry,
  type ClaimDetailPayload,
  type ClaimEvidenceLink,
  type ReassessmentProposal,
} from "./claim-detail-api";

type View =
  | { kind: "loading" }
  | {
      kind: "error";
      message: string;
      signIn: boolean;
      unavailable: boolean;
    }
  | { kind: "ready"; data: ClaimDetailPayload };

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

function plainLabel(value: string) {
  return value.replaceAll("_", " ");
}

function reviewBadgeClass(status: string) {
  switch (status) {
    case "reviewed":
      return "badge-success";
    case "rejected":
    case "disputed":
      return "badge-error";
    case "under_review":
      return "badge-warning";
    default:
      return "badge-info";
  }
}

function relationBadgeClass(relation: string) {
  switch (relation) {
    case "supports":
      return "badge-success";
    case "contradicts":
      return "badge-error";
    case "qualifies":
      return "badge-warning";
    default:
      return "badge-info";
  }
}

function uncertaintyBadgeClass(level: string) {
  switch (level) {
    case "high":
      return "badge-error";
    case "medium":
      return "badge-warning";
    case "low":
      return "badge-success";
    default:
      return "badge-info";
  }
}

function CorrectionRow({ entry }: { entry: ClaimCorrectionEntry }) {
  return (
    <li className="grid min-w-0 gap-1 rounded-lg border border-base-300 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="badge badge-outline badge-sm">
          {plainLabel(entry.kind)}
        </span>
        {entry.outcome ? (
          <span className="badge badge-info badge-sm">
            {plainLabel(entry.outcome)}
          </span>
        ) : null}
        {entry.reviewStatus ? (
          <span
            className={`badge badge-outline badge-sm ${reviewBadgeClass(entry.reviewStatus)}`}
          >
            {plainLabel(entry.reviewStatus)}
          </span>
        ) : null}
        <span className="text-xs opacity-70">
          {formatManilaDate(entry.occurredAt)}
        </span>
      </div>
      {entry.reason ? (
        <p className="m-0 text-sm break-words">{entry.reason}</p>
      ) : null}
      <p className="m-0 text-xs break-all opacity-70">
        {entry.actorLabel ? `Actor: ${entry.actorLabel} · ` : ""}
        {entry.assessmentId ? `assessment ${entry.assessmentId}` : ""}
        {entry.assessmentId && entry.supersedesAssessmentId
          ? " · supersedes "
          : ""}
        {entry.supersedesAssessmentId ?? ""}
      </p>
    </li>
  );
}

function EvidenceLinkCard({ link }: { link: ClaimEvidenceLink }) {
  const href = safeHttpUrl(link.sourceUrl);
  return (
    <li className="grid min-w-0 gap-1 rounded-lg border border-base-300 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`badge badge-outline badge-sm ${relationBadgeClass(link.relation)}`}
        >
          {plainLabel(link.relation)}
        </span>
        <span className="signal-chip">{plainLabel(link.evidenceType)}</span>
        <span className="signal-chip">
          Independence: {plainLabel(link.independence ?? "not recorded")}
        </span>
        <span className="signal-chip">
          Directness: {plainLabel(link.directness ?? "not recorded")}
        </span>
        <span
          className={`badge badge-outline badge-sm ${reviewBadgeClass(link.evidenceReviewStatus)}`}
        >
          Evidence {plainLabel(link.evidenceReviewStatus)}
        </span>
        <span
          className={`badge badge-outline badge-sm ${reviewBadgeClass(link.linkReviewStatus)}`}
        >
          Link {plainLabel(link.linkReviewStatus)}
        </span>
      </div>
      {href ? (
        <a
          className="quiet-link text-sm break-all"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {link.sourceUrl}
        </a>
      ) : (
        <p className="m-0 text-sm break-all">
          Not a safe HTTP link: <code>{link.sourceUrl.slice(0, 300)}</code>
        </p>
      )}
      <p className="m-0 text-sm break-words">{link.rationale}</p>
      <p className="m-0 text-xs opacity-70">
        {link.publicationDate
          ? `Published ${formatManilaDate(link.publicationDate, "date")} · `
          : "Publication date not recorded · "}
        {link.confidence === null
          ? "Link confidence not recorded"
          : `Link confidence ${link.confidence}`}
      </p>
    </li>
  );
}

export function ClaimDetail({
  claimId,
  evidence,
  evidenceState,
}: {
  claimId: string;
  evidence: EvidenceOption[];
  evidenceState: EvidenceAvailability;
}) {
  const [view, setView] = useState<View>({ kind: "loading" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [reason, setReason] = useState("");
  const [proposal, setProposal] = useState<ReassessmentProposal | null>(null);
  const [reassessNotice, setReassessNotice] = useState<Notice | null>(null);
  const [reassessPending, setReassessPending] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchClaimDetail(claimId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.ok) {
          setView({ kind: "ready", data: result.data });
          return;
        }
        const described = describeClaimFailure(result.failure, "read");
        setView({
          kind: "error",
          message: described.message,
          signIn: described.signIn,
          unavailable: described.unavailable,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setView({
            kind: "error",
            message: "The claim detail could not be loaded. Try again.",
            signIn: false,
            unavailable: false,
          });
        }
      });
    return () => controller.abort();
  }, [claimId, refreshKey]);

  function refresh() {
    setRefreshKey((current) => current + 1);
  }

  async function requestReassessment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setReassessNotice(null);
    if (reason.trim().length < 10) {
      setReassessNotice({
        tone: "error",
        message: "A reason of at least 10 characters is required.",
      });
      return;
    }
    setReassessPending(true);
    try {
      const result = await postClaimJson(
        `/api/admin/claims/${encodeURIComponent(claimId)}/reassess`,
        { reason: reason.trim() },
      );
      if (!result.ok) {
        const described = describeClaimFailure(result.failure, "reassess");
        setReassessNotice({
          tone: "error",
          message: described.message,
          signIn: described.signIn,
        });
        return;
      }
      const parsed = reassessmentResponseSchema.safeParse(result.payload);
      if (!parsed.success) {
        setReassessNotice({
          tone: "error",
          message:
            "The reassessment response had an unexpected shape. The proposal audit event may still be recorded; refresh the corrections before retrying.",
        });
        return;
      }
      setProposal(parsed.data.data);
      setReason("");
      setReassessNotice({
        tone: "success",
        message:
          "Reassessment proposed and recorded in the audit history. No assessment was created or changed.",
      });
      refresh();
    } finally {
      setReassessPending(false);
    }
  }

  if (view.kind === "loading") {
    return (
      <p role="status" aria-busy="true" className="m-0 p-3 text-sm">
        Loading claim detail…
      </p>
    );
  }

  if (view.kind === "error") {
    return (
      <div className="grid gap-2 rounded-xl border border-base-300 p-3">
        <strong>Claim detail unavailable</strong>
        <p className="m-0 text-sm">{view.message}</p>
        {view.signIn ? (
          <Link
            className="quiet-link justify-self-start"
            href="/login?next=%2Fadmin%2Fclaims"
          >
            Sign in
          </Link>
        ) : null}
        {view.unavailable ? (
          <p className="m-0 text-xs opacity-70">
            Operator alternative:{" "}
            <code className="rounded bg-base-200 px-1">
              corepack pnpm operator:assess-claim
            </code>
          </p>
        ) : (
          <button
            className="btn btn-outline btn-sm justify-self-start"
            type="button"
            onClick={refresh}
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  const { data } = view;
  const { claim, independence, uncertainty, latestAssessment, corrections } =
    data;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`badge badge-outline badge-sm ${reviewBadgeClass(claim.reviewStatus)}`}
          >
            {plainLabel(claim.reviewStatus)}
          </span>
          <span className="signal-chip">method {claim.methodVersion}</span>
          <span className="text-xs opacity-70">
            Recorded {formatManilaDate(claim.createdAt)}
          </span>
        </div>
        <button
          className="btn btn-outline btn-xs"
          type="button"
          onClick={refresh}
        >
          Refresh detail
        </button>
      </div>

      <section className="grid gap-2" aria-labelledby={`${claimId}-record`}>
        <h3 id={`${claimId}-record`} className="m-0 text-sm font-semibold">
          Claim record
        </h3>
        <p className="m-0 text-sm break-words">{claim.normalizedClaim}</p>
        <dl className="grid gap-1 text-xs sm:grid-cols-2">
          <div>
            <dt className="opacity-70">Source content item</dt>
            <dd className="m-0 break-all">
              {claim.sourceContentItemId ?? "Not linked"}
            </dd>
          </div>
          <div>
            <dt className="opacity-70">Scope</dt>
            <dd className="m-0">{claim.scope ?? "Not recorded"}</dd>
          </div>
          {claim.claimSpan ? (
            <div className="sm:col-span-2">
              <dt className="opacity-70">Claim span</dt>
              <dd className="m-0 break-words">{claim.claimSpan}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section
        className="grid gap-2 rounded-xl border border-base-300 p-3"
        aria-labelledby={`${claimId}-uncertainty`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h3
            id={`${claimId}-uncertainty`}
            className="m-0 text-sm font-semibold"
          >
            Uncertainty and independence
          </h3>
          <span
            className={`badge badge-outline badge-sm ${uncertaintyBadgeClass(uncertainty.level)}`}
          >
            {plainLabel(uncertainty.level)} uncertainty
          </span>
          <span className="signal-chip">
            Lifecycle: {plainLabel(uncertainty.lifecycleState)}
          </span>
        </div>
        <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
          {uncertainty.reasons.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <span className="signal-chip">
            Supporting {uncertainty.supportingCount}
          </span>
          <span className="signal-chip">
            Contradicting {uncertainty.contradictingCount}
          </span>
          <span className="signal-chip">
            Qualifying {uncertainty.qualifyingCount}
          </span>
          <span className="signal-chip">
            Inconclusive {uncertainty.inconclusiveCount}
          </span>
        </div>
        <p className="m-0 text-sm">
          {independence.evidenceCount} evidence link
          {independence.evidenceCount === 1 ? "" : "s"} ·{" "}
          {independence.independentOriginCount} distinct origin group
          {independence.independentOriginCount === 1 ? "" : "s"} ·{" "}
          {independence.unknownOriginCount} unknown origin
          {independence.unknownOriginCount === 1 ? "" : "s"}
        </p>
        {Object.keys(independence.originCounts).length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {Object.entries(independence.originCounts).map(([label, count]) => (
              <span key={label} className="signal-chip">
                {plainLabel(label)}: {count}
              </span>
            ))}
          </div>
        ) : null}
        <ul className="m-0 grid list-disc gap-1 pl-5 text-xs opacity-70">
          {independence.limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section className="grid gap-2" aria-labelledby={`${claimId}-evidence`}>
        <h3 id={`${claimId}-evidence`} className="m-0 text-sm font-semibold">
          Evidence links ({data.evidenceLinks.length})
        </h3>
        {data.evidenceLinks.length === 0 ? (
          <p className="m-0 text-sm opacity-70">
            No evidence is linked to this claim.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {data.evidenceLinks.map((link) => (
              <EvidenceLinkCard
                key={`${link.evidenceItemId}-${link.relation}`}
                link={link}
              />
            ))}
          </ul>
        )}
      </section>

      <section
        className="grid gap-2 rounded-xl border border-base-300 p-3"
        aria-labelledby={`${claimId}-assessment`}
      >
        <h3 id={`${claimId}-assessment`} className="m-0 text-sm font-semibold">
          Latest assessment
        </h3>
        {latestAssessment === null ? (
          <p className="m-0 text-sm opacity-70">
            No assessment has been recorded for this claim.
          </p>
        ) : (
          <div className="grid gap-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="badge badge-info badge-sm">
                {plainLabel(latestAssessment.outcome)}
              </span>
              <span
                className={`badge badge-outline badge-sm ${reviewBadgeClass(latestAssessment.reviewStatus)}`}
              >
                {plainLabel(latestAssessment.reviewStatus)}
              </span>
              <span className="text-xs opacity-70">
                {formatManilaDate(latestAssessment.assessedAt)}
              </span>
              <span className="signal-chip">
                {latestAssessment.evidenceCount} cited evidence
              </span>
            </div>
            <p className="m-0 break-words">{latestAssessment.rationale}</p>
            <p className="m-0 text-xs break-all opacity-70">
              Methodology {latestAssessment.methodologyVersionId}
              {latestAssessment.confidence === null
                ? " · confidence not recorded"
                : ` · confidence ${latestAssessment.confidence}`}
              {latestAssessment.supersedesAssessmentId
                ? ` · supersedes ${latestAssessment.supersedesAssessmentId}`
                : ""}
            </p>
          </div>
        )}
      </section>

      <section
        className="grid gap-2 rounded-xl border border-base-300 p-3"
        aria-labelledby={`${claimId}-corrections`}
      >
        <h3 id={`${claimId}-corrections`} className="m-0 text-sm font-semibold">
          Corrections and revision history
        </h3>
        <p className="m-0 text-xs opacity-70">
          Append-only: {corrections.total} entr
          {corrections.total === 1 ? "y" : "ies"} recorded, showing{" "}
          {corrections.entries.length} (bounded to {corrections.limit}).
        </p>
        {corrections.entries.length === 0 ? (
          <p className="m-0 text-sm opacity-70">
            No corrections or reassessment proposals are recorded.
          </p>
        ) : (
          <ul className="grid list-none gap-2 p-0">
            {corrections.entries.map((entry) => (
              <CorrectionRow key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
      </section>

      <ClaimEvidenceForm
        claimId={claimId}
        evidence={evidence}
        evidenceState={evidenceState}
        onLinked={refresh}
      />

      <ClaimAssessmentForm
        claimId={claimId}
        evidenceLinks={data.evidenceLinks}
        onAssessed={refresh}
      />

      <div className="grid gap-2 rounded-xl border border-base-300 p-3">
        <h3 className="m-0 text-sm font-semibold">Request reassessment</h3>
        <p className="m-0 text-xs opacity-70">
          Records a proposal in the audit history and reports the evidence a
          reassessment would need. It never creates or changes an assessment.
        </p>
        <form className="grid gap-2" onSubmit={requestReassessment}>
          <label className="grid gap-1 text-sm">
            Reason (at least 10 characters)
            <textarea
              className="textarea textarea-bordered w-full min-w-0"
              rows={2}
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button
            className="btn btn-outline btn-sm justify-self-start"
            type="submit"
            disabled={reassessPending}
          >
            {reassessPending ? "Proposing…" : "Propose reassessment"}
          </button>
        </form>
        {proposal ? (
          <div className="grid gap-2 rounded-lg bg-base-200 p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`badge badge-outline badge-sm ${uncertaintyBadgeClass(proposal.uncertaintyLevel)}`}
              >
                {plainLabel(proposal.uncertaintyLevel)} uncertainty
              </span>
              <span className="signal-chip">
                Lifecycle: {plainLabel(proposal.lifecycleState)}
              </span>
              <span className="text-xs opacity-70">
                Proposed {formatManilaDate(proposal.proposedAt)}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-1 text-xs sm:grid-cols-3">
              <div>
                <dt className="opacity-70">Evidence</dt>
                <dd className="m-0">
                  {proposal.evidenceSummary.evidenceCount}
                </dd>
              </div>
              <div>
                <dt className="opacity-70">Origin groups</dt>
                <dd className="m-0">
                  {proposal.evidenceSummary.independentOriginCount}
                </dd>
              </div>
              <div>
                <dt className="opacity-70">Support / contradict</dt>
                <dd className="m-0">
                  {proposal.evidenceSummary.supportingCount} /{" "}
                  {proposal.evidenceSummary.contradictingCount}
                </dd>
              </div>
              <div>
                <dt className="opacity-70">Qualify / inconclusive</dt>
                <dd className="m-0">
                  {proposal.evidenceSummary.qualifyingCount} /{" "}
                  {proposal.evidenceSummary.inconclusiveCount}
                </dd>
              </div>
            </dl>
            <h4 className="m-0 text-sm font-semibold">Evidence needed</h4>
            <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
              {proposal.evidenceNeeded.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="m-0 text-xs break-all opacity-70">
              Audit event {proposal.auditEventId} · proposal only, no assessment
              written.
            </p>
          </div>
        ) : null}
        {reassessNotice ? (
          <p
            role={reassessNotice.tone === "error" ? "alert" : "status"}
            className={`registry-message m-0${reassessNotice.tone === "error" ? " registry-error" : " registry-message-success"}`}
          >
            {reassessNotice.message}{" "}
            {reassessNotice.signIn ? (
              <Link className="link" href="/login?next=%2Fadmin%2Fclaims">
                Sign in
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
