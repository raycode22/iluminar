"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

export type LatestFramingReview = {
  decision: string;
  rationale: string;
  reviewerLabel: string;
  createdAt: string;
};

export type FramingQueueItem = {
  id: string;
  contentItemId: string;
  articleTitle: string;
  assessedAt: string;
  confidence: number | null;
  reviewStatus: string;
  tone: string | null;
  headlineIntensity: string | null;
  modelIdentifier: string | null;
  promptVersion: string | null;
  methodVersion: string | null;
  latestReview:
    | ({ state: "recorded" } & LatestFramingReview)
    | { state: "none" }
    | { state: "unavailable" };
};

const rationaleMinLength = 20;

const evidenceReferenceSchema = z.object({
  url: z.string(),
  note: z.string().nullish(),
});

const reviewRecordSchema = z.object({
  id: z.string(),
  assessmentId: z.string(),
  decision: z.enum(["accept", "dispute", "correct"]),
  rationale: z.string(),
  reviewerLabel: z.string(),
  reviewerUserId: z.string().nullish(),
  evidenceReferences: z.array(evidenceReferenceSchema).nullish(),
  correctedObservations: z.unknown().nullish(),
  createdAt: z.string(),
});

const historyResponseSchema = z.object({
  data: z.array(reviewRecordSchema),
  limit: z.number().optional(),
  disclosed: z.object({ reviewerIdentity: z.string().optional() }).optional(),
});

const createResponseSchema = z.object({ data: reviewRecordSchema });

type ReviewRecord = z.infer<typeof reviewRecordSchema>;
type Decision = ReviewRecord["decision"];

type HistoryState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "notFound" }
  | { kind: "unavailable"; message: string }
  | {
      kind: "ready";
      reviews: ReviewRecord[];
      limit: number | null;
      reviewerIdentityDisclosed: boolean;
    };

type Notice = { tone: "success" | "error"; message: string };

type EvidenceRow = { key: number; url: string; note: string };

function label(value: string) {
  return value.replaceAll("_", " ");
}

function decisionTone(decision: string) {
  if (decision === "accept") return "text-success";
  if (decision === "dispute") return "text-error";
  if (decision === "correct") return "text-warning";
  return "";
}

function safeEvidenceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function readApiError(body: unknown, status: number): string {
  if (!body || typeof body !== "object" || !("error" in body)) {
    return `The review API returned ${status}. Nothing was recorded.`;
  }
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== "object") {
    return `The review API returned ${status}. Nothing was recorded.`;
  }
  const message =
    "message" in error && typeof error.message === "string"
      ? error.message
      : `The review API returned ${status}. Nothing was recorded.`;
  const details = "details" in error ? error.details : null;
  const issues = Array.isArray(details)
    ? details
        .map((issue) =>
          issue &&
          typeof issue === "object" &&
          "message" in issue &&
          typeof issue.message === "string"
            ? issue.message
            : null,
        )
        .filter((issue): issue is string => issue !== null)
    : [];
  return issues.length > 0 ? `${message}: ${issues.join("; ")}` : message;
}

export function FramingReviewQueue({
  items,
  reviewerDefault,
  queueLimit,
}: {
  items: FramingQueueItem[];
  reviewerDefault: string;
  queueLimit: number;
}) {
  const router = useRouter();
  const nextEvidenceKey = useRef(2);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    forId: string;
    state: HistoryState;
  } | null>(null);
  const [historyReload, setHistoryReload] = useState(0);
  const [decision, setDecision] = useState<Decision>("accept");
  const [rationale, setRationale] = useState("");
  const [reviewerLabel, setReviewerLabel] = useState(reviewerDefault);
  const [evidenceRows, setEvidenceRows] = useState<EvidenceRow[]>([
    { key: 1, url: "", note: "" },
  ]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const visibleHistory: HistoryState =
    history && history.forId === selectedId
      ? history.state
      : { kind: "loading" };

  useEffect(() => {
    if (!selectedId) return;
    const forId = selectedId;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `/api/framing-assessments/${forId}/review?limit=25`,
          { signal: controller.signal, cache: "no-store" },
        );
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setHistory({
            forId,
            state: { kind: "unauthorized", status: response.status },
          });
          return;
        }
        if (response.status === 404) {
          setHistory({ forId, state: { kind: "notFound" } });
          return;
        }
        if (!response.ok) {
          setHistory({
            forId,
            state: {
              kind: "unavailable",
              message: `Review history unavailable (HTTP ${response.status}).`,
            },
          });
          return;
        }
        const parsed = historyResponseSchema.safeParse(
          await response.json().catch(() => null),
        );
        if (!parsed.success) {
          setHistory({
            forId,
            state: {
              kind: "unavailable",
              message:
                "The review API answered with a response this page could not read.",
            },
          });
          return;
        }
        setHistory({
          forId,
          state: {
            kind: "ready",
            reviews: parsed.data.data,
            limit: parsed.data.limit ?? null,
            reviewerIdentityDisclosed:
              parsed.data.disclosed?.reviewerIdentity ===
              "returned_to_users_manage_holder",
          },
        });
      } catch {
        if (controller.signal.aborted) return;
        setHistory({
          forId,
          state: {
            kind: "unavailable",
            message: "The review history could not be reached.",
          },
        });
      }
    })();
    return () => controller.abort();
  }, [selectedId, historyReload]);

  function toggle(item: FramingQueueItem) {
    if (selectedId === item.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(item.id);
    setHistory({ forId: item.id, state: { kind: "loading" } });
    setDecision("accept");
    setRationale("");
    setEvidenceRows([{ key: nextEvidenceKey.current++, url: "", note: "" }]);
    setNotice(null);
  }

  function updateEvidenceRow(
    key: number,
    field: "url" | "note",
    value: string,
  ) {
    setEvidenceRows((rows) =>
      rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    );
  }

  function addEvidenceRow() {
    setEvidenceRows((rows) => [
      ...rows,
      { key: nextEvidenceKey.current++, url: "", note: "" },
    ]);
  }

  function removeEvidenceRow(key: number) {
    setEvidenceRows((rows) =>
      rows.length > 1 ? rows.filter((row) => row.key !== key) : rows,
    );
  }

  function buildPayload():
    | {
        ok: true;
        payload: {
          decision: Decision;
          rationale: string;
          reviewerLabel: string;
          evidenceReferences: { url: string; note?: string }[];
        };
      }
    | { ok: false; message: string } {
    const trimmedRationale = rationale.trim();
    if (trimmedRationale.length < rationaleMinLength) {
      return {
        ok: false,
        message: `A rationale of at least ${rationaleMinLength} characters is required.`,
      };
    }
    const trimmedLabel = reviewerLabel.trim();
    if (trimmedLabel.length < 2) {
      return { ok: false, message: "A reviewer label is required." };
    }
    if (decision === "correct") {
      return {
        ok: false,
        message:
          "Corrections require the operator CLI; this form does not collect corrected observations.",
      };
    }
    const evidenceReferences: { url: string; note?: string }[] = [];
    for (const [index, row] of evidenceRows.entries()) {
      const url = row.url.trim();
      const note = row.note.trim();
      if (!url) {
        if (note) {
          return {
            ok: false,
            message: `Evidence row ${index + 1} has a note but no URL. Add a URL or clear the row.`,
          };
        }
        continue;
      }
      const valid = safeEvidenceUrl(url);
      if (!valid) {
        return {
          ok: false,
          message: `Evidence row ${index + 1} must be a credential-free http(s) URL.`,
        };
      }
      evidenceReferences.push(note ? { url: valid, note } : { url: valid });
    }
    if (decision === "accept" && evidenceReferences.length === 0) {
      return {
        ok: false,
        message: "An accept decision requires at least one evidence URL.",
      };
    }
    return {
      ok: true,
      payload: {
        decision,
        rationale: trimmedRationale,
        reviewerLabel: trimmedLabel,
        evidenceReferences,
      },
    };
  }

  async function submit() {
    if (!selectedId) return;
    const built = buildPayload();
    if (!built.ok) {
      setNotice({ tone: "error", message: built.message });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/framing-assessments/${selectedId}/review`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(built.payload),
        },
      );
      const body: unknown = await response.json().catch(() => null);
      if (response.status === 401 || response.status === 403) {
        setNotice({
          tone: "error",
          message:
            response.status === 401
              ? "Sign in required. The review was not recorded."
              : "Not authorized to review. The review was not recorded.",
        });
        return;
      }
      if (response.status === 404) {
        setNotice({
          tone: "error",
          message:
            "This assessment no longer exists (404). The review was not recorded.",
        });
        return;
      }
      if (response.status === 409) {
        setNotice({
          tone: "error",
          message:
            "The review could not be stored because of a conflict (409). Reload the history and retry.",
        });
        setHistoryReload((value) => value + 1);
        return;
      }
      if (!response.ok) {
        setNotice({
          tone: "error",
          message: readApiError(body, response.status),
        });
        return;
      }
      const parsed = createResponseSchema.safeParse(body);
      if (!parsed.success) {
        setNotice({
          tone: "error",
          message:
            "The API accepted the request but returned no readable confirmation. Reload the history to check whether a review was recorded; this page does not assume success.",
        });
        setHistoryReload((value) => value + 1);
        return;
      }
      setNotice({
        tone: "success",
        message: `Review recorded: ${label(parsed.data.data.decision)} by ${parsed.data.data.reviewerLabel} · ${formatManilaDate(parsed.data.data.createdAt)}. The original assessment was not modified.`,
      });
      setRationale("");
      setEvidenceRows([{ key: nextEvidenceKey.current++, url: "", note: "" }]);
      setHistoryReload((value) => value + 1);
      router.refresh();
    } catch {
      setNotice({
        tone: "error",
        message:
          "The review request failed before the API answered. Nothing is confirmed as recorded.",
      });
    } finally {
      setBusy(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className="grid gap-2 rounded-2xl border border-base-300 bg-base-100 p-4">
        <h2 className="m-0 text-lg">No framing assessments stored</h2>
        <p className="m-0 text-sm opacity-70">
          The queue stays empty rather than showing invented drafts. Produce an
          assessment from an article record or with the local operator command,
          then return here to review it.
        </p>
        <Link className="quiet-link text-sm" href="/framing">
          Open the framing matrix
        </Link>
      </div>
    );
  }

  return (
    <section className="grid gap-3" aria-labelledby="framing-review-queue">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="framing-review-queue" className="m-0 text-lg">
          Draft queue
        </h2>
        <p className="m-0 text-xs opacity-70">
          Newest first · bounded to {queueLimit} assessments
          {items.length === queueLimit
            ? " (the limit was reached; older drafts are not shown)"
            : ` (${items.length} shown)`}
        </p>
      </div>
      <ol className="m-0 grid list-none gap-3 p-0">
        {items.map((item) => {
          const open = item.id === selectedId;
          const panelId = `framing-review-panel-${item.id}`;
          const headingId = `framing-review-heading-${item.id}`;
          return (
            <li key={item.id} className="min-w-0">
              <article
                className={`grid min-w-0 gap-2 rounded-2xl border bg-base-100 p-4 ${
                  open ? "border-primary" : "border-base-300"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="grid min-w-0 gap-1">
                    <h3
                      id={headingId}
                      className="m-0 text-base font-bold break-words"
                    >
                      <Link
                        className="hover:underline"
                        href={`/articles/${item.contentItemId}`}
                      >
                        {item.articleTitle}
                      </Link>
                    </h3>
                    <div className="framing-badges">
                      <span className="signal-chip">
                        Tone: {item.tone ? label(item.tone) : "unreadable"}
                      </span>
                      <span className="signal-chip">
                        Intensity:{" "}
                        {item.headlineIntensity
                          ? label(item.headlineIntensity)
                          : "unrecorded"}
                      </span>
                      <span className="signal-chip">
                        Confidence:{" "}
                        {item.confidence === null
                          ? "unrecorded"
                          : `${item.confidence}/100`}
                      </span>
                      <span className="signal-chip">
                        Review state: {label(item.reviewStatus)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    aria-expanded={open}
                    aria-controls={panelId}
                    onClick={() => toggle(item)}
                  >
                    {open ? "Close review" : "Review"}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="opacity-70">
                    Assessed{" "}
                    <time dateTime={item.assessedAt}>
                      {formatManilaDate(item.assessedAt)}
                    </time>
                  </span>
                  {item.latestReview.state === "recorded" ? (
                    <span className="signal-chip">
                      <span
                        className={decisionTone(item.latestReview.decision)}
                      >
                        Latest human review: {label(item.latestReview.decision)}
                      </span>{" "}
                      · {item.latestReview.reviewerLabel} ·{" "}
                      {formatManilaDate(item.latestReview.createdAt)}
                    </span>
                  ) : item.latestReview.state === "none" ? (
                    <span className="signal-chip">
                      No human review recorded
                    </span>
                  ) : (
                    <span className="signal-chip">
                      Latest human review could not be read
                    </span>
                  )}
                </div>
                <details className="text-xs">
                  <summary>How this was produced</summary>
                  <p className="m-0 opacity-70">
                    Model {item.modelIdentifier ?? "unrecorded"} · prompt{" "}
                    {item.promptVersion ?? "unrecorded"} · method{" "}
                    {item.methodVersion ?? "unrecorded"}
                  </p>
                </details>

                {open ? (
                  <section
                    id={panelId}
                    aria-labelledby={headingId}
                    className="mt-1 grid min-w-0 gap-3 rounded-xl border border-base-300 bg-base-200/40 p-3"
                  >
                    <div className="grid gap-1">
                      <h4 className="m-0 text-sm font-bold">Review history</h4>
                      <p className="m-0 text-xs opacity-70">
                        Reviews are append-only. This history never rewrites the
                        assessment shown above.
                      </p>
                    </div>
                    {visibleHistory.kind === "loading" ? (
                      <p role="status" className="m-0 text-sm opacity-70">
                        Loading review history…
                      </p>
                    ) : visibleHistory.kind === "unauthorized" ? (
                      <div
                        className="grid gap-1 rounded-lg border border-warning bg-warning/10 p-3 text-sm"
                        role="alert"
                      >
                        <strong>
                          {visibleHistory.status === 401
                            ? "Sign in required"
                            : "Not authorized"}
                        </strong>
                        <p className="m-0">
                          {visibleHistory.status === 401
                            ? "Your session is missing or expired, so the review history was not loaded."
                            : "Your account cannot read framing review history."}
                        </p>
                        <Link
                          className="quiet-link"
                          href="/login?next=%2Fadmin%2Fframing-review"
                        >
                          Go to sign in
                        </Link>
                      </div>
                    ) : visibleHistory.kind === "notFound" ? (
                      <p className="m-0 text-sm" role="alert">
                        This assessment no longer exists (404). No history or
                        review can be shown for it.
                      </p>
                    ) : visibleHistory.kind === "unavailable" ? (
                      <p className="m-0 text-sm" role="alert">
                        {visibleHistory.message}
                      </p>
                    ) : (
                      <div className="grid gap-2">
                        <p className="m-0 text-xs opacity-70">
                          {visibleHistory.reviews.length === 0
                            ? "No human review has been recorded for this assessment yet."
                            : `Showing ${visibleHistory.reviews.length} review${
                                visibleHistory.reviews.length === 1 ? "" : "s"
                              }${
                                visibleHistory.limit
                                  ? `, newest first, bounded to ${visibleHistory.limit}`
                                  : ", newest first"
                              }.`}{" "}
                          Reviewer account identifiers{" "}
                          {visibleHistory.reviewerIdentityDisclosed
                            ? "are included because your role can manage users."
                            : "are redacted for your role."}
                        </p>
                        {visibleHistory.reviews.length > 0 ? (
                          <ol className="m-0 grid list-none gap-2 p-0">
                            {visibleHistory.reviews.map((review) => (
                              <li
                                key={review.id}
                                className="grid min-w-0 gap-1 rounded-lg border border-base-300 bg-base-100 p-3"
                              >
                                <div className="framing-badges">
                                  <span
                                    className={`signal-chip font-bold ${decisionTone(review.decision)}`}
                                  >
                                    {label(review.decision)}
                                  </span>
                                  <span className="signal-chip">
                                    Reviewer: {review.reviewerLabel}
                                  </span>
                                  <span className="signal-chip">
                                    <time dateTime={review.createdAt}>
                                      {formatManilaDate(review.createdAt)}
                                    </time>
                                  </span>
                                  {review.correctedObservations ? (
                                    <span className="signal-chip">
                                      Corrected observations stored
                                    </span>
                                  ) : null}
                                </div>
                                <p className="m-0 text-sm break-words">
                                  {review.rationale}
                                </p>
                                {review.evidenceReferences &&
                                review.evidenceReferences.length > 0 ? (
                                  <ul className="m-0 grid list-none gap-1 p-0 text-xs">
                                    {review.evidenceReferences.map(
                                      (reference, index) => {
                                        const href = safeEvidenceUrl(
                                          reference.url,
                                        );
                                        return (
                                          <li
                                            key={`${review.id}-${index}`}
                                            className="break-all"
                                          >
                                            {href ? (
                                              <a
                                                className="link"
                                                href={href}
                                                target="_blank"
                                                rel="noreferrer"
                                              >
                                                {href}
                                              </a>
                                            ) : (
                                              <span>
                                                Unreadable evidence URL:{" "}
                                                {reference.url}
                                              </span>
                                            )}
                                            {reference.note
                                              ? ` · ${reference.note}`
                                              : ""}
                                          </li>
                                        );
                                      },
                                    )}
                                  </ul>
                                ) : (
                                  <p className="m-0 text-xs opacity-70">
                                    No evidence references recorded.
                                  </p>
                                )}
                              </li>
                            ))}
                          </ol>
                        ) : null}
                      </div>
                    )}

                    <form
                      className="grid gap-3 border-t border-base-300 pt-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submit();
                      }}
                    >
                      <div className="grid gap-1">
                        <h4 className="m-0 text-sm font-bold">
                          Record a review
                        </h4>
                        <p className="m-0 text-xs opacity-70">
                          A review is an additional record. It does not approve,
                          rewrite, or delete the machine draft.
                        </p>
                      </div>
                      <fieldset className="grid gap-2">
                        <legend className="text-sm font-bold">Decision</legend>
                        <div className="flex flex-wrap gap-3">
                          {(["accept", "dispute", "correct"] as const).map(
                            (value) => (
                              <label
                                key={value}
                                className="flex items-center gap-2 text-sm"
                              >
                                <input
                                  type="radio"
                                  className="radio radio-primary radio-sm"
                                  name={`framing-review-decision-${item.id}`}
                                  checked={decision === value}
                                  onChange={() => setDecision(value)}
                                />
                                {label(value)}
                              </label>
                            ),
                          )}
                        </div>
                        <p className="m-0 text-xs opacity-70">
                          Accept requires at least one evidence URL. Dispute
                          does not. Correct is explained below.
                        </p>
                      </fieldset>

                      <div className="grid gap-1">
                        <label
                          className="text-sm font-bold"
                          htmlFor={`framing-review-rationale-${item.id}`}
                        >
                          Rationale
                        </label>
                        <textarea
                          id={`framing-review-rationale-${item.id}`}
                          className="textarea textarea-bordered w-full text-sm"
                          rows={3}
                          value={rationale}
                          onChange={(event) => setRationale(event.target.value)}
                          aria-describedby={`framing-review-rationale-count-${item.id}`}
                        />
                        <p
                          id={`framing-review-rationale-count-${item.id}`}
                          className="m-0 text-xs opacity-70"
                        >
                          {rationale.trim().length}/{rationaleMinLength}{" "}
                          characters minimum
                        </p>
                      </div>

                      <div className="grid gap-1">
                        <label
                          className="text-sm font-bold"
                          htmlFor={`framing-review-reviewer-${item.id}`}
                        >
                          Reviewer label
                        </label>
                        <input
                          id={`framing-review-reviewer-${item.id}`}
                          className="input input-bordered input-sm w-full min-w-0"
                          value={reviewerLabel}
                          onChange={(event) =>
                            setReviewerLabel(event.target.value)
                          }
                          maxLength={200}
                        />
                        <p className="m-0 text-xs opacity-70">
                          A human-readable label stored with the review. Your
                          account identifier is attached by the API and cannot
                          be set here.
                        </p>
                      </div>

                      <div className="grid gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold">
                            Evidence references
                          </span>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={addEvidenceRow}
                          >
                            Add evidence URL
                          </button>
                        </div>
                        {evidenceRows.map((row, index) => (
                          <div
                            key={row.key}
                            className="grid gap-2 rounded-lg border border-base-300 bg-base-100 p-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end"
                          >
                            <div className="grid gap-1">
                              <label
                                className="text-xs font-bold"
                                htmlFor={`framing-evidence-url-${item.id}-${row.key}`}
                              >
                                Evidence URL {index + 1}
                              </label>
                              <input
                                id={`framing-evidence-url-${item.id}-${row.key}`}
                                type="url"
                                inputMode="url"
                                placeholder="https://…"
                                className="input input-bordered input-sm w-full min-w-0"
                                value={row.url}
                                onChange={(event) =>
                                  updateEvidenceRow(
                                    row.key,
                                    "url",
                                    event.target.value,
                                  )
                                }
                              />
                            </div>
                            <div className="grid gap-1">
                              <label
                                className="text-xs font-bold"
                                htmlFor={`framing-evidence-note-${item.id}-${row.key}`}
                              >
                                Note {index + 1} (optional)
                              </label>
                              <input
                                id={`framing-evidence-note-${item.id}-${row.key}`}
                                className="input input-bordered input-sm w-full min-w-0"
                                value={row.note}
                                maxLength={500}
                                onChange={(event) =>
                                  updateEvidenceRow(
                                    row.key,
                                    "note",
                                    event.target.value,
                                  )
                                }
                              />
                            </div>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm justify-self-start sm:justify-self-auto"
                              aria-label={`Remove evidence URL ${index + 1}`}
                              disabled={evidenceRows.length === 1}
                              onClick={() => removeEvidenceRow(row.key)}
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>

                      {decision === "correct" ? (
                        <div
                          className="grid gap-1 rounded-lg border border-warning bg-warning/10 p-3 text-sm"
                          role="note"
                        >
                          <strong>Corrections require the operator CLI</strong>
                          <p className="m-0">
                            A correction stores a complete replacement
                            observations document validated against the current
                            method schema: methodVersion, promptVersion,
                            provider, modelIdentifier, articleFingerprint,
                            availableMaterial, signals, interpretation, and
                            separation. This form does not collect that
                            document, so it cannot submit a correction.
                          </p>
                          <pre className="m-0 overflow-x-auto rounded bg-base-200 p-2 text-xs">
                            {`corepack pnpm operator:review-framing -- --assessment ${item.id} --decision correct --rationale "…" --reviewer-label "…" --evidence-url https://… --corrected-file corrected.json`}
                          </pre>
                        </div>
                      ) : null}

                      {notice ? (
                        <p
                          className={`m-0 rounded-lg border p-2 text-sm ${
                            notice.tone === "success"
                              ? "border-success bg-success/10"
                              : "border-error bg-error/10"
                          }`}
                          role={notice.tone === "success" ? "status" : "alert"}
                        >
                          {notice.message}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={busy || decision === "correct"}
                        >
                          {busy ? "Recording review…" : "Record review"}
                        </button>
                        <span className="text-xs opacity-70">
                          A success message appears only after the API confirms
                          a stored review.
                        </span>
                      </div>
                    </form>
                  </section>
                ) : null}
              </article>
            </li>
          );
        })}
      </ol>
      {selected ? (
        <p className="m-0 text-xs opacity-70" role="status">
          Reviewing: {selected.articleTitle}
        </p>
      ) : null}
    </section>
  );
}
