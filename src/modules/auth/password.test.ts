import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/modules/auth/password";

describe("password handling", () => {
  it("hashes and verifies a password", async () => {
    const credentials = await hashPassword("long-secure-password");
    expect(
      await verifyPassword(
        "long-secure-password",
        credentials.salt,
        credentials.hash,
      ),
    ).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const credentials = await hashPassword("long-secure-password");
    expect(
      await verifyPassword(
        "different-password",
        credentials.salt,
        credentials.hash,
      ),
    ).toBe(false);
  });

  it("requires a minimum password length", async () => {
    await expect(hashPassword("short")).rejects.toThrow(
      "at least 12 characters",
    );
  });
});
