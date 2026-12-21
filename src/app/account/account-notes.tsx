import { AccountSection } from "./account-section";

export function AccountSecurity() {
  return (
    <AccountSection
      id="account-security-heading"
      title="Account security"
      description="Practical notes about this session and your credentials."
    >
      <ul className="m-0 grid list-disc gap-1 pl-5 text-sm">
        <li>Passwords and session tokens are never displayed.</li>
        <li>Use a unique password of at least 12 characters.</li>
        <li>Changing your password signs out your other sessions.</li>
        <li>Sign out from the account menu when using a shared device.</li>
        <li>
          Administrator accounts are created by the operator. Contact the
          operator if you lose access.
        </li>
      </ul>
    </AccountSection>
  );
}
