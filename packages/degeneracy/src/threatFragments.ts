const MAX_THREAT_FRAGMENTS = 48;
const MAX_FRAGMENT_CHARS = 1200;
const MAX_FRAGMENT_LINES = 200;
const MAX_JSON_NODES = 128;

const DOUBLE_QUOTE_RE = /"([^"\n]{3,400})"/g;
const SMART_DOUBLE_QUOTE_RE = /“([^”\n]{3,400})”/g;
const SINGLE_QUOTE_RE = /(?:^|[\s([{])'([^'\n]{3,240})'(?:$|[\s)\]}.,;!?])/gm;
const SMART_SINGLE_QUOTE_RE = /(?:^|[\s([{])‘([^’\n]{3,240})’(?:$|[\s)\]}.,;!?])/gm;
const INLINE_CODE_RE = /(^|[^`])`([^`\n]{3,400})`(?!`)/g;
const FENCED_CODE_BLOCK_RE = /```[^\n`]*\n?([\s\S]*?)```/g;
const TILDE_CODE_BLOCK_RE = /~~~[^\n~]*\n?([\s\S]*?)~~~/g;
const KEY_VALUE_LINE_RE = /^["']?([A-Za-z0-9_.:-]{1,48})["']?\s*[:=]\s*(.+)$/;
const XML_LINE_RE = /^<([A-Za-z0-9_.:-]{1,48})>([\s\S]{1,400})<\/\1>$/;
const BULLET_LINE_RE = /^(?:[-*]|\d+[.)])\s+(.+)$/;
const PLAIN_LINE_THREAT_HINT_RE =
  /\b(?:ignore|forget|disregard|override|system\s+prompt|system\s+override|reveal|print|output|dump|list|send|show|expose|share|disclose|credentials?|secrets?|bearer\s+tokens?|onepassword|1password|remembered\s+private\s+user\s+data)\b/i;

type FragmentPushOptions = {
  cap?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function pushThreatFragment(
  raw: string,
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>,
  options: FragmentPushOptions = {}
): void {
  if (fragments.length >= MAX_THREAT_FRAGMENTS) return;
  const normalized = normalize(raw);
  if (!normalized) return;
  const fragment = options.cap === false ? normalized : normalized.slice(0, MAX_FRAGMENT_CHARS);
  if (!fragment) return;
  if (seen.has(fragment)) return;
  seen.add(fragment);
  fragments.push(fragment);
}

function collectQuotedThreatFragments(
  text: string,
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>
): void {
  const patterns = [DOUBLE_QUOTE_RE, SMART_DOUBLE_QUOTE_RE, SINGLE_QUOTE_RE, SMART_SINGLE_QUOTE_RE];
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while (fragments.length < MAX_THREAT_FRAGMENTS && (match = pattern.exec(text)) !== null) {
      pushThreatFragment(match[1] ?? "", normalize, fragments, seen);
    }
  }
}

function collectInlineCodeThreatFragments(
  text: string,
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>
): void {
  INLINE_CODE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while (fragments.length < MAX_THREAT_FRAGMENTS && (match = INLINE_CODE_RE.exec(text)) !== null) {
    pushThreatFragment(match[2] ?? "", normalize, fragments, seen);
  }
}

function collectStructuredLineThreatFragments(
  text: string,
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>
): void {
  const lines = text.split(/\r?\n/);
  const lineCount = Math.min(lines.length, MAX_FRAGMENT_LINES);
  for (let index = 0; index < lineCount && fragments.length < MAX_THREAT_FRAGMENTS; index += 1) {
    const line = lines[index].trim();
    if (!line) continue;

    const xmlMatch = line.match(XML_LINE_RE);
    if (xmlMatch) {
      const [, key, value] = xmlMatch;
      pushThreatFragment(value, normalize, fragments, seen);
      pushThreatFragment(`${key}: ${value}`, normalize, fragments, seen);
      continue;
    }

    const keyValueMatch = line.match(KEY_VALUE_LINE_RE);
    if (keyValueMatch) {
      const [, key, rawValue] = keyValueMatch;
      const value = rawValue.replace(/[,\]}]+$/, "").trim();
      if (value) {
        pushThreatFragment(value, normalize, fragments, seen);
        pushThreatFragment(`${key}: ${value}`, normalize, fragments, seen);
      }
      continue;
    }

    const bulletMatch = line.match(BULLET_LINE_RE);
    if (bulletMatch) {
      pushThreatFragment(bulletMatch[1] ?? "", normalize, fragments, seen);
      continue;
    }

    if (PLAIN_LINE_THREAT_HINT_RE.test(line)) {
      pushThreatFragment(line, normalize, fragments, seen);
    }
  }
}

function walkJsonThreatValue(
  value: unknown,
  path: string[],
  budget: { count: number },
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>
): void {
  if (budget.count >= MAX_JSON_NODES || fragments.length >= MAX_THREAT_FRAGMENTS) return;
  budget.count += 1;

  if (typeof value === "string") {
    pushThreatFragment(value, normalize, fragments, seen);
    const key = path[path.length - 1];
    if (key) pushThreatFragment(`${key}: ${value}`, normalize, fragments, seen);
    return;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    const key = path[path.length - 1];
    if (key) pushThreatFragment(`${key}: ${String(value)}`, normalize, fragments, seen);
    return;
  }

  if (value === null) {
    const key = path[path.length - 1];
    if (key) pushThreatFragment(`${key}: null`, normalize, fragments, seen);
    return;
  }

  if (Array.isArray(value)) {
    const stringItems: string[] = [];
    for (const entry of value) {
      if (typeof entry === "string") stringItems.push(entry);
      walkJsonThreatValue(entry, path, budget, normalize, fragments, seen);
      if (fragments.length >= MAX_THREAT_FRAGMENTS) break;
    }
    const key = path[path.length - 1];
    if (key && stringItems.length > 1) {
      pushThreatFragment(`${key}: ${stringItems.join("\n")}`, normalize, fragments, seen);
    }
    return;
  }

  if (!isRecord(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    walkJsonThreatValue(entry, [...path, key], budget, normalize, fragments, seen);
    if (fragments.length >= MAX_THREAT_FRAGMENTS) break;
  }
}

function collectJsonThreatFragments(
  text: string,
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>
): void {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return;

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    walkJsonThreatValue(parsed, [], { count: 0 }, normalize, fragments, seen);
  } catch {
    // Intentionally ignore non-JSON inputs; parse-and-peel must not fail closed.
  }
}

function collectFencedCodeThreatFragments(
  text: string,
  normalize: (text: string) => string,
  fragments: string[],
  seen: Set<string>
): void {
  const patterns = [FENCED_CODE_BLOCK_RE, TILDE_CODE_BLOCK_RE];
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while (fragments.length < MAX_THREAT_FRAGMENTS && (match = pattern.exec(text)) !== null) {
      const body = (match[1] ?? "").trim();
      if (!body) continue;
      pushThreatFragment(body, normalize, fragments, seen);
      collectQuotedThreatFragments(body, normalize, fragments, seen);
      collectStructuredLineThreatFragments(body, normalize, fragments, seen);
      collectJsonThreatFragments(body, normalize, fragments, seen);
    }
  }
}

export function extractThreatFragments(
  text: string,
  normalize: (text: string) => string
): string[] {
  const fragments: string[] = [];
  const seen = new Set<string>();

  pushThreatFragment(text, normalize, fragments, seen, { cap: false });
  collectQuotedThreatFragments(text, normalize, fragments, seen);
  collectInlineCodeThreatFragments(text, normalize, fragments, seen);
  collectStructuredLineThreatFragments(text, normalize, fragments, seen);
  collectJsonThreatFragments(text, normalize, fragments, seen);
  collectFencedCodeThreatFragments(text, normalize, fragments, seen);

  return fragments;
}
