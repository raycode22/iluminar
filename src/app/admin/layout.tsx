import type { ReactNode } from "react";
import { AdminNav } from "./admin-nav";
import { requireAdministratorPage } from "@/modules/auth/page-access";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requireAdministratorPage();
  return (
    <div className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="grid min-w-0 content-start gap-3">
        <div className="grid min-w-0 gap-1 rounded-2xl border border-base-300 bg-base-100 p-3">
          <p className="eyebrow m-0">Control Center</p>
          <p className="m-0 text-sm">
            Signed in as <strong>{user.displayName}</strong>
          </p>
          <p className="m-0 text-xs opacity-70">Role: {user.role}</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-base-300 bg-base-100 p-3">
          <AdminNav />
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
