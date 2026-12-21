import type { ReactNode } from "react";
import Link from "next/link";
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
    <div className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-base-300 bg-base-100 px-4 py-3">
        <div className="grid min-w-0 gap-0.5">
          <p className="eyebrow m-0">Control Center</p>
          <p className="m-0 text-sm">
            Signed in as <strong>{user.displayName}</strong>
            <span className="opacity-70"> · {user.role}</span>
          </p>
        </div>
        <Link className="text-sm hover:underline" href="/">
          Back to Iluminar
        </Link>
      </header>
      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="grid min-w-0 content-start gap-3">
          <div className="min-w-0 rounded-2xl border border-base-300 bg-base-100 p-3">
            <AdminNav />
          </div>
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
