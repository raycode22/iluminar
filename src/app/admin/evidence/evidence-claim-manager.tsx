"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const evidenceSchema = z.object({
  id: z.string(),
  sourceUrl: z.string(),
  evidenceType: z.string(),
  reviewStatus: z.string(),
  createdAt: z.string(),
  contentItemTitle: z.string().nullable().optional(),
  claimLinkCount: z.number(),
});

const claimSchema = z.object({
  id: z.string(),
  normalizedClaim: z.string(),
  sourceArticleTitle: z.string().nullable().optional(),
  publisherName: z.string().nullable().optional(),
  evidenceCount: z.number(),
  latestAssessmentOutcome: z.string().nullable().optional(),
  reviewStatus: z.string(),
  createdAt: z.string(),
});

const evidenceResponseSchema = z.object({ data: z.array(evidenceSchema) });
const claimsResponseSchema = z.object({ data: z.array(claimSchema) });

const articleSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  publisherName: z.string(),
});
const articlesResponseSchema = z.object({
  data: z.array(articleSchema),
  pagination: z.object({ total: z.number() }).optional(),
});

type EvidenceRow = z.infer<typeof evidenceSchema>;
type ClaimRow = z.infer<typeof claimSchema>;
type ArticleOption = z.infer<typeof articleSchema>;

type ListState<T> =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; items: T[] };

const relationOptions = [
  "supports",
  "contradicts",
  "qualifies",
  "inconclusive",
] as const;

function hostOf(value: string) {
  try {
    return new URL(value).hostname;
  } catch {
    return value;
  }
}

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

export function EvidenceClaimManager() {
  const [evidence, setEvidence] = useState<ListState<EvidenceRow>>({
    kind: "loading",
  });
  const [claims, setClaims] = useState<ListState<ClaimRow>>({
    kind: "loading",
  });
  const [unauthorized, setUnauthorized] = useState<number | null>(null);
  const [articles, setArticles] = useState<ArticleOption[]>([]);
  const [articleQuery, setArticleQuery] = useState("");
  const [articleState, setArticleState] = useState<
    "idle" | "loading" | "unavailable" | "ready"
  >("idle");
  const [articleTotal, setArticleTotal] = useState<number | null>(null);
  const [selectedArticleId, setSelectedArticleId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [evidenceForm, setEvidenceForm] = useState({
    sourceUrl: "",
    evidenceType: "",
    permittedExcerpt: "",
    method: "",
    collector: "",
  });
  const [claimForm, setClaimForm] = useState({
    normalizedClaim: "",
    methodVersion: "",
    evidenceItemId: "",
    relation: "",
    linkRationale: "",
  });

  const loadEvidence = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/evidence?limit=50", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setUnauthorized(response.status);
        return;
      }
      if (!response.ok) {
        setEvidence({
          kind: response.status === 404 ? "unavailable" : "error",
          message:
            response.status === 404
              ? "The evidence administration API is not available in this deployment yet."
              : `${await readApiError(response)} Nothing is estimated.`,
        });
        return;
      }
      const parsed = evidenceResponseSchema.safeParse(await response.json());
      setEvidence(
        parsed.success
          ? { kind: "ready", items: parsed.data.data }
          : {
              kind: "error",
              message: "The evidence API returned an unexpected shape.",
            },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEvidence({
        kind: "error",
        message: "Evidence records could not be loaded. Try again.",
      });
    }
  }, []);

  const loadClaims = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/claims?limit=50", {
        signal,
        cache: "no-store",
      });
      if (response.status === 401 || response.status === 403) {
        setUnauthorized(response.status);
        return;
      }
      if (!response.ok) {
        setClaims({
          kind: response.status === 404 ? "unavailable" : "error",
          message:
            response.status === 404
              ? "The claim administration API is not available in this deployment yet."
              : `${await readApiError(response)} Nothing is estimated.`,
        });
        return;
      }
      const parsed = claimsResponseSchema.safeParse(await response.json());
      setClaims(
        parsed.success
          ? { kind: "ready", items: parsed.data.data }
          : {
              kind: "error",
              message: "The claim API returned an unexpected shape.",
            },
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setClaims({
        kind: "error",
        message: "Claim records could not be loaded. Try again.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API responses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadEvidence(controller.signal);
    void loadClaims(controller.signal);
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

  async function submitEvidence() {
    setNotice(null);
    let url: URL;
    try {
      url = new URL(evidenceForm.sourceUrl.trim());
    } catch {
      setNotice({ tone: "error", message: "Enter a valid source URL." });
      return;
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      setNotice({
        tone: "error",
        message: "The source URL must use http or https.",
      });
      return;
    }
    if (
      !evidenceForm.evidenceType.trim() ||
      !evidenceForm.method.trim() ||
      !evidenceForm.collector.trim()
    ) {
      setNotice({
        tone: "error",
        message: "Evidence type, method, and collector are required.",
      });
      return;
    }
    setBusy("evidence");
    try {
      const response = await fetch("/api/admin/evidence", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sourceUrl: evidenceForm.sourceUrl.trim(),
          contentItemId: selectedArticleId || undefined,
          evidenceType: evidenceForm.evidenceType.trim(),
          permittedExcerpt: evidenceForm.permittedExcerpt.trim() || undefined,
          method: evidenceForm.method.trim(),
          collector: evidenceForm.collector.trim(),
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setUnauthorized(response.status);
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: "Evidence recorded with its review state.",
      });
      setEvidenceForm({
        sourceUrl: "",
        evidenceType: "",
        permittedExcerpt: "",
        method: "",
        collector: "",
      });
      await loadEvidence();
    } catch {
      setNotice({
        tone: "error",
        message: "The evidence could not be recorded.",
      });
    } finally {
      setBusy(null);
    }
  }

  async function submitClaim() {
    setNotice(null);
    if (claimForm.normalizedClaim.trim().length < 3) {
      setNotice({
        tone: "error",
        message: "Enter the claim as a complete, checkable statement.",
      });
      return;
    }
    if (!claimForm.methodVersion.trim()) {
      setNotice({ tone: "error", message: "Method version is required." });
      return;
    }
    if (claimForm.evidenceItemId && !claimForm.relation) {
      setNotice({
        tone: "error",
        message: "Choose a relation when linking an evidence item.",
      });
      return;
    }
    if (claimForm.relation && !claimForm.linkRationale.trim()) {
      setNotice({
        tone: "error",
        message: "A link rationale is required when a relation is chosen.",
      });
      return;
    }
    setBusy("claim");
    try {
      const response = await fetch("/api/admin/claims", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          normalizedClaim: claimForm.normalizedClaim.trim(),
          sourceContentItemId: selectedArticleId || undefined,
          methodVersion: claimForm.methodVersion.trim(),
          evidenceItemId: claimForm.evidenceItemId || undefined,
          relation: claimForm.relation || undefined,
          linkRationale: claimForm.linkRationale.trim() || undefined,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setUnauthorized(response.status);
        return;
      }
      if (!response.ok) {
        setNotice({ tone: "error", message: await readApiError(response) });
        return;
      }
      setNotice({
        tone: "success",
        message: "Claim recorded as an unverified statement for review.",
      });
      setClaimForm({
        normalizedClaim: "",
        methodVersion: "",
        evidenceItemId: "",
        relation: "",
        linkRationale: "",
      });
      await loadClaims();
    } catch {
      setNotice({ tone: "error", message: "The claim could not be recorded." });
    } finally {
      setBusy(null);
    }
  }

  if (unauthorized !== null) {
    return (
      <div className="grid gap-2 rounded-2xl border border-warning bg-warning/10 p-4">
        <strong>
          {unauthorized === 401 ? "Sign in required" : "Not authorized"}
        </strong>
        <p className="m-0 text-sm">
          {unauthorized === 401
            ? "Your session is missing or expired, so no evidence or claims were returned."
            : "Your account cannot manage evidence or claims."}
        </p>
        <Link className="quiet-link" href="/login?next=%2Fadmin%2Fevidence">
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
        A claim is a statement to be checked, not a verified fact. Evidence
        links and review states are shown exactly as stored. No credentials or
        secrets are collected here.
      </p>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="article-picker-heading"
      >
        <div className="grid gap-1">
          <h2 id="article-picker-heading" className="m-0 text-lg">
            Source article (bounded)
          </h2>
          <p className="m-0 text-sm opacity-70">
            Search the existing article registry. At most 20 results are
            offered; leave empty when a record has no source article.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm">
            Search articles
            <input
              className="input input-bordered input-sm w-full min-w-0"
              type="search"
              value={articleQuery}
              onChange={(event) => setArticleQuery(event.target.value)}
              placeholder="Headline or publisher"
            />
          </label>
          <button
            className="btn btn-outline btn-sm"
            type="button"
            onClick={() => void findArticles()}
            disabled={articleState === "loading"}
          >
            Find articles
          </button>
          <label className="grid w-full min-w-0 gap-1 text-sm sm:w-auto sm:flex-1">
            Selected source
            <select
              className="select select-bordered select-sm w-full min-w-0"
              value={selectedArticleId}
              onChange={(event) => setSelectedArticleId(event.target.value)}
            >
              <option value="">No source article</option>
              {articles.map((article) => (
                <option key={article.id} value={article.id}>
                  {article.publisherName}: {article.title}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="m-0 text-xs opacity-70">
          {articleState === "ready"
            ? `${articles.length} article${articles.length === 1 ? "" : "s"} shown${
                articleTotal === null ? "" : ` of ${articleTotal}`
              } in the observed sample.`
            : articleState === "unavailable"
              ? "The article registry is unavailable; no source article can be selected right now."
              : "Search to load bounded article options."}
        </p>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <section
          className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
          aria-labelledby="evidence-list-heading"
        >
          <h2 id="evidence-list-heading" className="m-0 text-lg">
            Where the information came from
          </h2>
          {evidence.kind === "loading" ? (
            <p role="status" className="m-0 text-sm">
              Loading evidence…
            </p>
          ) : evidence.kind === "ready" ? (
            evidence.items.length === 0 ? (
              <p role="status" className="m-0 text-sm">
                No evidence records are stored.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0">
                {evidence.items.map((item) => (
                  <li
                    key={item.id}
                    className="grid gap-1 rounded-xl border border-base-300 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{item.evidenceType.replaceAll("_", " ")}</strong>
                      <span className="signal-chip">
                        {plainReview(item.reviewStatus)}
                      </span>
                      <span className="signal-chip">
                        {item.claimLinkCount} claim link
                        {item.claimLinkCount === 1 ? "" : "s"}
                      </span>
                    </div>
                    <p className="m-0 text-sm">
                      {item.contentItemTitle ?? "No article linked"}
                    </p>
                    <a
                      className="quiet-link text-xs"
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Source: {hostOf(item.sourceUrl)}
                    </a>
                    <span className="text-xs opacity-70">
                      Recorded {formatManilaDate(item.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <p role="status" className="m-0 text-sm">
              {evidence.message}
            </p>
          )}

          <h3 className="m-0 text-base font-bold">Record evidence</h3>
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void submitEvidence();
            }}
          >
            <label className="grid gap-1 text-sm">
              Source URL
              <input
                className="input input-bordered input-sm w-full min-w-0"
                type="url"
                required
                value={evidenceForm.sourceUrl}
                onChange={(event) =>
                  setEvidenceForm((current) => ({
                    ...current,
                    sourceUrl: event.target.value,
                  }))
                }
                placeholder="https://example.org/document"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Evidence type
              <input
                className="input input-bordered input-sm w-full min-w-0"
                required
                maxLength={80}
                value={evidenceForm.evidenceType}
                onChange={(event) =>
                  setEvidenceForm((current) => ({
                    ...current,
                    evidenceType: event.target.value,
                  }))
                }
                placeholder="court_filing, interview, official_record…"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Permitted excerpt (optional)
              <textarea
                className="textarea textarea-bordered w-full text-sm"
                rows={2}
                value={evidenceForm.permittedExcerpt}
                onChange={(event) =>
                  setEvidenceForm((current) => ({
                    ...current,
                    permittedExcerpt: event.target.value,
                  }))
                }
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Method
                <input
                  className="input input-bordered input-sm w-full min-w-0"
                  required
                  value={evidenceForm.method}
                  onChange={(event) =>
                    setEvidenceForm((current) => ({
                      ...current,
                      method: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="grid gap-1 text-sm">
                Collector
                <input
                  className="input input-bordered input-sm w-full min-w-0"
                  required
                  value={evidenceForm.collector}
                  onChange={(event) =>
                    setEvidenceForm((current) => ({
                      ...current,
                      collector: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <button
              className="btn-reader justify-self-start"
              type="submit"
              disabled={busy !== null}
            >
              {busy === "evidence" ? "Recording…" : "Record evidence"}
            </button>
          </form>
        </section>

        <section
          className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
          aria-labelledby="claims-list-heading"
        >
          <h2 id="claims-list-heading" className="m-0 text-lg">
            AI-assisted analysis: claims
          </h2>
          {claims.kind === "loading" ? (
            <p role="status" className="m-0 text-sm">
              Loading claims…
            </p>
          ) : claims.kind === "ready" ? (
            claims.items.length === 0 ? (
              <p role="status" className="m-0 text-sm">
                No claims are stored.
              </p>
            ) : (
              <ul className="grid list-none gap-2 p-0">
                {claims.items.map((item) => (
                  <li
                    key={item.id}
                    className="grid gap-1 rounded-xl border border-base-300 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="signal-chip">
                        {plainReview(item.reviewStatus)}
                      </span>
                      <span className="signal-chip">
                        {item.evidenceCount} evidence link
                        {item.evidenceCount === 1 ? "" : "s"}
                      </span>
                      <span className="signal-chip">
                        {item.latestAssessmentOutcome
                          ? item.latestAssessmentOutcome.replaceAll("_", " ")
                          : "No assessment"}
                      </span>
                    </div>
                    <p className="m-0 text-sm font-semibold">
                      {item.normalizedClaim}
                    </p>
                    <p className="m-0 text-xs opacity-70">
                      {item.sourceArticleTitle ?? "No source article"} ·{" "}
                      {item.publisherName ?? "Publisher not recorded"} ·{" "}
                      {formatManilaDate(item.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <p role="status" className="m-0 text-sm">
              {claims.message}
            </p>
          )}

          <h3 className="m-0 text-base font-bold">Record claim</h3>
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void submitClaim();
            }}
          >
            <label className="grid gap-1 text-sm">
              Claim statement
              <textarea
                className="textarea textarea-bordered w-full text-sm"
                rows={2}
                required
                value={claimForm.normalizedClaim}
                onChange={(event) =>
                  setClaimForm((current) => ({
                    ...current,
                    normalizedClaim: event.target.value,
                  }))
                }
              />
            </label>
            <label className="grid gap-1 text-sm">
              Method version
              <input
                className="input input-bordered input-sm w-full min-w-0"
                required
                maxLength={80}
                value={claimForm.methodVersion}
                onChange={(event) =>
                  setClaimForm((current) => ({
                    ...current,
                    methodVersion: event.target.value,
                  }))
                }
              />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Link evidence (optional)
                <select
                  className="select select-bordered select-sm w-full min-w-0"
                  value={claimForm.evidenceItemId}
                  onChange={(event) =>
                    setClaimForm((current) => ({
                      ...current,
                      evidenceItemId: event.target.value,
                    }))
                  }
                >
                  <option value="">No evidence link</option>
                  {evidence.kind === "ready"
                    ? evidence.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.evidenceType.replaceAll("_", " ")} ·{" "}
                          {hostOf(item.sourceUrl)}
                        </option>
                      ))
                    : null}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Relation
                <select
                  className="select select-bordered select-sm w-full min-w-0"
                  value={claimForm.relation}
                  onChange={(event) =>
                    setClaimForm((current) => ({
                      ...current,
                      relation: event.target.value,
                    }))
                  }
                >
                  <option value="">No relation</option>
                  {relationOptions.map((relation) => (
                    <option key={relation} value={relation}>
                      {relation}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="grid gap-1 text-sm">
              Link rationale (required with a relation)
              <textarea
                className="textarea textarea-bordered w-full text-sm"
                rows={2}
                value={claimForm.linkRationale}
                onChange={(event) =>
                  setClaimForm((current) => ({
                    ...current,
                    linkRationale: event.target.value,
                  }))
                }
              />
            </label>
            <button
              className="btn-reader justify-self-start"
              type="submit"
              disabled={busy !== null}
            >
              {busy === "claim" ? "Recording…" : "Record claim"}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
