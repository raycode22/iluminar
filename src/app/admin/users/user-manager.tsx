"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import { formatManilaDate } from "@/lib/presentation";

const fallbackRoles = [
  "administrator",
  "editor",
  "reviewer",
  "analyst",
  "read_only",
] as const;

const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role: z.string(),
  status: z.string(),
  createdAt: z.string().nullable().optional(),
  activeSessions: z.number().nullable().optional(),
});

const listResponseSchema = z.object({
  data: z.array(userSchema),
  pagination: z.object({
    page: z.number(),
    pageSize: z.number(),
    total: z.number(),
    totalPages: z.number(),
  }),
  roles: z.array(z.string()),
});

const registrationPolicySchema = z.object({
  data: z.object({ policy: z.string() }),
});

const revokeSessionsSchema = z.object({
  data: z.object({ revoked: z.number() }),
});

type AdminUser = z.infer<typeof userSchema>;
type Pagination = z.infer<typeof listResponseSchema>["pagination"];

type ListState =
  | { kind: "loading" }
  | { kind: "unauthorized"; status: number }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      users: AdminUser[];
      pagination: Pagination;
      roles: string[];
    };

type PolicyState =
  | { kind: "loading" }
  | { kind: "unavailable"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; policy: string };

type Notice = { tone: "success" | "error" | "warning"; message: string };

type Filters = { search: string; role: string; status: string; page: number };

type Confirmation = {
  userId: string;
  displayName: string;
  rationale: string;
};

async function readApiError(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object" && "error" in body) {
    const error = body.error;
    if (error && typeof error === "object") {
      const message =
        "message" in error && typeof error.message === "string"
          ? error.message
          : `Request failed with status ${response.status}.`;
      const code =
        "code" in error && typeof error.code === "string"
          ? error.code
          : undefined;
      return { message, code };
    }
  }
  return {
    message: `Request failed with status ${response.status}.`,
    code: undefined,
  };
}

function isLastAdministratorError(message: string, code?: string) {
  const text = `${code ?? ""} ${message}`.toLowerCase();
  return text.includes("last") && text.includes("admin");
}

function statusOptions(users: AdminUser[]) {
  return [
    "active",
    ...new Set(
      users.map((user) => user.status).filter((value) => value !== "active"),
    ),
  ];
}

export function AdminUserManager() {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [policy, setPolicy] = useState<PolicyState>({ kind: "loading" });
  const [policyDraft, setPolicyDraft] = useState("closed");
  const [filters, setFilters] = useState<Filters>({
    search: "",
    role: "",
    status: "",
    page: 1,
  });
  const [draftFilters, setDraftFilters] = useState({
    search: "",
    role: "",
    status: "",
  });
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState("");
  const [statusDraft, setStatusDraft] = useState("active");
  const [rationale, setRationale] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [createForm, setCreateForm] = useState({
    email: "",
    displayName: "",
    password: "",
    role: "read_only",
  });

  const loadUsers = useCallback(
    async (activeFilters: Filters, signal?: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(activeFilters.page),
        pageSize: "20",
      });
      if (activeFilters.search) params.set("search", activeFilters.search);
      if (activeFilters.role) params.set("role", activeFilters.role);
      if (activeFilters.status) params.set("status", activeFilters.status);
      try {
        const response = await fetch(`/api/admin/users?${params}`, {
          signal,
          cache: "no-store",
        });
        if (response.status === 401 || response.status === 403) {
          setList({ kind: "unauthorized", status: response.status });
          return;
        }
        if (response.status === 404 || response.status === 405) {
          setList({
            kind: "unavailable",
            message:
              "The user administration API is not available in this deployment yet. No accounts, roles, or sessions are displayed or changed.",
          });
          return;
        }
        if (!response.ok) {
          const error = await readApiError(response);
          setList({
            kind: "error",
            message: `${error.message} Nothing is estimated.`,
          });
          return;
        }
        const parsed = listResponseSchema.safeParse(await response.json());
        if (!parsed.success) {
          setList({
            kind: "error",
            message:
              "The user administration API returned an unexpected shape. Nothing is displayed as if it succeeded.",
          });
          return;
        }
        setList({
          kind: "ready",
          users: parsed.data.data,
          pagination: parsed.data.pagination,
          roles:
            parsed.data.roles.length > 0
              ? parsed.data.roles
              : [...fallbackRoles],
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setList({
          kind: "error",
          message: "The user accounts could not be loaded. Try again.",
        });
      }
    },
    [],
  );

  const loadPolicy = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/registration-policy", {
        signal,
        cache: "no-store",
      });
      if (!response.ok) {
        setPolicy({
          kind: response.status === 404 ? "unavailable" : "error",
          message:
            response.status === 404
              ? "The registration policy API is not available in this deployment yet."
              : `The registration policy could not be read (status ${response.status}).`,
        });
        return;
      }
      const parsed = registrationPolicySchema.safeParse(await response.json());
      if (!parsed.success) {
        setPolicy({
          kind: "error",
          message: "The registration policy response had an unexpected shape.",
        });
        return;
      }
      setPolicy({ kind: "ready", policy: parsed.data.data.policy });
      setPolicyDraft(parsed.data.data.policy);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setPolicy({
        kind: "error",
        message: "The registration policy could not be loaded.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    // The state updates happen after the awaited API response, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadUsers(filters, controller.signal);
    return () => controller.abort();
  }, [filters, loadUsers]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadPolicy(controller.signal);
    return () => controller.abort();
  }, [loadPolicy]);

  const selectedUser =
    list.kind === "ready"
      ? (list.users.find((user) => user.id === selectedUserId) ?? null)
      : null;
  const roles =
    list.kind === "ready" && list.roles.length > 0
      ? list.roles
      : [...fallbackRoles];
  const observedStatuses =
    list.kind === "ready" ? statusOptions(list.users) : ["active"];

  function selectUser(user: AdminUser) {
    setSelectedUserId(user.id);
    setRoleDraft(user.role);
    setStatusDraft(user.status);
    setRationale("");
  }

  function reportMutationError(error: { message: string; code?: string }) {
    if (isLastAdministratorError(error.message, error.code)) {
      setNotice({
        tone: "warning",
        message: `Last-administrator protection: ${error.message}`,
      });
      return;
    }
    setNotice({ tone: "error", message: error.message });
  }

  async function saveRole() {
    if (!selectedUser) return;
    if (!rationale.trim()) {
      setNotice({
        tone: "error",
        message: "A rationale is required before changing a role.",
      });
      return;
    }
    setBusy("role");
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/users/${selectedUser.id}/role`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: roleDraft, rationale: rationale.trim() }),
      });
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        reportMutationError(await readApiError(response));
        return;
      }
      setNotice({ tone: "success", message: "Role updated." });
      setRationale("");
      await loadUsers(filters);
    } catch {
      setNotice({ tone: "error", message: "The role change failed." });
    } finally {
      setBusy(null);
    }
  }

  async function saveStatus() {
    if (!selectedUser) return;
    if (!rationale.trim()) {
      setNotice({
        tone: "error",
        message: "A rationale is required before changing a status.",
      });
      return;
    }
    setBusy("status");
    setNotice(null);
    try {
      const response = await fetch(
        `/api/admin/users/${selectedUser.id}/status`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            status: statusDraft,
            rationale: rationale.trim(),
          }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        reportMutationError(await readApiError(response));
        return;
      }
      setNotice({ tone: "success", message: "Status updated." });
      setRationale("");
      await loadUsers(filters);
    } catch {
      setNotice({ tone: "error", message: "The status change failed." });
    } finally {
      setBusy(null);
    }
  }

  async function revokeSessions() {
    if (!confirmation) return;
    setBusy("revoke");
    setNotice(null);
    try {
      const response = await fetch(
        `/api/admin/users/${confirmation.userId}/revoke-sessions`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rationale: confirmation.rationale }),
        },
      );
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        reportMutationError(await readApiError(response));
        return;
      }
      const parsed = revokeSessionsSchema.safeParse(await response.json());
      setNotice({
        tone: "success",
        message: parsed.success
          ? `${parsed.data.data.revoked} session(s) revoked for ${confirmation.displayName}.`
          : `Sessions revoked for ${confirmation.displayName}.`,
      });
      setConfirmation(null);
      await loadUsers(filters);
    } catch {
      setNotice({ tone: "error", message: "Session revocation failed." });
    } finally {
      setBusy(null);
    }
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("create");
    setNotice(null);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: createForm.email,
          displayName: createForm.displayName,
          password: createForm.password,
          role: createForm.role,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        reportMutationError(await readApiError(response));
        return;
      }
      setNotice({
        tone: "success",
        message: `User ${createForm.email} created with role ${createForm.role}. The password was not stored in this page.`,
      });
      setCreateForm({
        email: "",
        displayName: "",
        password: "",
        role: "read_only",
      });
      await loadUsers(filters);
    } catch {
      setNotice({ tone: "error", message: "The user could not be created." });
    } finally {
      setBusy(null);
    }
  }

  async function savePolicy() {
    setBusy("policy");
    setNotice(null);
    try {
      const response = await fetch("/api/admin/registration-policy", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ policy: policyDraft }),
      });
      if (response.status === 401 || response.status === 403) {
        setList({ kind: "unauthorized", status: response.status });
        return;
      }
      if (!response.ok) {
        reportMutationError(await readApiError(response));
        return;
      }
      setNotice({
        tone: "success",
        message: `Registration policy set to ${policyDraft}.`,
      });
      await loadPolicy();
    } catch {
      setNotice({
        tone: "error",
        message: "The registration policy could not be saved.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4">
      {notice ? (
        <p
          className={`m-0 rounded-xl border p-3 text-sm ${
            notice.tone === "success"
              ? "border-success bg-success/10"
              : notice.tone === "warning"
                ? "border-warning bg-warning/10"
                : "border-error bg-error/10"
          }`}
          role={notice.tone === "success" ? "status" : "alert"}
        >
          {notice.message}
        </p>
      ) : null}

      {confirmation ? (
        <div
          className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-4"
          role="alertdialog"
          aria-label="Confirm session revocation"
        >
          <strong>Revoke all sessions for {confirmation.displayName}?</strong>
          <p className="m-0 text-sm">
            Every active session for this account will be invalidated. The
            rationale “{confirmation.rationale}” will be recorded.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-reader"
              type="button"
              onClick={() => void revokeSessions()}
              disabled={busy !== null}
            >
              {busy === "revoke" ? "Revoking…" : "Confirm revocation"}
            </button>
            <button
              className="btn-reader-ghost"
              type="button"
              onClick={() => setConfirmation(null)}
              disabled={busy !== null}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="registration-policy-heading"
      >
        <div className="grid gap-1">
          <h2 id="registration-policy-heading" className="m-0 text-lg">
            Registration policy
          </h2>
          <p className="m-0 text-sm opacity-70">
            Controls whether new accounts can be created outside the
            administrator provisioning form.
          </p>
        </div>
        {policy.kind === "loading" ? (
          <div
            className="h-10 animate-pulse rounded-lg bg-base-200 motion-reduce:animate-none"
            role="status"
            aria-label="Loading registration policy"
          />
        ) : policy.kind === "ready" ? (
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-sm">
              Policy
              <select
                className="select select-bordered select-sm"
                value={policyDraft}
                onChange={(event) => setPolicyDraft(event.target.value)}
              >
                <option value="open">Open</option>
                <option value="invite_only">Invite only</option>
                <option value="closed">Closed</option>
              </select>
            </label>
            <button
              className="btn btn-outline btn-sm"
              type="button"
              disabled={busy !== null || policyDraft === policy.policy}
              onClick={() => void savePolicy()}
            >
              Save policy
            </button>
            <span className="text-xs opacity-70">
              Currently stored: {policy.policy}
            </span>
          </div>
        ) : (
          <p role="status" className="m-0 text-sm">
            {policy.message}
          </p>
        )}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="user-list-heading"
      >
        <div className="grid gap-1">
          <h2 id="user-list-heading" className="m-0 text-lg">
            User accounts
          </h2>
          <p className="m-0 text-sm opacity-70">
            Email addresses and roles are administrative data. Passwords and
            session tokens are never returned.
          </p>
        </div>

        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters({ ...draftFilters, page: 1 });
          }}
          aria-label="Filter user accounts"
        >
          <label className="grid gap-1 text-sm">
            Search
            <input
              className="input input-bordered input-sm"
              type="search"
              value={draftFilters.search}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  search: event.target.value,
                }))
              }
              placeholder="Email or display name"
            />
          </label>
          <label className="grid gap-1 text-sm">
            Role
            <select
              className="select select-bordered select-sm"
              value={draftFilters.role}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  role: event.target.value,
                }))
              }
            >
              <option value="">All roles</option>
              {roles.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Status
            <select
              className="select select-bordered select-sm"
              value={draftFilters.status}
              onChange={(event) =>
                setDraftFilters((current) => ({
                  ...current,
                  status: event.target.value,
                }))
              }
            >
              <option value="">All statuses</option>
              {observedStatuses.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-outline btn-sm" type="submit">
            Apply
          </button>
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() => {
              setDraftFilters({ search: "", role: "", status: "" });
              setFilters({ search: "", role: "", status: "", page: 1 });
            }}
          >
            Reset
          </button>
        </form>

        {list.kind === "loading" ? (
          <div className="grid gap-2" role="status" aria-live="polite">
            <span className="sr-only">Loading user accounts…</span>
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="h-10 animate-pulse rounded-lg bg-base-200 motion-reduce:animate-none"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : list.kind === "unauthorized" ? (
          <div className="grid gap-2 rounded-xl border border-warning bg-warning/10 p-3">
            <strong>
              {list.status === 401 ? "Sign in required" : "Not authorized"}
            </strong>
            <p className="m-0 text-sm">
              {list.status === 401
                ? "Your session is missing or expired, so no accounts were returned."
                : "Your account is signed in but cannot manage users."}
            </p>
            <Link className="quiet-link" href="/login?next=%2Fadmin%2Fusers">
              Go to sign in
            </Link>
          </div>
        ) : list.kind === "unavailable" || list.kind === "error" ? (
          <div className="grid gap-2 rounded-xl border border-base-300 p-3">
            <strong>
              {list.kind === "unavailable"
                ? "User administration is unavailable"
                : "User accounts could not be loaded"}
            </strong>
            <p className="m-0 text-sm">{list.message}</p>
            <button
              className="btn btn-outline btn-sm justify-self-start"
              type="button"
              onClick={() => {
                setList({ kind: "loading" });
                void loadUsers(filters);
              }}
            >
              Retry
            </button>
          </div>
        ) : list.users.length === 0 ? (
          <p role="status" className="m-0 text-sm">
            No user accounts match these filters. The table stays empty rather
            than showing invented entries.
          </p>
        ) : (
          <>
            <div
              className="table-scroll-region"
              role="region"
              aria-label="User accounts"
              tabIndex={0}
            >
              <table className="table table-zebra data-table">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Status</th>
                    <th scope="col">Sessions</th>
                    <th scope="col">Created</th>
                    <th scope="col">Manage</th>
                  </tr>
                </thead>
                <tbody>
                  {list.users.map((user) => (
                    <tr key={user.id}>
                      <th scope="row">
                        {user.displayName}
                        <span className="table-secondary">{user.email}</span>
                      </th>
                      <td>
                        <span className="signal-chip">{user.role}</span>
                      </td>
                      <td>
                        <span
                          className={`signal-chip ${
                            user.status === "active"
                              ? ""
                              : "signal-chip-warning"
                          }`}
                        >
                          {user.status}
                        </span>
                      </td>
                      <td>{user.activeSessions ?? "Unavailable"}</td>
                      <td>
                        {user.createdAt
                          ? formatManilaDate(user.createdAt, "date")
                          : "Not reported"}
                      </td>
                      <td>
                        <button
                          className="btn btn-outline btn-xs"
                          type="button"
                          onClick={() => selectUser(user)}
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 text-xs opacity-70">
                Page {list.pagination.page} of{" "}
                {Math.max(list.pagination.totalPages, 1)} ·{" "}
                {list.pagination.total} account
                {list.pagination.total === 1 ? "" : "s"} in the stored sample
              </p>
              <div className="flex gap-2">
                <button
                  className="btn btn-outline btn-sm"
                  type="button"
                  disabled={list.pagination.page <= 1}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page - 1,
                    }))
                  }
                >
                  Previous
                </button>
                <button
                  className="btn btn-outline btn-sm"
                  type="button"
                  disabled={list.pagination.page >= list.pagination.totalPages}
                  onClick={() =>
                    setFilters((current) => ({
                      ...current,
                      page: current.page + 1,
                    }))
                  }
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}

        {selectedUser ? (
          <div className="grid gap-3 rounded-xl border border-base-300 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>Manage {selectedUser.displayName}</strong>
              <button
                className="btn btn-ghost btn-xs"
                type="button"
                onClick={() => setSelectedUserId(null)}
              >
                Close
              </button>
            </div>
            {selectedUser.role === "administrator" ? (
              <p className="m-0 text-xs">
                This is an administrator account. Demoting or disabling the last
                active administrator is rejected by the server.
              </p>
            ) : null}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                Role
                <select
                  className="select select-bordered select-sm"
                  value={roleDraft}
                  onChange={(event) => setRoleDraft(event.target.value)}
                >
                  {roles.map((role) => (
                    <option key={role} value={role}>
                      {role}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Status
                <select
                  className="select select-bordered select-sm"
                  value={statusDraft}
                  onChange={(event) => setStatusDraft(event.target.value)}
                >
                  {[...new Set([...observedStatuses, statusDraft])].map(
                    (status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <label className="grid gap-1 text-sm">
              Rationale (required for every change)
              <textarea
                className="textarea textarea-bordered"
                rows={2}
                maxLength={1000}
                value={rationale}
                onChange={(event) => setRationale(event.target.value)}
                placeholder="Why is this change being made?"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-outline btn-sm"
                type="button"
                disabled={
                  busy !== null ||
                  (roleDraft === selectedUser.role && !rationale.trim())
                }
                onClick={() => void saveRole()}
              >
                Save role
              </button>
              <button
                className="btn btn-outline btn-sm"
                type="button"
                disabled={
                  busy !== null ||
                  (statusDraft === selectedUser.status && !rationale.trim())
                }
                onClick={() => void saveStatus()}
              >
                Save status
              </button>
              <button
                className="btn btn-error btn-sm"
                type="button"
                disabled={busy !== null || !rationale.trim()}
                onClick={() => {
                  if (!rationale.trim()) {
                    setNotice({
                      tone: "error",
                      message:
                        "A rationale is required before revoking sessions.",
                    });
                    return;
                  }
                  setConfirmation({
                    userId: selectedUser.id,
                    displayName: selectedUser.displayName,
                    rationale: rationale.trim(),
                  });
                }}
              >
                Revoke sessions
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section
        className="grid gap-3 rounded-2xl border border-base-300 bg-base-100 p-4"
        aria-labelledby="create-user-heading"
      >
        <div className="grid gap-1">
          <h2 id="create-user-heading" className="m-0 text-lg">
            Create user
          </h2>
          <p className="m-0 text-sm opacity-70">
            The password is sent once to the provisioning API and is never
            echoed back or stored in this page.
          </p>
        </div>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={createUser}>
          <label className="grid gap-1 text-sm">
            Email
            <input
              className="input input-bordered"
              type="email"
              autoComplete="off"
              required
              maxLength={320}
              value={createForm.email}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  email: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1 text-sm">
            Display name
            <input
              className="input input-bordered"
              required
              maxLength={200}
              value={createForm.displayName}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  displayName: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1 text-sm">
            Password (write-only)
            <input
              className="input input-bordered"
              type="password"
              autoComplete="new-password"
              required
              maxLength={1024}
              value={createForm.password}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  password: event.target.value,
                }))
              }
            />
          </label>
          <label className="grid gap-1 text-sm">
            Role
            <select
              className="select select-bordered"
              value={createForm.role}
              onChange={(event) =>
                setCreateForm((current) => ({
                  ...current,
                  role: event.target.value,
                }))
              }
            >
              {roles.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn-reader justify-self-start"
            type="submit"
            disabled={busy !== null}
          >
            {busy === "create" ? "Creating…" : "Create user"}
          </button>
        </form>
      </section>

      <p className="m-0 text-xs opacity-70">
        Passwords, session tokens, and credential secrets are never returned by
        the API. Role and status changes require a rationale and are audited.
        See{" "}
        <Link className="quiet-link" href="/admin">
          Control Center overview
        </Link>{" "}
        for current system state.
      </p>
    </div>
  );
}
