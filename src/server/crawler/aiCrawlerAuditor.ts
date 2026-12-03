import { evaluateRobotsForPath, ParsedRobotsTxt, RobotsRule } from './robotsParser';

export type AiBotCategory = 'search_crawler' | 'user_fetcher' | 'model_training' | 'dual_purpose';
export type BotPolicyStatus = 'allowed' | 'blocked' | 'partially_restricted' | 'unspecified';

export interface AiBotDefinition {
  botName: string;
  vendor: string;
  category: AiBotCategory;
  purpose: string;
}

export interface AiCrawlerAuditItem {
  botName: string;
  vendor: string;
  purpose: string;
  category: AiBotCategory;
  allowed: boolean;
  explicitPolicy: boolean;
  policyStatus: BotPolicyStatus;
  matchedRules: RobotsRule[];
  sourceEvidence: string;
  explanation: string;
}

export const AI_AUDIT_BOTS: AiBotDefinition[] = [
  {
    botName: 'GPTBot',
    vendor: 'OpenAI',
    category: 'model_training',
    purpose: 'OpenAI model training & corpus ingestion',
  },
  {
    botName: 'OAI-SearchBot',
    vendor: 'OpenAI',
    category: 'search_crawler',
    purpose: 'ChatGPT Search indexing & source citations',
  },
  {
    botName: 'ChatGPT-User',
    vendor: 'OpenAI',
    category: 'user_fetcher',
    purpose: 'On-demand user-triggered ChatGPT page fetching',
  },
  {
    botName: 'PerplexityBot',
    vendor: 'Perplexity AI',
    category: 'search_crawler',
    purpose: 'Perplexity answer search indexing & citations',
  },
  {
    botName: 'Googlebot',
    vendor: 'Google',
    category: 'search_crawler',
    purpose: 'Google Search & AI Overviews indexing',
  },
  {
    botName: 'Google-Extended',
    vendor: 'Google',
    category: 'model_training',
    purpose: 'Gemini & Vertex AI model training opt-in/out token',
  },
  {
    botName: 'ClaudeBot',
    vendor: 'Anthropic',
    category: 'dual_purpose',
    purpose: 'Anthropic Claude retrieval & corpus indexing',
  },
  {
    botName: 'anthropic-ai',
    vendor: 'Anthropic',
    category: 'model_training',
    purpose: 'Anthropic bulk AI model training crawler',
  },
  {
    botName: 'Bytespider',
    vendor: 'ByteDance',
    category: 'model_training',
    purpose: 'ByteDance AI model training data collection',
  },
];

function buildSourceEvidence(parsed: ParsedRobotsTxt, rules: RobotsRule[], explicit: boolean): string {
  if (!parsed.found) {
    return `No robots.txt found at ${parsed.robotsUrl} (HTTP ${parsed.fetchStatus || 'unavailable'}) — no crawl restrictions declared.`;
  }
  if (rules.length === 0) {
    return 'No matching User-agent block (neither explicit nor wildcard "*") found in robots.txt.';
  }
  const header = explicit ? 'Explicit User-agent block:' : 'Inherited from wildcard User-agent: * block:';
  const lines = rules.slice(0, 6).map(
    (r) => `L${r.lineNumber}: ${r.directive === 'allow' ? 'Allow' : 'Disallow'}: ${r.pattern || '(empty)'}`
  );
  return `${header} ${lines.join(' | ')}`;
}

function buildExplanation(params: {
  bot: AiBotDefinition;
  policyStatus: BotPolicyStatus;
  explicitPolicy: boolean;
  foundRobots: boolean;
}): string {
  const { bot, policyStatus, explicitPolicy, foundRobots } = params;

  const roleNote =
    bot.category === 'search_crawler'
      ? 'Used for search discovery and answer citations.'
      : bot.category === 'user_fetcher'
      ? 'Triggered directly when a user asks an assistant to read a URL.'
      : bot.category === 'model_training'
      ? 'Controls model training data ingestion rather than live search rankings.'
      : 'Used for both search/retrieval grounding and AI corpus indexing.';

  if (!foundRobots || policyStatus === 'unspecified') {
    return `No explicit ${bot.botName} or wildcard restriction exists in robots.txt, so crawling is permitted by default. ${roleNote} Allowing crawl access does not guarantee AI citations.`;
  }

  if (policyStatus === 'blocked') {
    return `${
      explicitPolicy ? `Explicit rule blocks ${bot.botName}` : `Wildcard User-agent: * rule blocks ${bot.botName}`
    } from crawling root paths. Note: robots.txt Disallow blocks crawling, not automatically removal of already-indexed URLs (use noindex where supported). ${roleNote}`;
  }

  if (policyStatus === 'partially_restricted') {
    return `${
      explicitPolicy ? `Explicit rules allow ${bot.botName}` : `Wildcard rules allow ${bot.botName}`
    } at "/" while disallowing specific subpaths. ${roleNote} Allowing crawl access does not guarantee AI citations.`;
  }

  return `${
    explicitPolicy ? `Explicit rule allows ${bot.botName}` : `Allowed via wildcard/default rules`
  }. ${roleNote} Allowing crawl access does not guarantee AI citations.`;
}

export function auditAiCrawlers(parsed: ParsedRobotsTxt): AiCrawlerAuditItem[] {
  return AI_AUDIT_BOTS.map((bot) => {
    const evalRoot = evaluateRobotsForPath(parsed, bot.botName, '/');
    const explicitPolicy = evalRoot.explicitGroupMatched;

    let policyStatus: BotPolicyStatus;
    if (!parsed.found || (!explicitPolicy && evalRoot.groupRules.length === 0)) {
      policyStatus = 'unspecified';
    } else if (!evalRoot.allowed) {
      policyStatus = 'blocked';
    } else if (evalRoot.partiallyRestricted) {
      policyStatus = 'partially_restricted';
    } else {
      policyStatus = 'allowed';
    }

    return {
      botName: bot.botName,
      vendor: bot.vendor,
      purpose: bot.purpose,
      category: bot.category,
      allowed: evalRoot.allowed,
      explicitPolicy,
      policyStatus,
      matchedRules: evalRoot.groupRules,
      sourceEvidence: buildSourceEvidence(parsed, evalRoot.groupRules, explicitPolicy),
      explanation: buildExplanation({
        bot,
        policyStatus,
        explicitPolicy,
        foundRobots: parsed.found,
      }),
    };
  });
}
