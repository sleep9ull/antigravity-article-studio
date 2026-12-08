import { Marked } from 'marked';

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

export function renderSafeMarkdownHtml(markdown: string): string {
  const body = stripFrontmatter(markdown);
  if (!body.trim()) {
    return '<p class="md-empty">暂无内容，开始写作后这里将实时渲染预览。</p>';
  }
  const rawHtml = markedParser.parse(body);
  const htmlStr = typeof rawHtml === 'string' ? rawHtml : '';
  const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
  sanitizeNode(doc.body);
  return doc.body.innerHTML;
}
