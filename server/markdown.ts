import type { ArticleStatus } from './types.js';

export interface ParsedFrontmatter {
  data: Record<string, unknown>;
  body: string;
  hasFrontmatter: boolean;
}

export interface WordCountResult {
  cjkChars: number;
  latinWords: number;
  total: number;
  readingMinutes: number;
}

const VALID_STATUSES = new Set<ArticleStatus>([
  'topic',
  'draft',
  'reviewing',
  'polished',
  'final',
  'published',
]);

export function normalizeStatus(raw: unknown, fallback: ArticleStatus = 'topic'): ArticleStatus {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toLowerCase() as ArticleStatus;
    if (VALID_STATUSES.has(trimmed)) return trimmed;
  }
  return fallback;
}

export function normalizeTagList(raw: unknown): string[] {
  let items: string[] = [];
  if (Array.isArray(raw)) {
    items = raw.filter((v): v is string => typeof v === 'string');
  } else if (typeof raw === 'string') {
    items = raw.split(',');
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cleaned = item.trim().replace(/^#+/, '');
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

function unquoteYamlScalar(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\\\/g, '\\');
  }
  return trimmed;
}

function parseYamlValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null' || trimmed === '~') return '';
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    return inner
      .split(',')
      .map((part) => unquoteYamlScalar(part))
      .filter(Boolean);
  }
  return unquoteYamlScalar(trimmed);
}

export function parseFrontmatter(markdown: string): ParsedFrontmatter {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { data: {}, body: markdown, hasFrontmatter: false };
  }

  const yamlBlock = match[1];
  const body = markdown.slice(match[0].length);
  const data: Record<string, unknown> = {};
  const lines = yamlBlock.split(/\r?\n/);

  let currentArrayKey: string | null = null;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    const listItemMatch = line.match(/^\s*-\s+(.*)$/);
    if (listItemMatch && currentArrayKey) {
      const existing = Array.isArray(data[currentArrayKey])
        ? (data[currentArrayKey] as unknown[])
        : [];
      existing.push(unquoteYamlScalar(listItemMatch[1]));
      data[currentArrayKey] = existing;
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (kvMatch) {
      const key = kvMatch[1];
      const valRaw = kvMatch[2];
      if (!valRaw.trim()) {
        data[key] = [];
        currentArrayKey = key;
      } else {
        data[key] = parseYamlValue(valRaw);
        currentArrayKey = null;
      }
    } else {
      currentArrayKey = null;
    }
  }

  return { data, body, hasFrontmatter: true };
}

function formatYamlScalar(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ').trim();
  if (!safe) return '""';
  if (/[:#[\]{}&*!|>'"%@`]/.test(safe) || /^\s|\s$/.test(safe)) {
    return `"${safe.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return safe;
}

export function serializeFrontmatter(
  data: Record<string, unknown>,
  body: string,
): string {
  const preferredOrder = [
    'title',
    'status',
    'created',
    'updated',
    'tags',
    'angle',
    'audience',
    'summary',
  ];

  const orderedKeys: string[] = [];
  const seen = new Set<string>();
  for (const key of preferredOrder) {
    if (key in data && data[key] !== undefined) {
      orderedKeys.push(key);
      seen.add(key);
    }
  }
  for (const key of Object.keys(data)) {
    if (!seen.has(key) && data[key] !== undefined) {
      orderedKeys.push(key);
      seen.add(key);
    }
  }

  const lines: string[] = ['---'];
  for (const key of orderedKeys) {
    const val = data[key];
    if (Array.isArray(val)) {
      const cleaned = val
        .map((item) => (typeof item === 'string' ? item.trim() : String(item)))
        .filter(Boolean);
      if (cleaned.length === 0) {
        lines.push(`${key}: []`);
      } else {
        lines.push(`${key}: [${cleaned.map(formatYamlScalar).join(', ')}]`);
      }
    } else if (typeof val === 'boolean' || typeof val === 'number') {
      lines.push(`${key}: ${String(val)}`);
    } else if (typeof val === 'string') {
      lines.push(`${key}: ${formatYamlScalar(val)}`);
    }
  }
  lines.push('---');

  const trimmedBody = body.replace(/^\r?\n/, '');
  return trimmedBody ? `${lines.join('\n')}\n\n${trimmedBody}` : `${lines.join('\n')}\n`;
}

export function extractBodyHeading(markdown: string): string {
  const { body } = parseFrontmatter(markdown);
  const lines = body.split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*#\s+(.+?)\s*$/);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return '';
}

export function countWords(markdown: string): WordCountResult {
  const { body } = parseFrontmatter(markdown);
  const cleaned = body
    // Remove fenced code block delimiters while keeping code text readable or omit fences
    .replace(/^```[^\n]*$/gm, ' ')
    // Image alt text: keep alt
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Links: keep label, drop URL
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Inline HTML tags
    .replace(/<[^>]+>/g, ' ')
    // Markdown syntax tokens
    .replace(/[#>*_`~|-]/g, ' ');

  const cjkMatches = cleaned.match(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  const nonCjk = cleaned.replace(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g, ' ');
  const latinMatches = nonCjk.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const total = cjkChars + latinWords;
  const readingMinutes =
    total === 0 ? 0 : Math.max(1, Math.ceil(cjkChars / 350 + latinWords / 220));

  return {
    cjkChars,
    latinWords,
    total,
    readingMinutes,
  };
}

export function slugifyTitle(title: string): string {
  const normalized = title
    .trim()
    .replace(/[\\/:*?"<>|#[\]^`]+/g, ' ')
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

  if (!normalized) return 'untitled';
  return normalized.slice(0, 64).replace(/-$/g, '') || 'untitled';
}

export function formatLocalDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
