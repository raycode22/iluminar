type RobotsRule = {
  directive: "allow" | "disallow";
  pattern: string;
};

type RobotsGroup = {
  userAgents: string[];
  rules: RobotsRule[];
};

const unsupportedExtensions = new Set([
  "clean-param",
  "crawl-delay",
  "host",
  "request-rate",
]);

export type RobotsDecision =
  { allowed: true } | { allowed: false; reason: string; malformed?: boolean };

export type RobotsParseResult =
  { ok: true; groups: RobotsGroup[] } | { ok: false; reason: string };

export function parseRobotsTxt(robotsText: string): RobotsParseResult {
  const groups: RobotsGroup[] = [];
  let currentGroup: RobotsGroup | null = null;
  let hasContent = false;

  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    if (!line) continue;
    hasContent = true;

    const separator = line.indexOf(":");
    if (separator < 0) {
      if (/^(user-agent|allow|disallow)\b/i.test(line)) {
        return {
          ok: false,
          reason: "robots.txt contains a malformed directive",
        };
      }
      continue;
    }

    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (field === "user-agent") {
      if (
        value.length === 0 ||
        value.length > 200 ||
        !/^(?:\*|[a-z0-9._-]+)$/i.test(value)
      ) {
        return {
          ok: false,
          reason: "robots.txt contains a malformed user-agent",
        };
      }
      if (!currentGroup || currentGroup.rules.length > 0) {
        currentGroup = { userAgents: [], rules: [] };
        groups.push(currentGroup);
      }
      currentGroup.userAgents.push(value.toLowerCase());
      continue;
    }

    if (field === "allow" || field === "disallow") {
      if (!currentGroup) {
        return {
          ok: false,
          reason: "robots.txt has a rule outside a user-agent group",
        };
      }
      currentGroup.rules.push({ directive: field, pattern: value });
      continue;
    }

    if (field === "sitemap") {
      continue;
    }

    return {
      ok: false,
      reason: unsupportedExtensions.has(field)
        ? `robots.txt uses an unsupported extension: ${field}`
        : `robots.txt contains an unsupported directive: ${field}`,
    };
  }

  if (hasContent && groups.length === 0) {
    const onlySitemaps = robotsText
      .split(/\r?\n/)
      .map((line) => line.replace(/#.*/, "").trim())
      .filter(Boolean)
      .every((line) => /^sitemap\s*:/i.test(line));
    if (!onlySitemaps) {
      return {
        ok: false,
        reason: "robots.txt contains no usable policy groups",
      };
    }
  }

  return { ok: true, groups };
}

function ruleMatches(pattern: string, path: string): boolean {
  if (!pattern) return false;
  const anchoredAtEnd = pattern.endsWith("$");
  const matchPattern = anchoredAtEnd ? pattern.slice(0, -1) : pattern;
  const expression = matchPattern
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${expression}${anchoredAtEnd ? "$" : ""}`).test(path);
}

function ruleSpecificity(pattern: string): number {
  const matchPattern = pattern.endsWith("$") ? pattern.slice(0, -1) : pattern;
  return Buffer.byteLength(matchPattern.replace(/\*/g, ""), "utf8");
}

function applicableRules(
  groups: RobotsGroup[],
  userAgent: string,
): RobotsRule[] {
  const productToken = userAgent.toLowerCase().split(/[ /]/, 1)[0];
  const specificGroups: Array<{ group: RobotsGroup; length: number }> = [];
  const wildcardGroups: RobotsGroup[] = [];

  for (const group of groups) {
    for (const token of group.userAgents) {
      if (token === "*") {
        wildcardGroups.push(group);
      } else if (productToken.includes(token)) {
        specificGroups.push({ group, length: token.length });
      }
    }
  }

  if (specificGroups.length > 0) {
    const longestMatch = Math.max(
      ...specificGroups.map(({ length }) => length),
    );
    return specificGroups
      .filter(({ length }) => length === longestMatch)
      .flatMap(({ group }) => group.rules);
  }
  return wildcardGroups.flatMap((group) => group.rules);
}

export function evaluateRobotsTxt(
  robotsText: string,
  feedUrl: string,
  userAgent = "Iluminar-News-Intelligence/1.0",
): RobotsDecision {
  const parsed = parseRobotsTxt(robotsText);
  if (!parsed.ok) {
    return { allowed: false, reason: parsed.reason, malformed: true };
  }

  const target = new URL(feedUrl);
  const path = `${target.pathname}${target.search}`;
  const matchingRules = applicableRules(parsed.groups, userAgent)
    .filter(({ pattern }) => ruleMatches(pattern, path))
    .sort((left, right) => {
      const difference =
        ruleSpecificity(right.pattern) - ruleSpecificity(left.pattern);
      if (difference !== 0) return difference;
      if (left.directive === right.directive) return 0;
      return left.directive === "allow" ? -1 : 1;
    });
  const mostSpecific = matchingRules[0];

  if (!mostSpecific || mostSpecific.directive === "allow") {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Feed path is disallowed by robots.txt rule ${mostSpecific.pattern}`,
  };
}
