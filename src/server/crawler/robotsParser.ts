export interface RobotsRule {
  userAgent: string;
  directive: 'allow' | 'disallow';
  pattern: string;
  lineNumber: number;
}

export interface RobotsGroup {
  userAgents: string[];
  rules: RobotsRule[];
  crawlDelay?: number;
}

export interface ParsedRobotsTxt {
  found: boolean;
  robotsUrl: string;
  fetchStatus: number;
  fetchError?: string | null;
  rawContent: string | null;
  groups: RobotsGroup[];
  sitemaps: string[];
  parseErrors: string[];
  allRules: RobotsRule[];
}

export interface RobotsEvaluation {
  allowed: boolean;
  partiallyRestricted: boolean;
  explicitGroupMatched: boolean;
  matchedGroupAgents: string[];
  matchedRule: RobotsRule | null;
  groupRules: RobotsRule[];
  crawlDelaySeconds?: number | null;
}

function robotsPatternToRegex(pattern: string): RegExp {
  const endAnchored = pattern.endsWith('$');
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  const escaped = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${escaped}${endAnchored ? '$' : ''}`);
}

export function parseRobotsTxt(params: {
  robotsUrl: string;
  fetchStatus: number;
  rawContent: string | null;
  fetchError?: string | null;
}): ParsedRobotsTxt {
  const { robotsUrl, fetchStatus, rawContent, fetchError } = params;

  if (fetchStatus < 200 || fetchStatus >= 300 || rawContent === null) {
    return {
      found: false,
      robotsUrl,
      fetchStatus,
      fetchError: fetchError ?? null,
      rawContent,
      groups: [],
      sitemaps: [],
      parseErrors:
        fetchStatus === 404
          ? []
          : [
              fetchError
                ? `robots.txt fetch error: ${fetchError}`
                : `robots.txt returned HTTP ${fetchStatus || 'network error'}`,
            ],
      allRules: [],
    };
  }

  const lines = rawContent.split(/\r?\n/);
  const groups: RobotsGroup[] = [];
  const sitemaps: string[] = [];
  const parseErrors: string[] = [];
  const allRules: RobotsRule[] = [];

  let currentGroup: RobotsGroup | null = null;
  let lastDirectiveWasUserAgent = false;

  for (let i = 0; i < lines.length; i += 1) {
    const lineNumber = i + 1;
    const withoutComment = lines[i].split('#')[0].trim();
    if (!withoutComment) {
      lastDirectiveWasUserAgent = false;
      continue;
    }

    const colonIdx = withoutComment.indexOf(':');
    if (colonIdx === -1) {
      parseErrors.push(`Line ${lineNumber}: Missing ":" separator in "${withoutComment.slice(0, 60)}"`);
      continue;
    }

    const key = withoutComment.slice(0, colonIdx).trim().toLowerCase();
    const value = withoutComment.slice(colonIdx + 1).trim();

    if (key === 'user-agent') {
      if (!value) {
        parseErrors.push(`Line ${lineNumber}: Empty User-agent value`);
        continue;
      }
      if (currentGroup && lastDirectiveWasUserAgent) {
        currentGroup.userAgents.push(value);
      } else {
        currentGroup = { userAgents: [value], rules: [] };
        groups.push(currentGroup);
      }
      lastDirectiveWasUserAgent = true;
      continue;
    }

    lastDirectiveWasUserAgent = false;

    if (key === 'sitemap') {
      if (/^https?:\/\//i.test(value)) {
        if (!sitemaps.includes(value)) sitemaps.push(value);
      } else {
        parseErrors.push(`Line ${lineNumber}: Invalid Sitemap URL "${value}"`);
      }
      continue;
    }

    if (key === 'allow' || key === 'disallow') {
      if (!currentGroup) {
        parseErrors.push(`Line ${lineNumber}: "${key}" directive appeared before any User-agent`);
        continue;
      }
      const primaryAgent = currentGroup.userAgents.join(', ');
      const rule: RobotsRule = {
        userAgent: primaryAgent,
        directive: key,
        pattern: value,
        lineNumber,
      };
      currentGroup.rules.push(rule);
      allRules.push(rule);
      continue;
    }

    if (key === 'crawl-delay') {
      const parsedDelay = Number(value);
      if (currentGroup && !Number.isNaN(parsedDelay) && parsedDelay >= 0) {
        currentGroup.crawlDelay = parsedDelay;
      } else {
        parseErrors.push(`Line ${lineNumber}: Invalid Crawl-delay "${value}"`);
      }
      continue;
    }

    // Standard non-blocking metadata keys (host, clean-param) or unknown directive warning
    if (key !== 'host' && key !== 'clean-param') {
      parseErrors.push(`Line ${lineNumber}: Unrecognized robots.txt directive "${key}"`);
    }
  }

  return {
    found: true,
    robotsUrl,
    fetchStatus,
    rawContent,
    groups,
    sitemaps,
    parseErrors,
    allRules,
  };
}

function selectGroupsForBot(parsed: ParsedRobotsTxt, botName: string): {
  groups: RobotsGroup[];
  explicit: boolean;
} {
  const botLower = botName.toLowerCase();
  const explicitGroups = parsed.groups.filter((g) =>
    g.userAgents.some((ua) => {
      const u = ua.toLowerCase();
      return u !== '*' && (botLower === u || botLower.includes(u) || u.includes(botLower));
    })
  );

  if (explicitGroups.length > 0) {
    return { groups: explicitGroups, explicit: true };
  }

  const wildcardGroups = parsed.groups.filter((g) => g.userAgents.some((ua) => ua.trim() === '*'));
  return { groups: wildcardGroups, explicit: false };
}

export function evaluateRobotsForPath(
  parsed: ParsedRobotsTxt,
  botName: string,
  pathWithQuery = '/'
): RobotsEvaluation {
  if (!parsed.found) {
    return {
      allowed: true,
      partiallyRestricted: false,
      explicitGroupMatched: false,
      matchedGroupAgents: [],
      matchedRule: null,
      groupRules: [],
    };
  }

  const { groups, explicit } = selectGroupsForBot(parsed, botName);
  if (groups.length === 0) {
    return {
      allowed: true,
      partiallyRestricted: false,
      explicitGroupMatched: false,
      matchedGroupAgents: [],
      matchedRule: null,
      groupRules: [],
    };
  }

  const groupRules = groups.flatMap((g) => g.rules);
  const matchedGroupAgents = Array.from(new Set(groups.flatMap((g) => g.userAgents)));

  // Check rule precedence (RFC 9309: longest matching pattern wins; Allow beats Disallow on tie)
  let bestMatch: RobotsRule | null = null;
  let bestLen = -1;

  for (const rule of groupRules) {
    // Empty Disallow means allow everything (no restriction)
    if (rule.directive === 'disallow' && rule.pattern === '') {
      continue;
    }
    if (!rule.pattern) continue;

    const regex = robotsPatternToRegex(rule.pattern);
    if (!regex.test(pathWithQuery)) continue;

    const specificity = rule.pattern.length;
    if (
      specificity > bestLen ||
      (specificity === bestLen && rule.directive === 'allow' && bestMatch?.directive === 'disallow')
    ) {
      bestLen = specificity;
      bestMatch = rule;
    }
  }

  const allowed = bestMatch ? bestMatch.directive === 'allow' : true;
  const hasAnyDisallow = groupRules.some((r) => r.directive === 'disallow' && r.pattern.trim().length > 0);
  const partiallyRestricted = allowed && hasAnyDisallow;
  const delays = groups
    .map((g) => g.crawlDelay)
    .filter((d): d is number => typeof d === 'number' && Number.isFinite(d) && d >= 0);
  const crawlDelaySeconds = delays.length > 0 ? Math.max(...delays) : null;

  return {
    allowed,
    partiallyRestricted,
    explicitGroupMatched: explicit,
    matchedGroupAgents,
    matchedRule: bestMatch,
    groupRules,
    crawlDelaySeconds,
  };
}
