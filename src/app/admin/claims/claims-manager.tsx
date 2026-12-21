"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import { readApiFailure } from "@/app/_lib/api-errors";
import { formatManilaDate } from "@/lib/presentation";
import { ClaimDetail } from "./claim-detail";

const relationOptions = [
  { value: "supports", label: "Supports" },
  { value: "contradicts", label: "Contradicts" },
  { value: "qualifies", label: "Qualifies" },
  { value: "inconclusive", label: "Inconclusive" },
] as const;

type Relation = (typeof relationOptions)[number]["value"];

const claimSchema = z.looseObject({
  id: z.string(),
  normalizedClaim: z.string(),
  sourceContentItemId: z.string().nullable().optional(),
  sourceArticleTitle: z.string().nullable().optional(),
  publisherName: z.string().nullable().optional(),
  evidenceCount: z.number().optional(),
  latestAssessmentOutcome: z.string().nullable().optional(),
  reviewStatus: z.string(),
  methodVersion: z.string().optional(),
  createdAt: z.string(),
});

const claimsResponseSchema = z.object({
  data: z.array(claimSchema),
  limit: z.number().optional(),
  listSource: z.string().optional(),
});

const evidenceSchema = z.looseObject({
  id: z.string(),
  sourceUrl: z.string(),
  evidenceType: z.string(),
  reviewStatus: z.string(),
});

const evidenceResponseSchema = z.object({
  data: z.array(evidenceSchema),
});

const articleSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  publisherName: z.string(),
  publishedAt: z.string().nullable().optional(),
});

const articlesResponseSchema = z.object({
  data: z.array(articleSchema),
  pagination: z.object({ total: z.number() }).optional(),
});

type Claim = z.infer<typeof claimSchema>;
type EvidenceOption = z.infer<typeof evidenceSchema>;
type ArticleOption = z.infer<typeof articleSchema>;

type ClaimsState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "error"; message: string }
  | { kind: "ready"; items: Claim[]; listSource: string | null };

type EvidenceState =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; items: EvidenceOption[] };

function hostOf(value: string) {
  try {
    return new URL(value).hostname;
  } catch {
    return value;
  }
}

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

export function ClaimsManager() {
  const [claims, setClaims] = useState<ClaimsState>({ kind: "loading" });
  const [evidence, setEvidence] = useState<EvidenceState>({
    kind: "loading",
  });
  const [articles, setArticles] = useState<ArticleOption[]>([]);
  const [articleTotal, setArticleTotal] = useState<number | null>(null);
  const [articleQuery, setArticleQuery] = useState("");
  const [articleState, setArticleState] = useState<
    "idle" | "loading" | "ready" | "unavailable"
  >("idle");
  const [selectedArticle, setSelectedArticle] = useState<ArticleOption | null>(
    null,
  );
  const [expandedClaimId, setExpandedClaimId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [form, setForm] = useState({
    normalizedClaim: "",
    methodVersion: "",
    evidenceItemId: "",
    relation: "" as Relation | "",
    linkRationale: "",
  });

  const loadClaims = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/claims?limit=50", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setClaims({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const failure = await readApiFailure(response);
        setClaims({
          kind: "error",
          message:
            response.status === 404
              ? "The claim administration API is not available in this deployment yet."
              : `${failure.message ?? `Request failed with status ${response.status}.`} Nothing is estimated.`,
        });
        return;
      }
      const parsed = claimsResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setClaims({
          kind: "error",
          message: "The claim API returned an unexpected shape.",
        });
        return;
      }
      setClaims({
        kind: "ready",
        items: parsed.data.data,
        listSource: parsed.data.listSource ?? null,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setClaims({
        kind: "error",
        message: "Claims could not be loaded. Try again.",
      });
    }
  }, []);

  const loadEvidence = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/evidence?limit=25", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setEvidence({
          kind: "error",
          message: "Sign in as an administrator to read evidence records.",
        });
        return;
      }
      if (!response.ok) {
        const failure = await readApiFailure(response);
        setEvidence({
          kind: "unavailable",
          message:
            response.status === 404
              ? "The evidence administration API is not available in this deployment yet. A claim can still be recorded without an evidence link."
              : `${failure.message ?? `Request failed with status ${response.status}.`} No evidence is estimated.`,
        });
        return;
      }
      const parsed = evidenceResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setEvidence({
          kind: "error",
          message: "The evidence API returned an unexpected shape.",
        });
        return;
      }
      setEvidence({ kind: "ready", items: parsed.data.data });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEvidence({
        kind: "error",
        message: "Evidence records could not be loaded.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API responses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadClaims(controller.signal);
    void loadEvidence(controller.signal);
    return () => controller.abort();
  }, [loadClaims, loadEvidence]);

  async function findArticles() {
    setArticleState("loading");
    try {
      const params = new URLSearchParams({ page: "1", pageSize: "20" });
      if (articleQuery.trim()) params.set("search", articleQuery.trim());
      const response = await fetch(`/api/articles?${params}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        setArticleState("unavailable");
        return;
      }
      const parsed = articlesResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        setArticleState("unavailable");
        return;
      }
      setArticles(parsed.data.data);
      setArticleTotal(parsed.data.pagination?.total ?? null);
      setArticleState("ready");
    } catch {
      setArticleState("unavailable");
    }
  }

  async function submitClaim(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    if (form.normalizedClaim.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "The normalized claim must be at least 10 characters.",
      });
      return;
    }
    if (!form.methodVersion.trim()) {
      setNotice({ tone: "error", message: "A method version is required." });
      return;
    }
    if (form.evidenceItemId && !form.relation) {
      setNotice({
        tone: "error",
        message: "Choose a relation when linking evidence.",
      });
      return;
    }
    if (form.evidenceItemId && form.linkRationale.trim().length < 10) {
      setNotice({
        tone: "error",
        message: "A link rationale of at least 10 characters is required.",
      });
      return;
    }
    if (!form.evidenceItemId && (form.relation || form.linkRationale.trim())) {
      setNotice({
        tone: "error",
        message:
          "A relation and rationale require a selected evidence record. Clear them or choose evidence.",
      });
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/admin/claims", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          normalizedClaim: form.normalizedClaim.trim(),
          sourceContentItemId: selectedArticle?.id ?? undefined,
          methodVersion: form.methodVersion.trim(),
          evidenceItemId: form.evidenceItemId || undefined,
          relation: form.evidenceItemId
            ? form.relation || undefined
            : undefined,
          linkRationale: form.evidenceItemId
            ? form.linkRationale.trim() || undefined
            : undefined,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setClaims({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        const failure = await readApiFailure(response);
        setNotice({
          tone: "error",
          message:
            failure.message ??
            `The claim could not be saved (status ${response.status}).`,
        });
        return;
      }
      setNotice({
        tone: "success",
        message: form.evidenceItemId
          ? "Claim recorded and the selected evidence was linked. This does not make the claim true."
          : "Claim recorded as a candidate statement. No evidence was linked.",
      });
      setForm((current) => ({
        ...current,
        normalizedClaim: "",
        evidenceItemId: "",
        relation: "",
        linkRationale: "",
      }));
      await loadClaims();
    } catch {
      setNotice({ tone: "error", message: "The claim could not be saved." });
    } finally {
      setBusy(false);
    }
  }

  if (claims.kind === "unauthorized") {
    return (
      <div className="grid gap-2 rounded-2xl border border-warning bg-warning/10 p-4">
        <strong>
          {claims.status === 401 ? "Sign in required" : "Not authorized"}
        </strong>
        <p className="m-0 text-sm">
          {claims.status === 401
            ? "Your session is missing or expired."
            : "Your account cannot manage claims."}
        </p>
        <Link className="quiet-link" href="/login?next=%2Fadmin%2Fclaims">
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
        A claim is a candidate factual statement extracted from a source. It is
        not a verified fact. Recording it or linking evidence does not make it
        true; assessment and review remain separate.
      </p>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="claims-list-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="claims-list-heading" className="m-0 text-lg">
            Stored claims
          </h2>
          <button
            className="btn btn-outline btn-xs"
            type="button"
            onClick={() => {
              setClaims({ kind: "loading" });
              void loadClaims();
            }}
          >
            Refresh
          </button>
        </div>
        {claims.kind === "loading" ? (
          <p role="status" className="m-0 text-sm">
            Loading claims…
          </p>
        ) : claims.kind === "ready" ? (
          <>
            <p className="m-0 text-sm opacity-70">
              {claims.items.length} claim{claims.items.length === 1 ? "" : "s"}{" "}
              shown (bounded to 50).
              {claims.listSource === "local_claims_projection"
                ? " This API returns claim fields only: source article, publisher, evidence count, and latest assessment are not included."
                : null}
            </p>
            {claims.items.length === 0 ? (
              <p role="status" className="m-0 text-sm">
                No claims are stored yet.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0 xl:grid-cols-2">
                {claims.items.map((claim) => (
                  <li
                    key={claim.id}
                    className="grid min-w-0 gap-1 rounded-xl border border-base-300 p-3"
                  >
                    <p className="m-0 text-sm break-words">
                      {claim.normalizedClaim}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`badge badge-outline badge-sm ${reviewBadgeClass(claim.reviewStatus)}`}
                      >
                        {plainLabel(claim.reviewStatus)}
                      </span>
                      <span className="signal-chip">
                        {claim.evidenceCount === undefined
                          ? "Evidence count not provided"
                          : `${claim.evidenceCount} evidence link${
                              claim.evidenceCount === 1 ? "" : "s"
                            }`}
                      </span>
                      <span className="signal-chip">
                        {claim.latestAssessmentOutcome
                          ? `Latest assessment: ${plainLabel(claim.latestAssessmentOutcome)}`
                          : "No assessment outcome provided"}
                      </span>
                    </div>
                    <p className="m-0 text-xs opacity-70">
                      {claim.sourceArticleTitle ??
                        (claim.sourceContentItemId
                          ? `Source item ${claim.sourceContentItemId}`
                          : "No source article linked")}{" "}
                      · {claim.publisherName ?? "Publisher not provided"} ·{" "}
                      {claim.methodVersion
                        ? `method ${claim.methodVersion} · `
                        : ""}
                      {formatManilaDate(claim.createdAt)}
                    </p>
                    <button
                      className="btn btn-outline btn-xs justify-self-start"
                      type="button"
                      aria-expanded={expandedClaimId === claim.id}
                      aria-controls={`claim-detail-${claim.id}`}
                      onClick={() =>
                        setExpandedClaimId((current) =>
                          current === claim.id ? null : claim.id,
                        )
                      }
                    >
                      {expandedClaimId === claim.id
                        ? "Hide details"
                        : "View details"}
                    </button>
                    {expandedClaimId === claim.id ? (
                      <div
                        id={`claim-detail-${claim.id}`}
                        className="rounded-xl border border-base-300 bg-base-200/40 p-3"
                      >
                        <ClaimDetail
                          claimId={claim.id}
                          evidence={
                            evidence.kind === "ready" ? evidence.items : []
                          }
                          evidenceState={
                            evidence.kind === "loading"
                              ? "loading"
                              : evidence.kind === "ready"
                                ? "ready"
                                : "unavailable"
                          }
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>Claims could not be loaded</strong>
            <p className="m-0 text-sm">{claims.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setClaims({ kind: "loading" });
                void loadClaims();
              }}
            >
              Retry
            </button>
          </div>
        )}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="claim-record-heading"
      >
        <h2 id="claim-record-heading" className="m-0 text-lg">
          Record a claim
        </h2>
        <form className="grid gap-3" onSubmit={submitClaim}>
          <label className="grid gap-1 text-sm">
            Normalized claim (required, at least 10 characters)
            <textarea
              className="textarea textarea-bordered w-full min-w-0"
              rows={3}
              value={form.normalizedClaim}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  normalizedClaim: event.target.value,
                }))
              }
              placeholder="One plain factual statement, attributed to its source."
            />
          </label>

          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <span className="text-sm font-semibold">Source article</span>
            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
              <label className="grid gap-1 text-sm">
                Search stored articles
                <input
                  className="input input-bordered input-sm w-full min-w-0"
                  value={articleQuery}
                  onChange={(event) => setArticleQuery(event.target.value)}
                  placeholder="Title or publisher"
                />
              </label>
              <button
                className="btn btn-outline btn-sm self-end"
                type="button"
                onClick={findArticles}
                disabled={articleState === "loading"}
              >
                {articleState === "loading" ? "Searching…" : "Search"}
              </button>
            </div>
            {selectedArticle ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-base-200 p-2 text-sm">
                <span className="min-w-0 break-words">
                  {selectedArticle.title} · {selectedArticle.publisherName}
                </span>
                <button
                  className="btn btn-ghost btn-xs"
                  type="button"
                  onClick={() => setSelectedArticle(null)}
                >
                  Clear
                </button>
              </div>
            ) : (
              <p className="m-0 text-xs opacity-70">
                No article selected. The claim can be recorded without one.
              </p>
            )}
            {articleState === "ready" ? (
              articles.length === 0 ? (
                <p className="m-0 text-xs opacity-70">
                  No stored article matched that search.
                </p>
              ) : (
                <>
                  <ul className="grid max-h-56 list-none gap-1 overflow-y-auto p-0">
                    {articles.map((article) => (
                      <li key={article.id}>
                        <button
                          className={`btn btn-ghost btn-xs h-auto w-full justify-start py-2 text-left whitespace-normal ${
                            selectedArticle?.id === article.id
                              ? "bg-base-200"
                              : ""
                          }`}
                          type="button"
                          onClick={() => setSelectedArticle(article)}
                          aria-pressed={selectedArticle?.id === article.id}
                        >
                          <span className="grid min-w-0 gap-0.5">
                            <span className="break-words">{article.title}</span>
                            <span className="text-xs font-normal opacity-70">
                              {article.publisherName}
                              {article.publishedAt
                                ? ` · ${formatManilaDate(article.publishedAt, "date")}`
                                : ""}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {articleTotal === null ? null : (
                    <p className="m-0 text-xs opacity-70">
                      Showing {articles.length} of {articleTotal} stored
                      articles.
                    </p>
                  )}
                </>
              )
            ) : null}
            {articleState === "unavailable" ? (
              <p className="m-0 text-xs opacity-70">
                The article API is unavailable. You can still record a claim
                without a source article.
              </p>
            ) : null}
          </div>

          <label className="grid gap-1 text-sm">
            Method version
            <input
              className="input input-bordered input-sm w-full min-w-0"
              value={form.methodVersion}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  methodVersion: event.target.value,
                }))
              }
              placeholder="e.g. claim-extraction-2026.1"
            />
          </label>

          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <span className="text-sm font-semibold">
              Evidence link (optional)
            </span>
            {evidence.kind === "loading" ? (
              <p role="status" className="m-0 text-sm">
                Loading evidence…
              </p>
            ) : evidence.kind === "ready" ? (
              <>
                <label className="grid gap-1 text-sm">
                  Evidence record
                  <select
                    className="select select-bordered select-sm w-full min-w-0"
                    value={form.evidenceItemId}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        evidenceItemId: event.target.value,
                        ...(event.target.value
                          ? {}
                          : { relation: "", linkRationale: "" }),
                      }))
                    }
                  >
                    <option value="">No evidence link</option>
                    {evidence.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {hostOf(item.sourceUrl)} · {item.evidenceType} ·{" "}
                        {plainLabel(item.reviewStatus)}
                      </option>
                    ))}
                  </select>
                </label>
                {evidence.items.length === 0 ? (
                  <p className="m-0 text-xs opacity-70">
                    No evidence records are stored yet.
                  </p>
                ) : null}
              </>
            ) : (
              <p className="m-0 text-sm">{evidence.message}</p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Relation
                <select
                  className="select select-bordered select-sm w-full min-w-0"
                  value={form.relation}
                  disabled={!form.evidenceItemId}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      relation: event.target.value as Relation | "",
                    }))
                  }
                >
                  <option value="">No relation</option>
                  {relationOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="m-0 self-end text-xs opacity-70">
                Relation and rationale are required only when an evidence record
                is selected.
              </p>
            </div>
            <label className="grid gap-1 text-sm">
              Link rationale
              <textarea
                className="textarea textarea-bordered w-full min-w-0"
                rows={2}
                value={form.linkRationale}
                disabled={!form.evidenceItemId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    linkRationale: event.target.value,
                  }))
                }
              />
            </label>
          </div>

          <button
            className="btn btn-primary btn-sm justify-self-start"
            type="submit"
            disabled={busy}
          >
            {busy ? "Saving…" : "Record claim"}
          </button>
        </form>
      </section>
    </div>
  );
}
