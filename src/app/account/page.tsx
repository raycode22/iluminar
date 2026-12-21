import { redirect } from "next/navigation";
import { PageIntro } from "@/components/analysis-components";
import { getPageSession } from "@/modules/auth/page-access";
import { AccountWorkspace } from "./account-workspace";

export const metadata = {
  title: "Account · Iluminar",
};

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getPageSession();
  if (!user) redirect("/login?next=%2Faccount");

  return (
    <div className="reader-page mx-auto w-full max-w-3xl">
      <PageIntro
        eyebrow="Reader account"
        title="Your account"
        description="Manage your profile, password, and corrections. Passwords and session tokens are never shown on this page."
      />
      <AccountWorkspace initial={user} />
    </div>
  );
}
