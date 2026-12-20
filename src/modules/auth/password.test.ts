import { describe, expect, it } from "vitest";
import {
  hashPassword,
  verifyPassword,
  verifyPasswordOrDummy,
} from "@/modules/auth/password";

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

  it("runs a full derivation for unknown accounts and always rejects", async () => {
    const calls: Array<{ salt: string; keylen: number }> = [];
    const result = await verifyPasswordOrDummy(
      "long-secure-password",
      null,
      async (_password, salt, keylen) => {
        calls.push({ salt, keylen });
        return Buffer.alloc(64);
      },
    );
    expect(result).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0].keylen).toBe(64);
    expect(calls[0].salt).toMatch(/^[0-9a-f]{32}$/);
  });

  it("verifies known credentials through the same derivation path", async () => {
    const credentials = await hashPassword("long-secure-password");
    expect(
      await verifyPasswordOrDummy("long-secure-password", credentials),
    ).toBe(true);
    expect(await verifyPasswordOrDummy("different-password", credentials)).toBe(
      false,
    );
  });
});
