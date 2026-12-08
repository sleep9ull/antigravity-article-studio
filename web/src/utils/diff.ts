import { stripFrontmatter } from './markdown';

export type DiffLineKind = 'same' | 'add' | 'remove';

export interface DiffLine {
  kind: DiffLineKind;
  oldLineNo: number | null;
  newLineNo: number | null;
  text: string;
}

export interface DiffSummary {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
  truncated?: boolean;
}

const MAX_LCS_MATRIX_CELLS = 1_500_000;

export function computeLineDiff(beforeMarkdown: string, afterMarkdown: string): DiffSummary {
  const aLines = stripFrontmatter(beforeMarkdown).replace(/\r\n/g, '\n').split('\n');
  const bLines = stripFrontmatter(afterMarkdown).replace(/\r\n/g, '\n').split('\n');

  const n = aLines.length;
  const m = bLines.length;

  if (n * m > MAX_LCS_MATRIX_CELLS) {
    // Fallback linear summary for massive documents
    const lines: DiffLine[] = [];
    for (let i = 0; i < Math.min(n, 400); i++) {
      lines.push({ kind: 'remove', oldLineNo: i + 1, newLineNo: null, text: aLines[i] });
    }
    for (let j = 0; j < Math.min(m, 400); j++) {
      lines.push({ kind: 'add', oldLineNo: null, newLineNo: j + 1, text: bLines[j] });
    }
    return {
      lines,
      added: m,
      removed: n,
      unchanged: 0,
      truncated: n > 400 || m > 400,
    };
  }

  // Trim common prefix & suffix for speed
  let prefix = 0;
  while (prefix < n && prefix < m && aLines[prefix] === bLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    aLines[n - 1 - suffix] === bLines[m - 1 - suffix]
  ) {
    suffix++;
  }

  const aMid = aLines.slice(prefix, n - suffix);
  const bMid = bLines.slice(prefix, m - suffix);
  const rows = aMid.length;
  const cols = bMid.length;

  const dp = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      if (aMid[i] === bMid[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (let k = 0; k < prefix; k++) {
    lines.push({
      kind: 'same',
      oldLineNo: k + 1,
      newLineNo: k + 1,
      text: aLines[k],
    });
    unchanged++;
  }

  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (aMid[i] === bMid[j]) {
      lines.push({
        kind: 'same',
        oldLineNo: prefix + i + 1,
        newLineNo: prefix + j + 1,
        text: aMid[i],
      });
      unchanged++;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({
        kind: 'remove',
        oldLineNo: prefix + i + 1,
        newLineNo: null,
        text: aMid[i],
      });
      removed++;
      i++;
    } else {
      lines.push({
        kind: 'add',
        oldLineNo: null,
        newLineNo: prefix + j + 1,
        text: bMid[j],
      });
      added++;
      j++;
    }
  }

  while (i < rows) {
    lines.push({
      kind: 'remove',
      oldLineNo: prefix + i + 1,
      newLineNo: null,
      text: aMid[i],
    });
    removed++;
    i++;
  }

  while (j < cols) {
    lines.push({
      kind: 'add',
      oldLineNo: null,
      newLineNo: prefix + j + 1,
      text: bMid[j],
    });
    added++;
    j++;
  }

  for (let k = 0; k < suffix; k++) {
    const oldNo = n - suffix + k + 1;
    const newNo = m - suffix + k + 1;
    lines.push({
      kind: 'same',
      oldLineNo: oldNo,
      newLineNo: newNo,
      text: aLines[n - suffix + k],
    });
    unchanged++;
  }

  return { lines, added, removed, unchanged };
}
