"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

/**
 * Interface for the editorial-practice administration API.
 *
 * Expected endpoints (not implemented in this workspace yet):
 * - GET  /api/admin/practice?dimension=&reviewStatus=&limit=
 * - POST /api/admin/practice
 * - POST /api/admin/practice/:assessmentId/review
 *
 * A 404 is shown as "unavailable", never as an empty list or a successful
 * mutation. A 409 is surfaced as a conflict. The recorded reviewer identity
 * always comes from the session; the reviewer label is display text only.
 *
 * The dimension and label catalogues are display vocabulary from the PRD. The
 * schema stores each dimension as text, so the API may return a narrower
 * catalogue; these fallbacks are used only when it returns none.
 */

type Option = { value: string; label: string; description?: string };

const dimensionFallback: Option[] = [
  {
    value: "verification_transparency",
    label: "Verification & transparency",
    description:
      "Sourcing, attribution, fact-checking, corrections, and how openly the process is documented. Rigor here does not establish political neutrality.",
  },
  {
    value: "reporting_opinion_separation",
    label: "Reporting vs opinion separation",
    description:
      "Whether news reporting is visibly distinguished from commentary, analysis, and personality-led opinion. An opinion-heavy mix is a format signal, not proof of inaccuracy.",
  },
  {
    value: "advocacy_partisanship",
    label: "Advocacy & partisanship",
    description:
      "Recurring advocacy or alignment with a cause, faction, or political camp. Partisan advocacy is not the same as false reporting, and it is not a simple bottom rung.",
  },
];

const labelFallback: Option[] = [
  {
    value: "verified_rigorous",
    label: "Verified Rigorous",
    description:
      "Documented, consistently demonstrated practices such as traceable primary sourcing, clear attribution, correction transparency, verification procedures, and separation of reporting and opinion.",
  },
  {
    value: "standard_editorial",
    label: "Standard Editorial",
    description:
      "An identifiable editorial process and baseline sourcing/correction practices, with some transparency limits or uneven public documentation.",
  },
  {
    value: "opinion_heavy",
    label: "Opinion-Heavy",
    description:
      "A substantial share of output is commentary, advocacy, analysis, or personality-led opinion. This describes the editorial mix, not factual rigor by itself.",
  },
  {
    value: "unverified_partisan",
    label: "Unverified / Partisan",
    description:
      "Used only with explicit reason codes: materially inadequate verification/transparency, or partisan advocacy not adequately separated from reporting. Partisan is not the same as false.",
  },
  {
    value: "insufficient_evidence",
    label: "Insufficient Evidence",
    description:
      "The default when available evidence does not support a defensible assessment.",
  },
];

/** Mirrors the `review_status` schema enum for display and filtering. */
const reviewStatusOptions = [
  { value: "draft", label: "Draft" },
  { value: "under_review", label: "Being examined" },
  { value: "reviewed", label: "Reviewed" },
  { value: "disputed", label: "Disputed" },
  { value: "corrected", label: "Corrected" },
  { value: "superseded", label: "Updated assessment" },
] as const;

const assessmentSchema = z.looseObject({
  id: z.string(),
  subjectEntityId: z.string(),
  subjectName: z.string().optional(),
  dimension: z.string(),
  label: z.string().nullable().optional(),
  rating: z.string().nullable().optional(),
  scope: z.string(),
  periodStart: z.string().nullable().optional(),
  periodEnd: z.string().nullable().optional(),
  confidence: z.number().nullable().optional(),
  reviewStatus: z.string(),
  evidenceCount: z.number().optional(),
  evidenceReferences: z.array(z.unknown()).optional(),
  rationale: z.string().optional(),
  limitations: z.string().optional(),
  assessedAt: z.string().optional(),
  reviewerLabel: z.string().nullable().optional(),
});

const optionSchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

const practiceResponseSchema = z.object({
  data: z.array(assessmentSchema),
  reviewableCount: z.number().optional(),
  dimensions: z.array(optionSchema).optional(),
  labels: z.array(optionSchema).optional(),
});

const directoryEntrySchema = z.looseObject({
  entityId: z.string().nullable().optional(),
  displayName: z.string(),
});

const directoryResponseSchema = z.object({
  data: z.array(directoryEntrySchema),
  pagination: z.object({ total: z.number() }).optional(),
});

type Assessment = z.infer<typeof assessmentSchema>;
type PublisherOption = { entityId: string; displayName: string };
type EvidenceRow = { sourceUrl: string; note: string };

type ListState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      assessments: Assessment[];
      reviewableCount: number | null;
      dimensions: Option[];
      labels: Option[];
    };

type Filters = { dimension: string; reviewStatus: string; limit: string };

function labelFor(options: Option[], value: string) {
  return options.find((option) => option.value === value)?.label ?? value;
}

function assessmentLabel(assessment: Assessment) {
  return assessment.label ?? assessment.rating ?? null;
}

function plainReview(value: string) {
  const labels: Record<string, string> = Object.fromEntries(
    reviewStatusOptions.map((option) => [option.value, option.label]),
  );
  return labels[value] ?? value.replaceAll("_", " ");
}

function evidenceCount(assessment: Assessment) {
  if (typeof assessment.evidenceCount === "number") {
    return assessment.evidenceCount;
  }
  if (assessment.evidenceReferences) {
    return assessment.evidenceReferences.length;
  }
  return null;
}

function displayPeriod(assessment: Assessment) {
  if (!assessment.periodStart && !assessment.periodEnd) {
    return "No assessment period recorded";
  }
  return `${formatManilaDate(assessment.periodStart, "date")} – ${formatManilaDate(
    assessment.periodEnd,
    "date",
  )}`;
}

async function readApiError(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (
      error &&
      typeof error === "object" &&
      "message" in error &&
      typeof error.message === "string"
    ) {
      return error.message;
    }
  }
  return `Request failed with status ${response.status}.`;
}

function EvidenceRows({
  rows,
  onChange,
  addLabel = "Add evidence URL",
}: {
  rows: EvidenceRow[];
  onChange: (rows: EvidenceRow[]) => void;
  addLabel?: string;
}) {
  return (
    <div className="grid gap-2">
      {rows.map((row, index) => (
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" key={index}>
          <label className="grid gap-1 text-sm">
            Evidence URL
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="url"
              value={row.sourceUrl}
              onChange={(event) =>
                onChange(
                  rows.map((entry, entryIndex) =>
                    entryIndex === index
                      ? { ...entry, sourceUrl: event.target.value }
                      : entry,
                  ),
                )
              }
              placeholder="https://example.org/evidence"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Note
            <input
              className="input input-bordered input-sm w-full min-w-0"
              value={row.note}
              onChange={(event) =>
                onChange(
                  rows.map((entry, entryIndex) =>
                    entryIndex === index
                      ? { ...entry, note: event.target.value }
                      : entry,
                  ),
                )
              }
            />
          </label>
          <button
            className="btn btn-ghost btn-sm self-end"
            type="button"
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
            disabled={rows.length === 1}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        className="btn btn-outline btn-sm justify-self-start"
        type="button"
        onClick={() => onChange([...rows, { sourceUrl: "", note: "" }])}
      >
        {addLabel}
      </button>
    </div>
  );
}

export function PracticeManager({
  reviewerDefault = "",
}: {
  reviewerDefault?: string;
}) {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [filters, setFilters] = useState<Filters>({
    dimension: "",
    reviewStatus: "",
    limit: "25",
  });
  const [appliedFilters, setAppliedFilters] = useState<Filters>({
    dimension: "",
    reviewStatus: "",
    limit: "25",
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [publishers, setPublishers] = useState<PublisherOption[]>([]);
  const [publisherQuery, setPublisherQuery] = useState("");
  const [publisherState, setPublisherState] = useState<
    "idle" | "loading" | "unavailable" | "ready"
  >("idle");
  const [publisherTotal, setPublisherTotal] = useState<number | null>(null);
  const [propose, setPropose] = useState({
    subjectEntityId: "",
    dimension: "",
    label: "",
    scope: "publisher",
    periodStart: "",
    periodEnd: "",
    confidence: "",
    rationale: "",
    limitations: "",
    reviewerLabel: reviewerDefault,
  });
  const [proposeEvidence, setProposeEvidence] = useState<EvidenceRow[]>([
    { sourceUrl: "", note: "" },
  ]);
  const [review, setReview] = useState({
    decision: "verify",
    rationale: "",
  });
  const [reviewEvidence, setReviewEvidence] = useState<EvidenceRow[]>([
    { sourceUrl: "", note: "" },
  ]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const params = new URLSearchParams({ limit: appliedFilters.limit });
        if (appliedFilters.dimension) {
          params.set("dimension", appliedFilters.dimension);
        }
        if (appliedFilters.reviewStatus) {
          params.set("reviewStatus", appliedFilters.reviewStatus);
        }
        const response = await fetch(`/api/admin/practice?${params}`, {
          signal,
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          setList({ kind: "unauthorized", status: response.status });
          return;
        }
        if (response.status === 404) {
          setList({
            kind: "unavailable",
            message:
              "The editorial-practice administration API is not available in this deployment yet. No assessments are displayed or changed.",
          });
          return;
        }
        if (!response.ok) {
          setList({
            kind: "error",
            message: `${await readApiError(response)} Nothing is estimated.`,
          });
          return;
        }
        const parsed = practiceResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setList({
            kind: "error",
            message:
              "The editorial-practice administration API returned an unexpected shape.",
          });
          return;
        }
        setList({
          kind: "ready",
          assessments: parsed.data.data,
          reviewableCount: parsed.data.reviewableCount ?? null,
          dimensions:
            parsed.data.dimensions && parsed.data.dimensions.length > 0
              ? parsed.data.dimensions
              : dimensionFallback,
          labels:
            parsed.data.labels && parsed.data.labels.length > 0
              ? parsed.data.labels
              : labelFallback,
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setList({
          kind: "error",
          message:
            "Editorial-practice assessments could not be loaded. Try again.",
        });
      }
    },
    [appliedFilters],
  );

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const dimensions =
    list.kind === "ready" ? list.dimensions : dimensionFallback;
  const labels = list.kind === "ready" ? list.labels : labelFallback;
  const assessments = list.kind === "ready" ? list.assessments : [];
  const selected =
    assessments.find((assessment) => assessment.id === selectedId) ?? null;

  async function findPublishers() {
    setPublisherState("loading");
    try {
      const params = new URLSearchParams({ page: "1", pageSize: "25" });
      if (publisherQuery.trim()) params.set("search", publisherQuery.trim());
      const response = await fetch(`/api/source-directory?${params}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        setPublisherState("unavailable");
        return;
      }
      const parsed = directoryResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setPublisherState("unavailable");
        return;
      }
      setPublishers(
        parsed.data.data.flatMap((entry) =>
          entry.entityId
            ? [{ entityId: entry.entityId, displayName: entry.displayName }]
            : [],
        ),
      );
      setPublisherTotal(parsed.data.pagination?.total ?? null);
      setPublisherState("ready");
    } catch {
      setPublisherState("unavailable");
    }
  }

  function validEvidence(rows: EvidenceRow[]) {
    const filtered = rows.filter(
      (row) => row.sourceUrl.trim() || row.note.trim(),
    );
    for (const row of filtered) {
      try {
        const url = new URL(row.sourceUrl.trim());
        if (!["http:", "https:"].includes(url.protocol)) return null;
      } catch {
        return null;
      }
      if (!row.note.trim()) return null;
    }
    return filtered.map((row) => ({
      sourceUrl: row.sourceUrl.trim(),
      note: row.note.trim(),
    }));
  }

  function manilaIsoDate(value: string) {
    if (!value) return undefined;
    const date = new Date(`${value}T00:00:00+08:00`);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }

  function confidenceError(value: string) {
    if (!value.trim()) return null;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
      return "Confidence must be a whole number from 0 to 100.";
    }
    return null;
  }

  async function submitProposal() {
    setNotice(null);
    if (!propose.subjectEntityId) {
      setNotice({ tone: "error", message: "Choose a publisher subject." });
      return;
    }
    if (!propose.dimension) {
      setNotice({ tone: "error", message: "Choose one assessment dimension." });
      return;
    }
    if (!propose.label) {
      setNotice({ tone: "error", message: "Choose a rating or label." });
      return;
    }
    if (!propose.scope.trim()) {
      setNotice({ tone: "error", message: "A scope is required." });
      return;
    }
    if (!propose.rationale.trim()) {
      setNotice({ tone: "error", message: "A rationale is required." });
      return;
    }
    const confidenceProblem = confidenceError(propose.confidence);
    if (confidenceProblem) {
      setNotice({ tone: "error", message: confidenceProblem });
      return;
    }
    if (
      propose.periodStart &&
      propose.periodEnd &&
      propose.periodEnd <= propose.periodStart
    ) {
      setNotice({
        tone: "error",
        message: "The period end must be later than the period start.",
      });
      return;
    }
    const evidenceReferences = validEvidence(proposeEvidence);
    if (!evidenceReferences || evidenceReferences.length === 0) {
      setNotice({
        tone: "error",
        message: "Each evidence row needs an http(s) URL and a note.",
      });
      return;
    }
    setBusy("propose");
    try {
      const response = await fetch("/api/admin/practice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjectEntityId: propose.subjectEntityId,
          dimension: propose.dimension,
          label: propose.label,
          scope: propose.scope.trim(),
          periodStart: manilaIsoDate(propose.periodStart),
          periodEnd: manilaIsoDate(propose.periodEnd),
          confidence: propose.confidence
            ? Number(propose.confidence)
            : undefined,
          evidenceReferences,
          rationale: propose.rationale.trim(),
          limitations: propose.limitations.trim() || undefined,
          reviewerLabel: propose.reviewerLabel.trim() || undefined,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setNotice({
          tone: "error",
          message:
            "The editorial-practice administration API is not available in this deployment. Nothing was saved.",
        });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: "Editorial-practice assessment proposed as a draft.",
      });
      await load();
    } catch {
      setNotice({ tone: "error", message: "The proposal could not be saved." });
    } finally {
      setBusy(null);
    }
  }

  async function submitReview() {
    if (!selected) return;
    setNotice(null);
    if (!review.rationale.trim()) {
      setNotice({ tone: "error", message: "A review rationale is required." });
      return;
    }
    const evidenceReferences = validEvidence(reviewEvidence);
    if (!evidenceReferences) {
      setNotice({
        tone: "error",
        message: "Each evidence row needs an http(s) URL and a note.",
      });
      return;
    }
    setBusy("review");
    try {
      const response = await fetch(
        `/api/admin/practice/${selected.id}/review`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            decision: review.decision,
            rationale: review.rationale.trim(),
            evidenceReferences,
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (response.status === 404) {
        setNotice({
          tone: "error",
          message:
            "The editorial-practice administration API is not available in this deployment. Nothing was saved.",
        });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: `Assessment ${review.decision === "verify" ? "verified" : "disputed"}. The original row is kept.`,
      });
      setSelectedId(null);
      setReview({ decision: "verify", rationale: "" });
      await load();
    } catch {
      setNotice({ tone: "error", message: "The review could not be saved." });
    } finally {
      setBusy(null);
    }
  }

  if (list.kind === "unauthorized") {
    return (
      <div className="grid gap-2 rounded-2xl border border-warning bg-warning/10 p-4">
        <strong>
          {list.status === 401 ? "Sign in required" : "Not authorized"}
        </strong>
        <p className="m-0 text-sm">
          {list.status === 401
            ? "Your session is missing or expired."
            : "Your account cannot manage editorial-practice assessments."}
        </p>
        <Link className="quiet-link" href="/login?next=%2Fadmin%2Fpractice">
          Go to sign in
        </Link>
      </div>
    );
  }

  const selectedDimension = dimensions.find(
    (dimension) => dimension.value === propose.dimension,
  );
  const selectedLabel = labels.find((label) => label.value === propose.label);

  return (
    <div className="grid gap-4">
      {notice ? (
        <p
          className={`m-0 rounded-xl border p-3 text-sm ${
            notice.tone === "success"
              ? "border-success bg-success/10"
              : "border-error bg-error/10"
          }`}
          role={notice.tone === "success" ? "status" : "alert"}
        >
          {notice.message}
        </p>
      ) : null}

      <p className="m-0 rounded-xl border border-base-300 bg-base-100 p-3 text-sm">
        Verification &amp; transparency, reporting-versus-opinion separation,
        and advocacy/partisanship are assessed as{" "}
        <strong>separate dimensions</strong> and are never combined into one
        credibility score. A dimension assessment is descriptive and time-bound:
        it covers only its stated scope, period, and evidence, and it does not
        establish factual accuracy or intent by itself.
      </p>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="practice-list-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="practice-list-heading" className="m-0 text-lg">
            Stored assessments
          </h2>
          <button
            className="btn btn-outline btn-xs"
            type="button"
            onClick={() => {
              setList({ kind: "loading" });
              void load();
            }}
          >
            Refresh
          </button>
        </div>

        <form
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedFilters(filters);
          }}
        >
          <div className="grid gap-1 text-sm">
            <label htmlFor="practice-filter-dimension">Dimension</label>
            <select
              id="practice-filter-dimension"
              className="select select-bordered select-sm w-full min-w-0"
              value={filters.dimension}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  dimension: event.target.value,
                }))
              }
            >
              <option value="">Any dimension</option>
              {dimensions.map((dimension) => (
                <option key={dimension.value} value={dimension.value}>
                  {dimension.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1 text-sm">
            <label htmlFor="practice-filter-review">Review status</label>
            <select
              id="practice-filter-review"
              className="select select-bordered select-sm w-full min-w-0"
              value={filters.reviewStatus}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  reviewStatus: event.target.value,
                }))
              }
            >
              <option value="">Any review status</option>
              {reviewStatusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1 text-sm">
            <label htmlFor="practice-filter-limit">Limit</label>
            <select
              id="practice-filter-limit"
              className="select select-bordered select-sm w-full min-w-0"
              value={filters.limit}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  limit: event.target.value,
                }))
              }
            >
              {["25", "50"].map((value) => (
                <option key={value} value={value}>
                  {value} rows
                </option>
              ))}
            </select>
          </div>
          <button
            className="btn btn-outline btn-sm justify-self-start self-end"
            type="submit"
          >
            Apply filters
          </button>
        </form>

        {list.kind === "loading" ? (
          <p role="status" className="m-0 text-sm">
            Loading editorial-practice assessments…
          </p>
        ) : list.kind === "ready" ? (
          <>
            <p className="m-0 text-sm opacity-70">
              {assessments.length} assessment
              {assessments.length === 1 ? "" : "s"} shown (bounded to{" "}
              {appliedFilters.limit})
              {list.reviewableCount === null
                ? ""
                : ` · ${list.reviewableCount} awaiting review`}
            </p>
            {assessments.length === 0 ? (
              <p role="status" className="m-0 text-sm">
                No editorial-practice assessments match the current filters.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0 xl:grid-cols-2">
                {assessments.map((assessment) => {
                  const count = evidenceCount(assessment);
                  return (
                    <li
                      key={assessment.id}
                      className="grid min-w-0 gap-1 rounded-xl border border-base-300 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="min-w-0 break-words">
                          {assessment.subjectName ?? assessment.subjectEntityId}
                        </strong>
                        <span className="signal-chip">
                          {labelFor(dimensions, assessment.dimension)}
                        </span>
                        <span className="signal-chip">
                          {assessmentLabel(assessment) === null
                            ? "No label recorded"
                            : labelFor(
                                labels,
                                assessmentLabel(assessment) as string,
                              )}
                        </span>
                        <span
                          className={`signal-chip ${
                            assessment.reviewStatus === "reviewed"
                              ? ""
                              : "signal-chip-warning"
                          }`}
                        >
                          {plainReview(assessment.reviewStatus)}
                        </span>
                        <span className="signal-chip">
                          {assessment.confidence === null ||
                          assessment.confidence === undefined
                            ? "Confidence unrecorded"
                            : `Confidence ${assessment.confidence} of 100`}
                        </span>
                        <span className="signal-chip">
                          {count === null
                            ? "Evidence count unavailable"
                            : `${count} evidence reference${count === 1 ? "" : "s"}`}
                        </span>
                      </div>
                      <p className="m-0 text-xs opacity-70">
                        Scope: {assessment.scope} · {displayPeriod(assessment)}{" "}
                        · Assessed {formatManilaDate(assessment.assessedAt)}
                      </p>
                      {assessment.limitations ? (
                        <p className="m-0 text-xs opacity-70">
                          Limitations: {assessment.limitations}
                        </p>
                      ) : null}
                      {assessment.rationale ? (
                        <p className="m-0 text-sm">{assessment.rationale}</p>
                      ) : null}
                      <button
                        className="btn btn-outline btn-xs justify-self-start"
                        type="button"
                        onClick={() => setSelectedId(assessment.id)}
                      >
                        Review this assessment
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {list.kind === "unavailable"
                ? "Editorial-practice administration is unavailable"
                : "Assessments could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{list.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setList({ kind: "loading" });
                void load();
              }}
            >
              Retry
            </button>
          </div>
        )}

        {selected ? (
          <div className="grid gap-3 rounded-xl border border-base-300 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="min-w-0 break-words">
                Review: {selected.subjectName ?? selected.subjectEntityId} ·{" "}
                {labelFor(dimensions, selected.dimension)}
              </strong>
              <button
                className="btn btn-ghost btn-xs"
                type="button"
                onClick={() => setSelectedId(null)}
              >
                Close
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="grid gap-1 text-sm">
                <label htmlFor="practice-review-decision">Decision</label>
                <select
                  id="practice-review-decision"
                  className="select select-bordered select-sm w-full min-w-0"
                  value={review.decision}
                  onChange={(event) =>
                    setReview((current) => ({
                      ...current,
                      decision: event.target.value,
                    }))
                  }
                >
                  <option value="verify">Verify</option>
                  <option value="dispute">Dispute</option>
                </select>
              </div>
              <p className="m-0 self-end text-xs opacity-70">
                Verification records a reviewed finding. Dispute records that
                the evidence does not support the assessment. The original row
                is kept and a review never rewrites history.
              </p>
            </div>
            <label
              className="grid gap-1 text-sm"
              htmlFor="practice-review-rationale"
            >
              Review rationale (required)
              <textarea
                id="practice-review-rationale"
                className="textarea textarea-bordered w-full text-sm"
                rows={2}
                value={review.rationale}
                onChange={(event) =>
                  setReview((current) => ({
                    ...current,
                    rationale: event.target.value,
                  }))
                }
              />
            </label>
            <EvidenceRows rows={reviewEvidence} onChange={setReviewEvidence} />
            <button
              className="btn-reader justify-self-start"
              type="button"
              disabled={busy !== null}
              onClick={() => void submitReview()}
            >
              {busy === "review" ? "Saving…" : "Submit review"}
            </button>
          </div>
        ) : null}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="practice-propose-heading"
      >
        <h2 id="practice-propose-heading" className="m-0 text-lg">
          Propose an assessment
        </h2>
        <p className="m-0 text-xs opacity-70">
          One proposal covers one dimension. Never combine the three dimensions
          into a single score or label. A proposal enters review as a draft; it
          is not a finding until a reviewer records a decision.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-sm">
            Find publisher
            <input
              className="input input-bordered input-sm w-full min-w-0"
              value={publisherQuery}
              onChange={(event) => setPublisherQuery(event.target.value)}
              placeholder="Publisher name"
            />
          </label>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => void findPublishers()}
            disabled={publisherState === "loading"}
          >
            Search directory
          </button>
        </div>
        <p className="m-0 text-xs opacity-70">
          {publisherState === "ready"
            ? `${publishers.length} publisher${publishers.length === 1 ? "" : "s"} shown${
                publisherTotal === null ? "" : ` of ${publisherTotal}`
              } from the bounded source directory.`
            : publisherState === "unavailable"
              ? "The source directory is unavailable; no publisher can be selected right now."
              : "Search the existing source directory to choose a subject."}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1 text-sm">
            <label htmlFor="practice-subject">Publisher subject</label>
            <select
              id="practice-subject"
              className="select select-bordered select-sm w-full min-w-0"
              value={propose.subjectEntityId}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  subjectEntityId: event.target.value,
                }))
              }
            >
              <option value="">Choose a publisher</option>
              {publishers.map((publisher) => (
                <option key={publisher.entityId} value={publisher.entityId}>
                  {publisher.displayName}
                </option>
              ))}
            </select>
          </div>
          <label className="grid gap-1 text-sm">
            Scope
            <input
              className="input input-bordered input-sm w-full min-w-0"
              value={propose.scope}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  scope: event.target.value,
                }))
              }
            />
          </label>
          <div className="grid gap-1 text-sm sm:col-span-2">
            <label htmlFor="practice-dimension">Assessment dimension</label>
            <select
              id="practice-dimension"
              aria-describedby="practice-dimension-help"
              className="select select-bordered select-sm w-full min-w-0"
              value={propose.dimension}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  dimension: event.target.value,
                }))
              }
            >
              <option value="">Choose one dimension</option>
              {dimensions.map((dimension) => (
                <option key={dimension.value} value={dimension.value}>
                  {dimension.label}
                </option>
              ))}
            </select>
            <span id="practice-dimension-help" className="text-xs opacity-70">
              {selectedDimension?.description ??
                "Each dimension is assessed on its own. They are not averaged or combined."}
            </span>
          </div>
          <div className="grid gap-1 text-sm sm:col-span-2">
            <label htmlFor="practice-label">Rating / label</label>
            <select
              id="practice-label"
              aria-describedby="practice-label-help"
              className="select select-bordered select-sm w-full min-w-0"
              value={propose.label}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  label: event.target.value,
                }))
              }
            >
              <option value="">Choose a label</option>
              {labels.map((label) => (
                <option key={label.value} value={label.value}>
                  {label.label}
                </option>
              ))}
            </select>
            <span id="practice-label-help" className="text-xs opacity-70">
              {selectedLabel?.description ??
                "A label describes the selected dimension for the stated scope and period. It is not a credibility score."}
            </span>
          </div>
          <label className="grid gap-1 text-sm">
            Confidence (0–100)
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="number"
              min={0}
              max={100}
              step={1}
              value={propose.confidence}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  confidence: event.target.value,
                }))
              }
            />
          </label>
          <div className="grid gap-1 text-sm">
            <label htmlFor="practice-reviewer-label">
              Reviewer label (optional)
            </label>
            <input
              id="practice-reviewer-label"
              aria-describedby="practice-reviewer-label-help"
              className="input input-bordered input-sm w-full min-w-0"
              value={propose.reviewerLabel}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  reviewerLabel: event.target.value,
                }))
              }
              placeholder="Shown with the review record"
            />
            <span
              id="practice-reviewer-label-help"
              className="text-xs opacity-70"
            >
              Defaults to the signed-in label when known. The recorded reviewer
              identity comes from your session, not this field.
            </span>
          </div>
          <label className="grid gap-1 text-sm">
            Period start (optional)
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="date"
              value={propose.periodStart}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  periodStart: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1 text-sm">
            Period end (optional)
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="date"
              value={propose.periodEnd}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  periodEnd: event.target.value,
                }))
              }
            />
          </label>
        </div>
        <label
          className="grid gap-1 text-sm"
          htmlFor="practice-proposal-rationale"
        >
          Assessment rationale (required)
          <textarea
            id="practice-proposal-rationale"
            className="textarea textarea-bordered w-full text-sm"
            rows={3}
            value={propose.rationale}
            onChange={(event) =>
              setPropose((current) => ({
                ...current,
                rationale: event.target.value,
              }))
            }
          />
        </label>
        <label className="grid gap-1 text-sm">
          Limitations (optional)
          <textarea
            className="textarea textarea-bordered w-full text-sm"
            rows={2}
            value={propose.limitations}
            onChange={(event) =>
              setPropose((current) => ({
                ...current,
                limitations: event.target.value,
              }))
            }
            placeholder="What this assessment does not cover, or what evidence is missing."
          />
        </label>
        <EvidenceRows rows={proposeEvidence} onChange={setProposeEvidence} />
        <button
          className="btn-reader justify-self-start"
          type="button"
          disabled={busy !== null}
          onClick={() => void submitProposal()}
        >
          {busy === "propose" ? "Saving…" : "Propose assessment"}
        </button>
      </section>
    </div>
  );
}
