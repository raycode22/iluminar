export type SessionIdentity = {
  id: string;
  email: string;
  displayName: string;
  role: string;
};

export type AccountProfile = SessionIdentity & {
  createdAt: string | null;
};

function readString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" && value !== "" ? value : null;
}

/** Validates the documented `{ data: profile }` envelope before rendering it. */
export function parseProfile(payload: unknown): AccountProfile | null {
  if (typeof payload !== "object" || payload === null) return null;
  const data = (payload as { data?: unknown }).data;
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  const id = readString(record, "id");
  const email = readString(record, "email");
  const displayName = readString(record, "displayName");
  const role = readString(record, "role");
  if (!id || !email || !displayName || !role) return null;
  return {
    id,
    email,
    displayName,
    role: role.slice(0, 40),
    createdAt: readString(record, "createdAt"),
  };
}

export function roleLabel(role: string) {
  return role.replaceAll("_", " ");
}

export function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    date,
  );
}
