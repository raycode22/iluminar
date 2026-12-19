export type IluminarRole =
  "administrator" | "editor" | "reviewer" | "analyst" | "read_only";

const permissions: Record<IluminarRole, readonly string[]> = {
  administrator: [
    "users.manage",
    "sources.manage",
    "editorial.mutate",
    "editorial.propose",
    "ingestion.run",
    "content.read",
  ],
  editor: [
    "sources.manage",
    "editorial.mutate",
    "editorial.propose",
    "ingestion.run",
    "content.read",
  ],
  reviewer: ["editorial.mutate", "editorial.propose", "content.read"],
  analyst: ["content.read", "editorial.propose"],
  read_only: ["content.read"],
};

export function roleHasPermission(
  role: IluminarRole,
  permission: string,
): boolean {
  return permissions[role].includes(permission);
}
