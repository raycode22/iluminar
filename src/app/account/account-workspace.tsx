"use client";

import type { SessionIdentity } from "./account-api";
import { AccountData } from "./account-data";
import { AccountFeedback } from "./account-feedback";
import { AccountLibrary } from "./account-library";
import { AccountSecurity } from "./account-notes";
import { AccountPassword } from "./account-password";
import { AccountProfile } from "./account-profile";

export function AccountWorkspace({ initial }: { initial: SessionIdentity }) {
  return (
    <div className="grid gap-5">
      <AccountProfile initial={initial} />
      <AccountPassword />
      <AccountFeedback defaultEmail={initial.email} />
      <AccountLibrary />
      <AccountData />
      <AccountSecurity />
    </div>
  );
}
