"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import {
  editorialOrientationCategories,
  editorialOrientationLabels,
} from "@/domain/media-intelligence";
import { formatManilaDate } from "@/lib/presentation";

const categoryDescriptions: Record<string, string> = {
  grassroots_progressive_left:
    "Recurring labor, peasant, human-rights, social-justice, and systemic-reform advocacy.",
  opposition_administration_critical:
    "Recurring watchdog focus or criticism of the sitting administration. Time-bound.",
  institutional_corporate_center:
    "Mainstream commercial or institutional straight-news practice. “Center” is descriptive, not a claim of neutrality.",
  establishment_pro_administration:
    "Recurring deference to sitting-administration narratives or established power. Requires a pattern.",
  populist_factional_partisan:
    "Recurring alignment with a faction, dynasty, regional base, or organized movement.",
  mixed_issue_dependent:
    "Mixed or issue-dependent evidence. Do not force one category.",
};

const categoryFallback = editorialOrientationCategories.map((value) => ({
  value,
  label: editorialOrientationLabels[value],
  description: categoryDescriptions[value] ?? "",
}));

const stateFallback = [
  {
    value: "category_assigned",
    label: "Category assigned",
    description:
      "One descriptive category is assigned for the disclosed scope and period.",
  },
  {
    value: "unclassified",
    label: "Unclassified",
    description:
      "No category is assigned. This is an honest empty state, not a hidden label.",
  },
  {
    value: "insufficient_evidence",
    label: "Insufficient evidence",
    description:
      "The available evidence does not support a category for this scope.",
  },
  {
    value: "under_review",
    label: "Under review",
    description: "A proposed assessment is being examined by a reviewer.",
  },
] as const;

function categoryLabel(value: string | null | undefined) {
  if (!value) return "No category";
  if (Object.hasOwn(editorialOrientationLabels, value)) {
    return editorialOrientationLabels[
      value as keyof typeof editorialOrientationLabels
    ];
  }
  return value.replaceAll("_", " ");
}

const assessmentSchema = z.looseObject({
  id: z.string(),
  subjectEntityId: z.string(),
  subjectName: z.string().optional(),
  category: z.string().nullable().optional(),
  state: z.string(),
  scope: z.string(),
  issueContext: z.string().nullable().optional(),
  periodStart: z.string().nullable().optional(),
  periodEnd: z.string().nullable().optional(),
  confidence: z.number().nullable().optional(),
  reviewStatus: z.string(),
  evidenceCount: z.number().optional(),
  evidenceReferences: z.array(z.unknown()).optional(),
  rationale: z.string().optional(),
  assessedAt: z.string().optional(),
});

const categorySchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

const stateSchema = z.object({
  value: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

const orientationResponseSchema = z.object({
  data: z.array(assessmentSchema),
  reviewableCount: z.number(),
  categories: z.array(categorySchema),
  states: z.array(stateSchema),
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
type OrientationCategory = z.infer<typeof categorySchema>;
type OrientationState = z.infer<typeof stateSchema>;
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
      reviewableCount: number;
      categories: OrientationCategory[];
      states: OrientationState[];
    };

function plainReview(value: string) {
  const labels: Record<string, string> = {
    draft: "Draft",
    under_review: "Being examined",
    reviewed: "Reviewed",
    disputed: "Disputed",
    corrected: "Corrected",
    superseded: "Updated assessment",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

function plainState(value: string) {
  const labels: Record<string, string> = {
    category_assigned: "Category assigned",
    unclassified: "Unclassified",
    insufficient_evidence: "Insufficient evidence",
    under_review: "Under review",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

function evidenceCount(assessment: Assessment) {
  if (typeof assessment.evidenceCount === "number") {
    return assessment.evidenceCount;
  }
  return assessment.evidenceReferences?.length ?? null;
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
}: {
  rows: EvidenceRow[];
  onChange: (rows: EvidenceRow[]) => void;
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
        Add evidence URL
      </button>
    </div>
  );
}

export function OrientationManager() {
  const [list, setList] = useState<ListState>({ kind: "loading" });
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
    category: "",
    state: "category_assigned",
    scope: "publisher",
    issueContext: "",
    periodStart: "",
    periodEnd: "",
    confidence: "",
    rationale: "",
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

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/orientation?limit=50", {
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
            "The orientation administration API is not available in this deployment yet. No assessments are displayed or changed.",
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
      const parsed = orientationResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setList({
          kind: "error",
          message:
            "The orientation administration API returned an unexpected shape.",
        });
        return;
      }
      setList({
        kind: "ready",
        assessments: parsed.data.data,
        reviewableCount: parsed.data.reviewableCount,
        categories:
          parsed.data.categories.length > 0
            ? parsed.data.categories
            : categoryFallback,
        states:
          parsed.data.states.length > 0
            ? parsed.data.states
            : [...stateFallback],
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setList({
        kind: "error",
        message: "Orientation assessments could not be loaded. Try again.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const categories = list.kind === "ready" ? list.categories : categoryFallback;
  const states = list.kind === "ready" ? list.states : [...stateFallback];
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

  async function submitProposal() {
    setNotice(null);
    if (!propose.subjectEntityId) {
      setNotice({ tone: "error", message: "Choose a publisher subject." });
      return;
    }
    if (!propose.rationale.trim()) {
      setNotice({ tone: "error", message: "A rationale is required." });
      return;
    }
    if (propose.state === "category_assigned" && !propose.category) {
      setNotice({
        tone: "error",
        message: "Choose a category when the state is “Category assigned”.",
      });
      return;
    }
    if (propose.state !== "category_assigned" && propose.category) {
      setNotice({
        tone: "error",
        message:
          "Unclassified, insufficient evidence, and under review carry no category.",
      });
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
      const response = await fetch("/api/admin/orientation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjectEntityId: propose.subjectEntityId,
          category:
            propose.state === "category_assigned" && propose.category
              ? propose.category
              : null,
          state: propose.state,
          scope: propose.scope.trim(),
          issueContext: propose.issueContext.trim() || undefined,
          periodStart: propose.periodStart || undefined,
          periodEnd: propose.periodEnd || undefined,
          confidence: propose.confidence
            ? Number(propose.confidence)
            : undefined,
          evidenceReferences,
          rationale: propose.rationale.trim(),
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: "Orientation assessment proposed as a draft.",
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
    const evidenceReferences = validEvidence(reviewEvidence) ?? [];
    setBusy("review");
    try {
      const response = await fetch(
        `/api/admin/orientation/${selected.id}/review`,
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
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: `Assessment ${review.decision === "verify" ? "verified" : "disputed"}.`,
      });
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
            : "Your account cannot manage orientation assessments."}
        </p>
        <Link className="quiet-link" href="/login?next=%2Fadmin%2Forientation">
          Go to sign in
        </Link>
      </div>
    );
  }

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
        Categories are descriptive and time-bound. They are not a credibility,
        truth, or rigor score, and they do not replace article framing, claim
        evidence, or ownership context. A category requires the state “Category
        assigned”; unclassified, insufficient evidence, and under review carry
        no category.
      </p>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="orientation-list-heading"
      >
        <h2 id="orientation-list-heading" className="m-0 text-lg">
          Stored assessments
        </h2>
        {list.kind === "loading" ? (
          <p role="status" className="m-0 text-sm">
            Loading orientation assessments…
          </p>
        ) : list.kind === "ready" ? (
          <>
            <p className="m-0 text-sm opacity-70">
              {assessments.length} assessment
              {assessments.length === 1 ? "" : "s"} shown ·{" "}
              {list.reviewableCount} awaiting review
            </p>
            {assessments.length === 0 ? (
              <p role="status" className="m-0 text-sm">
                No orientation assessments are stored.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0 xl:grid-cols-2">
                {assessments.map((assessment) => (
                  <li
                    key={assessment.id}
                    className="grid gap-1 rounded-xl border border-base-300 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>
                        {assessment.subjectName ?? assessment.subjectEntityId}
                      </strong>
                      <span className="signal-chip">
                        {categoryLabel(assessment.category)}
                      </span>
                      <span className="signal-chip">
                        {plainState(assessment.state)}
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
                      {evidenceCount(assessment) === null ? null : (
                        <span className="signal-chip">
                          {evidenceCount(assessment)} evidence link
                          {evidenceCount(assessment) === 1 ? "" : "s"}
                        </span>
                      )}
                    </div>
                    <p className="m-0 text-xs opacity-70">
                      {assessment.scope} ·{" "}
                      {assessment.periodStart || assessment.periodEnd
                        ? `${formatManilaDate(assessment.periodStart, "date")} – ${formatManilaDate(assessment.periodEnd, "date")}`
                        : "No assessment period recorded"}{" "}
                      · {formatManilaDate(assessment.assessedAt)}
                    </p>
                    {assessment.issueContext ? (
                      <p className="m-0 text-xs opacity-70">
                        Issue context / limitations: {assessment.issueContext}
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
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {list.kind === "unavailable"
                ? "Orientation administration is unavailable"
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
              <strong>
                Review: {selected.subjectName ?? selected.subjectEntityId}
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
              <label className="grid gap-1 text-sm">
                Decision
                <select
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
              </label>
              <p className="m-0 self-end text-xs opacity-70">
                Verification records a reviewed finding. Dispute records that
                the evidence does not support the assessment. The original row
                is kept.
              </p>
            </div>
            <label className="grid gap-1 text-sm">
              Rationale (required)
              <textarea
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
        aria-labelledby="orientation-propose-heading"
      >
        <h2 id="orientation-propose-heading" className="m-0 text-lg">
          Propose an assessment
        </h2>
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
          <label className="grid gap-1 text-sm">
            Publisher subject
            <select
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
          </label>
          <label className="grid gap-1 text-sm">
            State
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={propose.state}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  state: event.target.value,
                  category:
                    event.target.value === "category_assigned"
                      ? current.category
                      : "",
                }))
              }
            >
              {states.map((state) => (
                <option key={state.value} value={state.value}>
                  {state.label}
                </option>
              ))}
            </select>
            <span className="text-xs opacity-70">
              {states.find((entry) => entry.value === propose.state)
                ?.description ?? "No description supplied."}
            </span>
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            Category
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={propose.category}
              disabled={propose.state !== "category_assigned"}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  category: event.target.value,
                }))
              }
            >
              <option value="">No category</option>
              {categories.map((category) => (
                <option key={category.value} value={category.value}>
                  {category.label}
                </option>
              ))}
            </select>
            <span className="text-xs opacity-70">
              {propose.state === "category_assigned"
                ? (categories.find((entry) => entry.value === propose.category)
                    ?.description ??
                  "Choose one descriptive category, or “No category” if none fits.")
                : "No category is stored for unclassified, insufficient evidence, or under review."}
            </span>
          </label>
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
          <label className="grid gap-1 text-sm">
            Confidence (0–100)
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="number"
              min={0}
              max={100}
              value={propose.confidence}
              onChange={(event) =>
                setPropose((current) => ({
                  ...current,
                  confidence: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1 text-sm">
            Period start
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
            Period end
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
        <label className="grid gap-1 text-sm">
          Rationale (required)
          <textarea
            className="textarea textarea-bordered w-full text-sm"
            rows={2}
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
          Limitations / issue context
          <textarea
            className="textarea textarea-bordered w-full text-sm"
            rows={2}
            value={propose.issueContext}
            onChange={(event) =>
              setPropose((current) => ({
                ...current,
                issueContext: event.target.value,
              }))
            }
            placeholder="What this assessment does not cover, or the issue context it depends on."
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
