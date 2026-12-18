import { Marked } from 'marked';
import type { Stage3Annotation } from '../types';

const markedParser = new Marked({
  gfm: true,
  breaks: true,
});

const BLOCKED_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'link',
  'meta',
  'base',
]);

export function stripFrontmatter(markdown: string): string {
  const match = markdown.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/);
  return match ? markdown.slice(match[0].length) : markdown;
}

export function splitFrontmatter(markdown: string): {
  frontmatter: string;
  body: string;
} {
  const match = markdown.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)*/);
  if (!match) {
    return { frontmatter: '', body: markdown };
  }
  return {
    frontmatter: match[0],
    body: markdown.slice(match[0].length),
  };
}

export function joinFrontmatter(frontmatter: string, body: string): string {
  if (!frontmatter) return body;
  const trimmedFm = frontmatter.replace(/\r?\n+$/, '');
  const trimmedBody = body.replace(/^\r?\n+/, '');
  if (!trimmedBody) return `${trimmedFm}\n`;
  return `${trimmedFm}\n\n${trimmedBody}`;
}

export function countMarkdownWords(markdown: string): { total: number; readingMinutes: number } {
  const body = stripFrontmatter(markdown)
    .replace(/^```[^\n]*$/gm, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`~|-]/g, ' ');

  const cjkMatches = body.match(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = body.replace(/[\u4E00-\u9FFF\u3400-\u4DBF\uF900-\uFAFF]/g, ' ');
  const latinMatches = nonCjk.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const total = cjkChars + latinWords;
  const readingMinutes =
    total === 0 ? 0 : Math.max(1, Math.ceil(cjkChars / 350 + latinWords / 220));
  return { total, readingMinutes };
}

function isSafeUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.startsWith('#') || trimmed.startsWith('/')) return true;
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('obsidian://')
  );
}

function sanitizeNode(node: Element): void {
  const children = Array.from(node.children);
  for (const child of children) {
    const tag = child.tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        child.removeAttribute(attr.name);
        continue;
      }
      if ((name === 'href' || name === 'src' || name === 'xlink:href') && !isSafeUrl(attr.value)) {
        child.removeAttribute(attr.name);
      }
    }
    if (tag === 'a') {
      child.setAttribute('rel', 'noopener noreferrer');
      child.setAttribute('target', '_blank');
    }
    sanitizeNode(child);
  }
}

function parseSanitizedBody(markdown: string): Document | null {
  const body = stripFrontmatter(markdown);
  if (!body.trim()) {
    return null;
  }
  const rawHtml = markedParser.parse(body);
  const htmlStr = typeof rawHtml === 'string' ? rawHtml : '';
  const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
  sanitizeNode(doc.body);
  return doc;
}

export function renderSafeMarkdownHtml(markdown: string): string {
  const doc = parseSanitizedBody(markdown);
  if (!doc) {
    return '<p class="md-empty">暂无内容，开始写作后这里将实时渲染预览。</p>';
  }
  return doc.body.innerHTML;
}

interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

function collectTextSegments(root: Node, doc: Document): { segments: TextSegment[]; fullText: string } {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const segments: TextSegment[] = [];
  let offset = 0;
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    const len = textNode.nodeValue?.length ?? 0;
    if (len > 0) {
      segments.push({ node: textNode, start: offset, end: offset + len });
      offset += len;
    }
    current = walker.nextNode();
  }
  const fullText = segments.map((s) => s.node.nodeValue ?? '').join('');
  return { segments, fullText };
}

function findQuoteRange(
  fullText: string,
  anno: Pick<Stage3Annotation, 'quote' | 'prefix' | 'suffix'>,
): { start: number; end: number } | null {
  const { quote, prefix, suffix } = anno;
  if (!quote) return null;

  if (prefix && suffix) {
    const combined = `${prefix}${quote}${suffix}`;
    const idx = fullText.indexOf(combined);
    if (idx >= 0) {
      const s = idx + prefix.length;
      return { start: s, end: s + quote.length };
    }
  }

  if (prefix) {
    const combined = `${prefix}${quote}`;
    const idx = fullText.indexOf(combined);
    if (idx >= 0) {
      const s = idx + prefix.length;
      return { start: s, end: s + quote.length };
    }
  }

  if (suffix) {
    const combined = `${quote}${suffix}`;
    const idx = fullText.indexOf(combined);
    if (idx >= 0) {
      return { start: idx, end: idx + quote.length };
    }
  }

  const fallbackIdx = fullText.indexOf(quote);
  if (fallbackIdx >= 0) {
    return { start: fallbackIdx, end: fallbackIdx + quote.length };
  }

  return null;
}

function wrapRangeInMarks(
  doc: Document,
  segments: TextSegment[],
  matchStart: number,
  matchEnd: number,
  annoId: string,
  isPending: boolean,
): void {
  for (const seg of segments) {
    if (seg.end <= matchStart || seg.start >= matchEnd) continue;
    // Skip nodes already inside a mark to keep DOM clean
    if (seg.node.parentElement?.closest('mark.as-anno-mark')) continue;

    const text = seg.node.nodeValue ?? '';
    const localStart = Math.max(0, matchStart - seg.start);
    const localEnd = Math.min(text.length, matchEnd - seg.start);
    if (localEnd <= localStart) continue;

    const beforeText = text.slice(0, localStart);
    const matchText = text.slice(localStart, localEnd);
    const afterText = text.slice(localEnd);

    const parent = seg.node.parentNode;
    if (!parent) continue;

    const frag = doc.createDocumentFragment();
    if (beforeText) {
      frag.appendChild(doc.createTextNode(beforeText));
    }
    const mark = doc.createElement('mark');
    mark.className = isPending ? 'as-anno-mark pending' : 'as-anno-mark';
    mark.setAttribute('data-anno-id', annoId);
    mark.textContent = matchText;
    frag.appendChild(mark);
    if (afterText) {
      frag.appendChild(doc.createTextNode(afterText));
    }
    parent.replaceChild(frag, seg.node);
  }
}

export interface PendingHighlight {
  id: string;
  quote: string;
  prefix: string;
  suffix: string;
}

export function renderAnnotatedMarkdownHtml(
  markdown: string,
  annotations: Stage3Annotation[],
  pendingHighlight?: PendingHighlight | null,
): string {
  const doc = parseSanitizedBody(markdown);
  if (!doc) {
    return '<p class="md-empty">暂无可预览的正文内容，请先完成 02 人类初稿或生成第 1 版润色稿。</p>';
  }

  for (const anno of annotations) {
    if (!anno.quote.trim()) continue;
    const { segments, fullText } = collectTextSegments(doc.body, doc);
    const found = findQuoteRange(fullText, anno);
    if (found) {
      wrapRangeInMarks(doc, segments, found.start, found.end, anno.id, false);
    }
  }

  if (pendingHighlight && pendingHighlight.quote.trim()) {
    const { segments, fullText } = collectTextSegments(doc.body, doc);
    const found = findQuoteRange(fullText, pendingHighlight);
    if (found) {
      wrapRangeInMarks(doc, segments, found.start, found.end, pendingHighlight.id, true);
    }
  }

  return doc.body.innerHTML;
}
