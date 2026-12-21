import Link from "next/link";
import { PageIntro } from "@/components/analysis-components";
import { RegisterForm } from "./register-form";

export const metadata = {
  title: "Create an account · Iluminar",
};

export default function RegisterPage() {
  return (
    <div className="reader-page mx-auto w-full max-w-xl">
      <PageIntro
        eyebrow="Reader account"
        title="Create an account"
        description="Request a reader account for corrections, feedback, and account settings. Whether requests are accepted depends on the operator's registration policy, and Iluminar never confirms whether an email address is already registered."
      />
      <RegisterForm />
      <div className="grid gap-2">
        <p className="m-0 text-sm">
          Already have an account?{" "}
          <Link className="link" href="/login">
            Sign in
          </Link>
        </p>
        <p className="m-0 text-sm opacity-70">
          Administrator accounts are created by the operator.
        </p>
      </div>
    </div>
  );
}
