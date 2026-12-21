/**
 * Central outbound collection host policy.
 *
 * The denylist is a code constant on purpose: no request body, query string,
 * CSV row, database setting, or environment variable can widen it. It is
 * enforced in addition to per-source configuration, robots.txt, URL
 * validation, and resolved-address (SSRF) checks.
 *
 * A host is denied when it matches an entry exactly or is a subdomain of an
 * entry. Matching is case-insensitive and ignores a trailing root dot.
 */
export const deniedCollectionHosts = ["gso.phivolcs.dost.gov.ph"] as const;

export type DeniedCollectionHost = (typeof deniedCollectionHosts)[number];

export type OutboundHostDecision =
  | { allowed: true; hostname: string }
  | { allowed: false; code: "HOST_DENIED"; hostname: string };

export class OutboundHostDeniedError extends Error {
  readonly code = "HOST_DENIED" as const;

  constructor(readonly hostname: string) {
    super(`Outbound collection from ${hostname} is denied by policy`);
    this.name = "OutboundHostDeniedError";
  }
}

export function normalizeOutboundHostname(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, "");
}

export function isDeniedCollectionHost(hostname: string): boolean {
  const normalized = normalizeOutboundHostname(hostname);
  if (!normalized) return false;
  return deniedCollectionHosts.some(
    (denied) => normalized === denied || normalized.endsWith(`.${denied}`),
  );
}

export function checkOutboundHost(hostname: string): OutboundHostDecision {
  const normalized = normalizeOutboundHostname(hostname);
  return isDeniedCollectionHost(normalized)
    ? { allowed: false, code: "HOST_DENIED", hostname: normalized }
    : { allowed: true, hostname: normalized };
}

export function assertOutboundHostAllowed(hostname: string): void {
  const decision = checkOutboundHost(hostname);
  if (!decision.allowed) {
    throw new OutboundHostDeniedError(decision.hostname);
  }
}
