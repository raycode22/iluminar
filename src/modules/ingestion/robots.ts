export type RobotsDecision =
  { allowed: true } | { allowed: false; reason: string };

function applicableRules(lines: string[], userAgent: string): string[] {
  const normalizedAgent = userAgent.toLowerCase();
  let selected: "all" | "specific" | null = null;
  let specific: string[] = [];
  let all: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === "user-agent") {
      if (value === "*" && selected !== "specific") {
        selected = "all";
        all = [];
      } else if (
        normalizedAgent.includes(value.toLowerCase()) ||
        value.toLowerCase().includes(normalizedAgent)
      ) {
        selected = "specific";
        specific = [];
      }
    } else if (selected === "specific" || (selected === "all" && value)) {
      if (field === "disallow" || field === "allow") {
        const target = selected === "specific" ? specific : all;
        target.push(`${field}:${value}`);
      }
    }
  }

  return selected === "specific" ? specific : all;
}

export function evaluateRobotsTxt(
  robotsText: string,
  feedUrl: string,
  userAgent = "Iluminar-News-Intelligence",
): RobotsDecision {
  const rules = applicableRules(robotsText.split(/\r?\n/), userAgent);
  const path = new URL(feedUrl).pathname;
  const disallows = rules
    .filter((rule) => rule.startsWith("disallow:"))
    .map((rule) => rule.slice("disallow:".length).trim())
    .filter(Boolean);
  const allows = rules
    .filter((rule) => rule.startsWith("allow:"))
    .map((rule) => rule.slice("allow:".length).trim())
    .filter(Boolean);

  const longestAllow = allows
    .filter((rule) => path.startsWith(rule))
    .sort((left, right) => right.length - left.length)[0];
  const longestDisallow = disallows
    .filter((rule) => path.startsWith(rule))
    .sort((left, right) => right.length - left.length)[0];

  if (
    longestDisallow &&
    (!longestAllow || longestAllow.length < longestDisallow.length)
  ) {
    return {
      allowed: false,
      reason: `Feed path is disallowed by robots.txt rule ${longestDisallow}`,
    };
  }
  return { allowed: true };
}
