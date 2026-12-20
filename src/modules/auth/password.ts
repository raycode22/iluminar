import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);

type DerivePassword = (
  password: string,
  salt: string,
  keylen: number,
) => Promise<unknown>;

/**
 * Fixed salt used when an email has no active account, so the unknown-user
 * path performs the same scrypt work as a real password check.
 */
const DUMMY_SALT = "00000000000000000000000000000000";
let dummyHash: Promise<string> | undefined;

function getDummyHash(): Promise<string> {
  dummyHash ??= scryptAsync("iluminar-dummy-password", DUMMY_SALT, 64).then(
    (derived) => (derived as Buffer).toString("hex"),
  );
  return dummyHash;
}

export async function hashPassword(password: string): Promise<{
  hash: string;
  salt: string;
}> {
  if (password.length < 12) {
    throw new Error("Password must be at least 12 characters");
  }
  const salt = randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return { hash: derived.toString("hex"), salt };
}

export async function verifyPassword(
  password: string,
  salt: string,
  expectedHash: string,
): Promise<boolean> {
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHash, "hex");
  return (
    expected.length === derived.length && timingSafeEqual(expected, derived)
  );
}

/**
 * Verifies a password against optional credentials. When the account is
 * unknown or inactive, the same scrypt derivation runs against a fixed dummy
 * salt so response timing does not reveal whether the email exists. Always
 * returns false in that case.
 */
export async function verifyPasswordOrDummy(
  password: string,
  credentials: { salt: string; hash: string } | null,
  derive: DerivePassword = scryptAsync,
): Promise<boolean> {
  const salt = credentials?.salt ?? DUMMY_SALT;
  const expectedHash = credentials?.hash ?? (await getDummyHash());
  const derived = (await derive(password, salt, 64)) as Buffer;
  const expected = Buffer.from(expectedHash, "hex");
  const matches =
    expected.length === derived.length && timingSafeEqual(expected, derived);
  return credentials ? matches : false;
}
