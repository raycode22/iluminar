import { PageIntro } from "@/components/analysis-components";
import { LoginForm } from "./login-form";

export const metadata = {
  title: "Sign in · Iluminar",
};

function safeNext(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) {
    return "/admin";
  }
  return value.slice(0, 500);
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
    </div>
  );
}
