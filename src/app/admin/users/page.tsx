import { PageIntro } from "@/components/analysis-components";
import { AdminUserManager } from "./user-manager";

export const dynamic = "force-dynamic";

export default function AdminUsersPage() {
  return (
    <div className="grid gap-4">
      <PageIntro
        eyebrow="Control Center · Administrator"
        title="Users & roles"
        description="Accounts, roles, status, sessions, and registration policy. Passwords and session tokens are never displayed."
      />
      <AdminUserManager />
    </div>
  );
}
