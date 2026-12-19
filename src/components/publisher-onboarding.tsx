"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";

const summaryValueSchema = z.object({
  value: z.number(),
  denominator: z.string(),
});
const overviewSchema = z.object({
  summary: z.record(z.string(), summaryValueSchema),
  rows: z.array(
    z.object({
      entryId: z.string().uuid(),
      displayName: z.string(),
      sourceType: z.string().nullable(),
      websiteUrl: z.string().nullable(),
      endpointId: z.string().uuid().nullable(),
      feedUrl: z.string().nullable(),
      feedVerificationStatus: z.string().nullable(),
      authorizationStatus: z.string().nullable(),
      approvalStatus: z.string().nullable(),
      termsUrl: z.string().nullable(),
      reviewedAt: z.string().nullable(),
      expiresAt: z.string().nullable(),
      restrictions: z.array(z.string()),
      approvedScope: z.string().nullable(),
      approvedMetadataFields: z.array(z.string()),
      language: z.string().nullable(),
      geographicCoverage: z.array(z.string()),
      hasArticles: z.boolean(),
      active: z.boolean(),
      expired: z.boolean(),
      correspondenceCount: z.number(),
    }),
  ),
});
const detailSchema = z.object({
  data: z.object({
    entry: z.object({ displayName: z.string() }),
    endpoint: z.object({ id: z.string().uuid(), url: z.string() }).nullable(),
    policyHistory: z.array(
      z.object({
        id: z.string().uuid(),
        authorizationStatus: z.string(),
        approvalStatus: z.string(),
        collectionMethod: z.string(),
        termsUrl: z.string(),
        reviewedAt: z.string(),
        reviewedByLabel: z.string(),
        restrictions: z.array(z.string()),
        approvedScope: z.string().nullable(),
        approvedMetadataFields: z.array(z.string()),
        unresolvedQuestions: z.string().nullable(),
        expiresAt: z.string().nullable(),
      }),
    ),
    correspondence: z.array(
      z.object({
        id: z.string().uuid(),
        direction: z.string(),
        kind: z.string(),
        occurredAt: z.string(),
        contactLabel: z.string().nullable(),
        subject: z.string(),
        summary: z.string(),
        evidenceUrl: z.string().nullable(),
      }),
    ),
    activationHistory: z.array(
      z.object({
        id: z.string().uuid(),
        previousState: z.string(),
        nextState: z.string(),
        reason: z.string(),
        reviewerLabel: z.string(),
        createdAt: z.string(),
      }),
    ),
  }),
});

const filterOptions = [
  ["", "All publishers"],
  ["permission_requested", "Permission required"],
  ["awaiting_response", "Awaiting response"],
  ["authorized_metadata", "Approved (metadata)"],
  ["authorized_licensed", "Approved (licensed)"],
  ["declined", "Declined"],
  ["expired", "Expired"],
  ["restricted", "Restricted"],
  ["policy_unclear", "Policy unclear"],
  ["active_collection", "Active collection"],
  ["suspended", "Suspended"],
] as const;

const correspondenceKinds = [
  "research_note",
  "request_prepared",
  "request_submitted",
  "publisher_response",
  "clarification",
  "permission_granted",
  "permission_declined",
  "permission_withdrawn",
  "internal_note",
] as const;

function format(value: string | null) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : date.toLocaleDateString("en-PH", { timeZone: "Asia/Manila" });
}

function messageFrom(body: unknown, fallback: string) {
  if (
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error &&
    typeof body.error === "object" &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }
  return fallback;
}

export function PublisherOnboarding() {
  const [overview, setOverview] = useState<z.infer<
    typeof overviewSchema
  > | null>(null);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<z.infer<typeof detailSchema> | null>(
    null,
  );
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({
    direction: "internal",
    kind: "research_note",
    occurredAt: new Date().toISOString().slice(0, 10),
    contactLabel: "",
    subject: "",
    summary: "",
    evidenceUrl: "",
  });

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (filter) params.set("filter", filter);
    if (search.trim()) params.set("search", search.trim());
    const response = await fetch(`/api/onboarding?${params}`);
    const body: unknown = await response.json();
    if (response.status === 401 || response.status === 403) {
      throw new Error("Sign in with an administrator or editor account.");
    }
    if (!response.ok) {
      throw new Error(
        messageFrom(body, "Onboarding data could not be loaded."),
      );
    }
    setOverview(overviewSchema.parse(body));
  }, [filter, search]);

  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      setLoading(true);
      setError("");
      try {
        await load();
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Onboarding data could not be loaded.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [load]);

  async function openDetail(entryId: string) {
    setSelected(entryId);
    setDetail(null);
    setMessage("");
    setError("");
    try {
      const response = await fetch(`/api/onboarding/${entryId}`);
      const body: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          messageFrom(body, "Publisher detail could not be loaded."),
        );
      }
      setDetail(detailSchema.parse(body));
    } catch (detailError) {
      setError(
        detailError instanceof Error
          ? detailError.message
          : "Publisher detail could not be loaded.",
      );
    }
  }

  async function recordCorrespondence() {
    if (!selected) return;
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/onboarding/${selected}/correspondence`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            direction: form.direction,
            kind: form.kind,
            occurredAt: new Date(form.occurredAt).toISOString(),
            contactLabel: form.contactLabel || undefined,
            subject: form.subject,
            summary: form.summary,
            evidenceUrl: form.evidenceUrl || undefined,
          }),
        },
      );
      const body: unknown = await response.json();
      if (!response.ok) {
        throw new Error(messageFrom(body, "The record was not saved."));
      }
      setMessage("Correspondence record saved. No message was sent.");
      await openDetail(selected);
      await load();
    } catch (recordError) {
      setError(
        recordError instanceof Error
          ? recordError.message
          : "The record was not saved.",
      );
    }
  }

  return (
    <div className="source-directory">
      <div className="filter-grid" aria-label="Filter publisher onboarding">
        <label>
          Search publisher
          <input
            className="input input-bordered"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label>
          Authorization state
          <select
            className="select select-bordered"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          >
            {filterOptions.map(([value, label]) => (
              <option key={value || "all"} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? (
        <p className="registry-message registry-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="registry-message" role="status">
          {message}
        </p>
      ) : null}
      {loading ? <p role="status">Loading publisher onboarding…</p> : null}

      {overview ? (
        <dl className="coverage-count-list" aria-label="Onboarding summary">
          {Object.entries(overview.summary).map(([key, value]) => (
            <div key={key}>
              <dt>
                {key
                  .replace(/([A-Z])/g, " $1")
                  .replace(/^./, (c) => c.toUpperCase())}
              </dt>
              <dd>
                {value.value}
                <span className="table-secondary"> / {value.denominator}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      <div
        className="table-scroll-region"
        role="region"
        aria-label="Publisher onboarding records"
        tabIndex={0}
      >
        <table className="table table-zebra data-table">
          <caption className="sr-only">
            Registered publishers with technical, policy, authorization, and
            collection states
          </caption>
          <thead>
            <tr>
              <th scope="col">Publisher</th>
              <th scope="col">Type / geography / language</th>
              <th scope="col">Feed</th>
              <th scope="col">Authorization</th>
              <th scope="col">Reviewed / expires</th>
              <th scope="col">Collection</th>
            </tr>
          </thead>
          <tbody>
            {overview?.rows.map((row) => (
              <tr key={row.entryId}>
                <th scope="row">
                  <button
                    type="button"
                    className="inline-link"
                    onClick={() => void openDetail(row.entryId)}
                  >
                    {row.displayName}
                  </button>
                  <span className="table-secondary">
                    {row.websiteUrl ?? "No website recorded"}
                  </span>
                </th>
                <td>
                  {row.sourceType ?? "Unclassified"}
                  <span className="table-secondary">
                    {row.geographicCoverage.join(", ") ||
                      "Geography not verified"}
                  </span>
                  <span className="table-secondary">
                    {row.language ?? "Language not verified"}
                  </span>
                </td>
                <td>
                  {row.feedVerificationStatus?.replaceAll("_", " ") ??
                    "No registered feed"}
                </td>
                <td>
                  {row.authorizationStatus?.replaceAll("_", " ") ??
                    "Not reviewed"}
                  <span className="table-secondary">
                    Approval: {row.approvalStatus ?? "none"}
                  </span>
                  {row.restrictions.length ? (
                    <span className="table-secondary">
                      {row.restrictions.join("; ")}
                    </span>
                  ) : null}
                </td>
                <td>
                  {format(row.reviewedAt)}
                  <span className="table-secondary">
                    Expires: {format(row.expiresAt)}
                  </span>
                </td>
                <td>
                  {row.active ? "Active" : "Inactive"}
                  <span className="table-secondary">
                    {row.hasArticles ? "Articles ingested" : "No articles"}
                  </span>
                </td>
              </tr>
            ))}
            {overview && overview.rows.length === 0 ? (
              <tr>
                <td colSpan={6}>No publishers match these filters.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      {selected ? (
        <section
          className="analysis-panel card bg-base-100"
          aria-label="Publisher detail"
        >
          <div className="card-body">
            <h3>{detail?.data.entry.displayName ?? "Publisher detail"}</h3>
            {detail?.data.endpoint ? (
              <p className="table-secondary break-all">
                {detail.data.endpoint.url}
              </p>
            ) : (
              <p>No registered endpoint for this publisher.</p>
            )}

            {detail ? (
              <>
                <h4>Permission history</h4>
                {detail.data.policyHistory.length === 0 ? (
                  <p>No policy research recorded.</p>
                ) : (
                  <ul className="story-list">
                    {detail.data.policyHistory.map((policy) => (
                      <li key={policy.id}>
                        <strong>
                          {policy.authorizationStatus.replaceAll("_", " ")}
                        </strong>{" "}
                        · {policy.approvalStatus} ·{" "}
                        {policy.collectionMethod.replaceAll("_", " ")}
                        <p className="table-secondary">
                          {format(policy.reviewedAt)} · {policy.reviewedByLabel}
                        </p>
                        <p className="table-secondary">
                          Terms: {policy.termsUrl}
                        </p>
                        <p className="table-secondary">
                          Scope: {policy.approvedScope ?? "Not specified"} ·
                          fields:{" "}
                          {policy.approvedMetadataFields.join(", ") || "none"}
                        </p>
                        {policy.restrictions.length ? (
                          <p className="table-secondary">
                            Restrictions: {policy.restrictions.join("; ")}
                          </p>
                        ) : null}
                        {policy.unresolvedQuestions ? (
                          <p className="table-secondary">
                            Open questions: {policy.unresolvedQuestions}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                <h4>Correspondence log (private)</h4>
                {detail.data.correspondence.length === 0 ? (
                  <p>No correspondence recorded. Nothing has been sent.</p>
                ) : (
                  <ul className="story-list">
                    {detail.data.correspondence.map((record) => (
                      <li key={record.id}>
                        <strong>{record.kind.replaceAll("_", " ")}</strong> ·{" "}
                        {record.direction} · {format(record.occurredAt)}
                        <p className="table-secondary">{record.subject}</p>
                        <p>{record.summary}</p>
                        {record.contactLabel ? (
                          <p className="table-secondary">
                            Contact: {record.contactLabel}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                <h4>Activation history</h4>
                {detail.data.activationHistory.length === 0 ? (
                  <p>No activation changes recorded.</p>
                ) : (
                  <ul className="story-list">
                    {detail.data.activationHistory.map((entry) => (
                      <li key={entry.id}>
                        {entry.previousState} → {entry.nextState} ·{" "}
                        {format(entry.createdAt)}
                        <p className="table-secondary">
                          {entry.reason} ({entry.reviewerLabel})
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                {detail.data.endpoint ? (
                  <form
                    className="filter-grid"
                    aria-label="Record correspondence"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void recordCorrespondence();
                    }}
                  >
                    <h4>Record correspondence or research</h4>
                    <label>
                      Direction
                      <select
                        className="select select-bordered"
                        value={form.direction}
                        onChange={(event) =>
                          setForm({ ...form, direction: event.target.value })
                        }
                      >
                        <option value="internal">Internal</option>
                        <option value="outbound">Outbound (record only)</option>
                        <option value="inbound">Inbound</option>
                      </select>
                    </label>
                    <label>
                      Kind
                      <select
                        className="select select-bordered"
                        value={form.kind}
                        onChange={(event) =>
                          setForm({ ...form, kind: event.target.value })
                        }
                      >
                        {correspondenceKinds.map((kind) => (
                          <option key={kind} value={kind}>
                            {kind.replaceAll("_", " ")}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Date
                      <input
                        className="input input-bordered"
                        type="date"
                        value={form.occurredAt}
                        onChange={(event) =>
                          setForm({ ...form, occurredAt: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Subject
                      <input
                        className="input input-bordered"
                        value={form.subject}
                        onChange={(event) =>
                          setForm({ ...form, subject: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Summary
                      <textarea
                        className="textarea textarea-bordered"
                        value={form.summary}
                        onChange={(event) =>
                          setForm({ ...form, summary: event.target.value })
                        }
                      />
                    </label>
                    <label>
                      Evidence URL (optional)
                      <input
                        className="input input-bordered"
                        value={form.evidenceUrl}
                        onChange={(event) =>
                          setForm({ ...form, evidenceUrl: event.target.value })
                        }
                      />
                    </label>
                    <button
                      type="submit"
                      className="btn btn-primary btn-sm"
                      disabled={
                        form.subject.trim().length === 0 ||
                        form.summary.trim().length < 10
                      }
                    >
                      Record entry
                    </button>
                  </form>
                ) : null}
              </>
            ) : (
              <p role="status">Loading publisher detail…</p>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
