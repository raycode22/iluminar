import Link from "next/link";
import { PageIntro } from "@/components/analysis-components";
import { LoginForm } from "./login-form";

export const metadata = {
  title: "Sign in · Iluminar",
};

const NEXT_BASE = new URL("http://iluminar.invalid");

function safeNext(value: string | undefined) {
  if (!value || !value.startsWith("/")) return "/admin";
  try {
    const target = new URL(value, NEXT_BASE);
    if (target.origin !== NEXT_BASE.origin) return "/admin";
    return `${target.pathname}${target.search}${target.hash}`.slice(0, 500);
  } catch {
    return "/admin";
  }
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const nextPath = safeNext(next);
  return (
    <div className="reader-page mx-auto w-full max-w-md">
      <PageIntro
        eyebrow="Administrator"
        title="Sign in"
        description="Use an authorized Iluminar account. The Control Center requires an administrator role, and every sign-in attempt is audited and rate-limited."
      />
      <LoginForm nextPath={nextPath} />
      <p className="method-note">
        Administrator accounts are provisioned by the operator with{" "}
        <code>corepack pnpm admin:bootstrap</code>. Reader accounts can be
        requested on the <Link href="/register">registration page</Link> when
        the operator&apos;s registration policy allows it.
      </p>
    </div>
  );
}
