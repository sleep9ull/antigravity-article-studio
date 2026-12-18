import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import {
  countWords,
  extractBodyHeading,
  formatLocalDate,
  normalizeStatus,
  normalizeTagList,
  parseFrontmatter,
  serializeFrontmatter,
  slugifyTitle,
} from './markdown.js';
import type {
  ArticleDetail,
  ArticleMetadataPatch,
  ArticleStatus,
  ArticleSummary,
  DailyActivity,
  ObsidianVaultCandidate,
  OverviewStats,
  PlatformId,
  Stage1Artifact,
  Stage1ArtifactKind,
  Stage3Annotation,
  Stage3AnnotationCategory,
  Stage3State,
  Stage3VersionMeta,
  StageFilePayload,
} from './types.js';

const execFileAsync = promisify(execFile);

const IGNORED_NAMES = new Set([
  'node_modules',
  '_templates',
  'templates',
  'assets',
  'attachments',
]);

const STAGE_LABELS: Record<string, string> = {
  '01-topic.md': '01 选题',
  '02-draft.md': '02 初稿',
  '03-review.md': '03 AI 审阅意见',
  '03-polished.md': '03 审核',
  '04-final.md': '04 定稿',
  '04-audit.md': '04 发稿前自检',
  '06-x.md': '06 X',
  '06-wechat.md': '06 公众号',
  '06-xiaohongshu.md': '06 小红书',
  '06-markdown.md': '06 Markdown 直出',
};

export const PLATFORM_FILES: Record<PlatformId, string> = {
  x: '06-x.md',
  wechat: '06-wechat.md',
  xiaohongshu: '06-xiaohongshu.md',
  markdown: '06-markdown.md',
};

const ORDERED_PLATFORM_FILES = [
  '06-x.md',
  '06-wechat.md',
  '06-xiaohongshu.md',
  '06-markdown.md',
] as const;

const SAFE_ID_RE = /^(?:legacy:)?[^\0/\\]+$/;
const DERIVATIVE_FILE_RE = /^(?:05-[A-Za-z0-9._-]+|04-(?!final\.md$|audit\.md$)[A-Za-z0-9._-]+)\.md$/;
const STAGE3_VERSION_FILE_RE = /^03-polished-v(\d+)\.md$/;
const STAGE3_META_FILENAME = '.stage3-meta.json';
const STAGE1_ARTIFACT_FILE_RE = /^01-artifact-(\d+)-(feedback|claim|evidence)\.md$/;
const STAGE1_META_FILENAME = '.stage1-meta.json';

export function isIgnoredEntry(name: string): boolean {
  if (!name || name.startsWith('.')) return true;
  return IGNORED_NAMES.has(name.toLowerCase());
}

export function isValidStageFileName(file: string): boolean {
  if (!file || file.includes('/') || file.includes('\\') || file.includes('..')) {
    return false;
  }
  if (
    file === '01-topic.md' ||
    file === '02-draft.md' ||
    file === '03-review.md' ||
    file === '03-polished.md' ||
    file === '04-final.md' ||
    file === '04-audit.md' ||
    (ORDERED_PLATFORM_FILES as readonly string[]).includes(file) ||
    STAGE1_ARTIFACT_FILE_RE.test(file) ||
    STAGE3_VERSION_FILE_RE.test(file)
  ) {
    return true;
  }
  return DERIVATIVE_FILE_RE.test(file);
}

export function sanitizeDerivativeSlug(rawSlug: string): string {
  const withoutPrefix = rawSlug.trim().replace(/^(?:04|05)-/, '').replace(/\.md$/i, '');
  const cleaned = withoutPrefix
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return cleaned || 'edition';
}

export function labelForStageFile(file: string): string {
  if (file in STAGE_LABELS) return STAGE_LABELS[file];
  const aMatch = file.match(STAGE1_ARTIFACT_FILE_RE);
  if (aMatch) {
    const seqNum = Number.parseInt(aMatch[1], 10);
    const kind = parseStage1ArtifactKind(aMatch[2]);
    const kindLabel =
      kind === 'feedback' ? '选题反馈' : kind === 'claim' ? '论点逼问' : '反例与弹药';
    return `01 产物 #${seqNum} · ${kindLabel}`;
  }
  const vMatch = file.match(STAGE3_VERSION_FILE_RE);
  if (vMatch) return `03 第 ${vMatch[1]} 版`;
  if (file === '05-en.md' || file === '04-en.md') return '05 英文稿 (EN)';
  if (file === '05-x-thread.md' || file === '04-x-thread.md') return '05 X Thread';
  if (file === '05-newsletter.md' || file === '04-newsletter.md') return '05 Newsletter';
  if (file === '05-summary.md') return '05 精华摘要';
  if (file.startsWith('05-') || file.startsWith('04-')) {
    return `05 ${file.slice(3, -3)}`;
  }
  return file;
}

function findExistingAncestor(targetPath: string): string {
  let curr = resolve(targetPath);
  while (!existsSync(curr)) {
    const parent = dirname(curr);
    if (parent === curr) break;
    curr = parent;
  }
  return curr;
}

export function assertInsideWorkspace(workspaceDir: string, targetPath: string): string {
  const rootResolved = resolve(workspaceDir);
  const targetResolved = resolve(targetPath);

  if (
    targetResolved !== rootResolved &&
    !targetResolved.startsWith(rootResolved + sep)
  ) {
    throw new Error(`Path escapes configured Obsidian workspace: ${targetPath}`);
  }

  if (existsSync(rootResolved)) {
    const realRoot = realpathSync(rootResolved);
    const existingAncestor = findExistingAncestor(targetResolved);
    if (existsSync(existingAncestor)) {
      const realAncestor = realpathSync(existingAncestor);
      if (realAncestor !== realRoot && !realAncestor.startsWith(realRoot + sep)) {
        throw new Error(`Symlink escapes configured Obsidian workspace: ${targetPath}`);
      }
    }
  }

  return targetResolved;
}

function validateArticleId(articleId: string): string {
  const trimmed = articleId.trim();
  if (!trimmed || !SAFE_ID_RE.test(trimmed) || trimmed === '.' || trimmed === '..') {
    throw new Error(`Invalid article id: ${articleId}`);
  }
  if (trimmed.includes('..')) {
    throw new Error(`Invalid article id: ${articleId}`);
  }
  return trimmed;
}

export function detectObsidianVaults(): ObsidianVaultCandidate[] {
  const obsidianJsonPath = join(
    homedir(),
    'Library',
    'Application Support',
    'obsidian',
    'obsidian.json',
  );
  if (!existsSync(obsidianJsonPath)) return [];

  try {
    const raw: unknown = JSON.parse(readFileSync(obsidianJsonPath, 'utf8'));
    if (typeof raw !== 'object' || raw === null || !('vaults' in raw)) {
      return [];
    }
    const vaultsRaw = (raw as { vaults: unknown }).vaults;
    if (typeof vaultsRaw !== 'object' || vaultsRaw === null) return [];

    const vaults: ObsidianVaultCandidate[] = [];
    for (const [id, info] of Object.entries(vaultsRaw as Record<string, unknown>)) {
      if (typeof info !== 'object' || info === null) continue;
      const rec = info as Record<string, unknown>;
      const vaultPath = typeof rec.path === 'string' ? rec.path.trim() : '';
      if (!vaultPath || !existsSync(vaultPath)) continue;

      let subfolders: Array<{ name: string; path: string }> = [];
      try {
        const entries = readdirSync(vaultPath, { withFileTypes: true });
        subfolders = entries
          .filter((e) => e.isDirectory() && !isIgnoredEntry(e.name))
          .map((e) => ({ name: e.name, path: join(vaultPath, e.name) }))
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
          .slice(0, 30);
      } catch {
        subfolders = [];
      }

      vaults.push({
        id,
        name: basename(vaultPath) || vaultPath,
        path: vaultPath,
        open: rec.open === true,
        subfolders,
      });
    }

    vaults.sort((a, b) => Number(b.open) - Number(a.open) || a.name.localeCompare(b.name));
    return vaults;
  } catch {
    return [];
  }
}

function toIsoTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return new Date().toISOString();
  return new Date(ms).toISOString();
}

function parseDateValue(raw: unknown, fallbackIso: string): string {
  if (typeof raw !== 'string') return fallbackIso;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackIso;
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }
  return fallbackIso;
}

function isStageFolder(folderPath: string): boolean {
  try {
    const entries = readdirSync(folderPath, { withFileTypes: true });
    return entries.some((e) => e.isFile() && isValidStageFileName(e.name));
  } catch {
    return false;
  }
}

function safeReadText(filePath: string): { exists: boolean; content: string; mtimeMs: number; birthtimeMs: number } {
  if (!existsSync(filePath)) {
    return { exists: false, content: '', mtimeMs: 0, birthtimeMs: 0 };
  }
  const st = statSync(filePath);
  if (!st.isFile()) {
    return { exists: false, content: '', mtimeMs: 0, birthtimeMs: 0 };
  }
  return {
    exists: true,
    content: readFileSync(filePath, 'utf8'),
    mtimeMs: st.mtimeMs,
    birthtimeMs: st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs,
  };
}

function inferStatus(
  explicit: unknown,
  stages: { draft: boolean; review: boolean; polished: boolean; final: boolean },
): ArticleStatus {
  if (typeof explicit === 'string' && explicit.trim()) {
    return normalizeStatus(explicit, 'topic');
  }
  if (stages.final) return 'final';
  if (stages.polished) return 'polished';
  if (stages.review) return 'reviewing';
  if (stages.draft) return 'draft';
  return 'topic';
}

function stripDatePrefix(folderName: string): string {
  return folderName.replace(/^\d{4}-\d{2}-\d{2}-/, '') || folderName;
}

function readFolderArticle(
  workspaceDir: string,
  folderName: string,
): { summary: ArticleSummary; activityDates: string[] } | null {
  const folderPath = assertInsideWorkspace(workspaceDir, join(workspaceDir, folderName));
  if (!isStageFolder(folderPath)) return null;

  const topicInfo = safeReadText(join(folderPath, '01-topic.md'));
  const draftInfo = safeReadText(join(folderPath, '02-draft.md'));
  const reviewInfo = safeReadText(join(folderPath, '03-review.md'));
  const polishedInfo = safeReadText(join(folderPath, '03-polished.md'));
  const finalInfo = safeReadText(join(folderPath, '04-final.md'));

  const entries = readdirSync(folderPath, { withFileTypes: true });
  const derivativeNames = entries
    .filter((e) => e.isFile() && DERIVATIVE_FILE_RE.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const platformNames: string[] = [];
  let outputsWords = 0;

  let derivativesWords = 0;
  let maxMtime = Math.max(
    topicInfo.mtimeMs,
    draftInfo.mtimeMs,
    reviewInfo.mtimeMs,
    polishedInfo.mtimeMs,
    finalInfo.mtimeMs,
  );
  let minBirth = Math.min(
    ...[topicInfo, draftInfo, reviewInfo, polishedInfo, finalInfo]
      .filter((i) => i.exists && i.birthtimeMs > 0)
      .map((i) => i.birthtimeMs),
  );

  const activityDatesSet = new Set<string>();
  for (const info of [topicInfo, draftInfo, reviewInfo, polishedInfo, finalInfo]) {
    if (info.exists && info.mtimeMs > 0) {
      activityDatesSet.add(formatLocalDate(new Date(info.mtimeMs)));
    }
  }

  for (const derivName of derivativeNames) {
    const info = safeReadText(join(folderPath, derivName));
    if (info.exists) {
      derivativesWords += countWords(info.content).total;
      if (info.mtimeMs > maxMtime) maxMtime = info.mtimeMs;
      if (info.birthtimeMs > 0 && info.birthtimeMs < minBirth) minBirth = info.birthtimeMs;
      activityDatesSet.add(formatLocalDate(new Date(info.mtimeMs)));
    }
  }

  for (const platName of ORDERED_PLATFORM_FILES) {
    const info = safeReadText(join(folderPath, platName));
    if (info.exists && info.content.trim().length > 0) {
      platformNames.push(platName);
      outputsWords += countWords(info.content).total;
      if (info.mtimeMs > maxMtime) maxMtime = info.mtimeMs;
      if (info.birthtimeMs > 0 && info.birthtimeMs < minBirth) minBirth = info.birthtimeMs;
      activityDatesSet.add(formatLocalDate(new Date(info.mtimeMs)));
    }
  }

  if (!Number.isFinite(minBirth) || minBirth <= 0) {
    minBirth = maxMtime || Date.now();
  }

  const parsedTopic = topicInfo.exists
    ? parseFrontmatter(topicInfo.content)
    : { data: {}, body: '', hasFrontmatter: false };
  const fm = parsedTopic.data;

  const topicWc = countWords(topicInfo.content);
  const draftWc = countWords(draftInfo.content);
  const reviewWc = countWords(reviewInfo.content);
  const polishedWc = countWords(polishedInfo.content);
  const finalWc = countWords(finalInfo.content);

  const stages = {
    topic:
      topicInfo.exists &&
      (parsedTopic.body.trim().length > 0 ||
        Boolean(fm.title) ||
        Boolean(fm.angle) ||
        Boolean(fm.summary)),
    draft: draftInfo.exists && draftInfo.content.trim().length > 0,
    review: reviewInfo.exists && reviewInfo.content.trim().length > 0,
    polished: polishedInfo.exists && polishedInfo.content.trim().length > 0,
    final: finalInfo.exists && finalInfo.content.trim().length > 0,
    derivativesCount: derivativeNames.length,
    outputsCount: platformNames.length,
  };

  const primaryWordCount =
    finalWc.total > 0
      ? finalWc.total
      : polishedWc.total > 0
        ? polishedWc.total
        : draftWc.total > 0
          ? draftWc.total
          : topicWc.total;

  const primaryReadingMinutes =
    finalWc.total > 0
      ? finalWc.readingMinutes
      : polishedWc.total > 0
        ? polishedWc.readingMinutes
        : draftWc.total > 0
          ? draftWc.readingMinutes
          : topicWc.readingMinutes;

  const totalAllStages =
    topicWc.total +
    draftWc.total +
    reviewWc.total +
    polishedWc.total +
    finalWc.total +
    derivativesWords +
    outputsWords;

  const title =
    (typeof fm.title === 'string' && fm.title.trim()) ||
    extractBodyHeading(topicInfo.content) ||
    extractBodyHeading(finalInfo.content) ||
    extractBodyHeading(polishedInfo.content) ||
    extractBodyHeading(draftInfo.content) ||
    stripDatePrefix(folderName);

  const fallbackCreated = toIsoTime(minBirth);
  const createdAt = parseDateValue(fm.created, fallbackCreated);
  const fmUpdatedMs =
    typeof fm.updated === 'string' && !Number.isNaN(Date.parse(fm.updated))
      ? Date.parse(fm.updated)
      : 0;
  const updatedAt = toIsoTime(Math.max(maxMtime, fmUpdatedMs));

  if (createdAt) {
    activityDatesSet.add(formatLocalDate(new Date(createdAt)));
  }
  if (updatedAt) {
    activityDatesSet.add(formatLocalDate(new Date(updatedAt)));
  }

  return {
    summary: {
      id: folderName,
      folderName,
      folderPath,
      title,
      status: inferStatus(fm.status, stages),
      tags: normalizeTagList(fm.tags),
      angle: typeof fm.angle === 'string' ? fm.angle.trim() : '',
      audience: typeof fm.audience === 'string' ? fm.audience.trim() : '',
      summary: typeof fm.summary === 'string' ? fm.summary.trim() : '',
      createdAt,
      updatedAt,
      primaryWordCount,
      totalWordCount: totalAllStages,
      readingMinutes: primaryReadingMinutes,
      wordCounts: {
        topic: topicWc.total,
        draft: draftWc.total,
        review: reviewWc.total,
        polished: polishedWc.total,
        final: finalWc.total,
        derivatives: derivativesWords,
        outputs: outputsWords,
        primary: primaryWordCount,
        totalAllStages,
      },
      stages,
      derivativeFiles: derivativeNames,
      platformFiles: platformNames,
      isLegacySingleFile: false,
    },
    activityDates: Array.from(activityDatesSet),
  };
}

function readLegacyArticle(
  workspaceDir: string,
  fileName: string,
): { summary: ArticleSummary; activityDates: string[] } | null {
  const filePath = assertInsideWorkspace(workspaceDir, join(workspaceDir, fileName));
  const info = safeReadText(filePath);
  if (!info.exists) return null;

  const parsed = parseFrontmatter(info.content);
  const fm = parsed.data;
  const wc = countWords(info.content);
  const baseTitle = fileName.replace(/\.md$/i, '');
  const title =
    (typeof fm.title === 'string' && fm.title.trim()) ||
    extractBodyHeading(info.content) ||
    baseTitle;

  const createdAt = parseDateValue(fm.created, toIsoTime(info.birthtimeMs));
  const updatedAt = parseDateValue(fm.updated, toIsoTime(info.mtimeMs));
  const stages = {
    topic: false,
    draft: info.content.trim().length > 0,
    review: false,
    polished: false,
    final: false,
    derivativesCount: 0,
    outputsCount: 0,
  };

  return {
    summary: {
      id: `legacy:${fileName}`,
      folderName: fileName,
      folderPath: workspaceDir,
      title,
      status: inferStatus(fm.status, stages),
      tags: normalizeTagList(fm.tags),
      angle: typeof fm.angle === 'string' ? fm.angle.trim() : '',
      audience: typeof fm.audience === 'string' ? fm.audience.trim() : '',
      summary: typeof fm.summary === 'string' ? fm.summary.trim() : '',
      createdAt,
      updatedAt,
      primaryWordCount: wc.total,
      totalWordCount: wc.total,
      readingMinutes: wc.readingMinutes,
      wordCounts: {
        topic: 0,
        draft: wc.total,
        review: 0,
        polished: 0,
        final: 0,
        derivatives: 0,
        outputs: 0,
        primary: wc.total,
        totalAllStages: wc.total,
      },
      stages,
      derivativeFiles: [],
      platformFiles: [],
      isLegacySingleFile: true,
      legacyFilePath: filePath,
    },
    activityDates: [formatLocalDate(new Date(updatedAt))],
  };
}

export interface WorkspaceScanResult {
  articles: ArticleSummary[];
  activityMap: Map<string, { articlesUpdated: number; wordCount: number }>;
}

export function scanWorkspace(workspaceDir: string): WorkspaceScanResult {
  if (!workspaceDir || !existsSync(workspaceDir)) {
    return { articles: [], activityMap: new Map() };
  }

  const rootStat = statSync(workspaceDir);
  if (!rootStat.isDirectory()) {
    return { articles: [], activityMap: new Map() };
  }

  const entries = readdirSync(workspaceDir, { withFileTypes: true });
  const articles: ArticleSummary[] = [];
  const activityMap = new Map<string, { articlesUpdated: number; wordCount: number }>();

  for (const entry of entries) {
    if (isIgnoredEntry(entry.name)) continue;

    let result: { summary: ArticleSummary; activityDates: string[] } | null = null;
    if (entry.isDirectory()) {
      result = readFolderArticle(workspaceDir, entry.name);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      result = readLegacyArticle(workspaceDir, entry.name);
    }

    if (!result) continue;
    articles.push(result.summary);

    const updatedDay = formatLocalDate(new Date(result.summary.updatedAt));
    for (const day of result.activityDates) {
      const prev = activityMap.get(day) ?? { articlesUpdated: 0, wordCount: 0 };
      prev.articlesUpdated += 1;
      if (day === updatedDay) {
        prev.wordCount += result.summary.primaryWordCount;
      }
      activityMap.set(day, prev);
    }
  }

  articles.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return { articles, activityMap };
}

export function matchesStageFilter(
  article: ArticleSummary,
  filter: string | undefined,
): boolean {
  if (!filter || filter === 'all') return true;
  if (filter === 'published') return article.status === 'published';
  if (filter === 'outputs') return article.stages.outputsCount > 0;
  if (filter === 'derivatives') return article.stages.derivativesCount > 0;
  if (filter === 'final') {
    return article.stages.final && article.status !== 'published';
  }
  if (filter === 'polished') {
    return (
      article.stages.polished &&
      !article.stages.final &&
      article.status !== 'published'
    );
  }
  if (filter === 'draft') {
    return (
      article.stages.draft &&
      !article.stages.polished &&
      !article.stages.final &&
      article.status !== 'published'
    );
  }
  if (filter === 'topic') {
    return (
      !article.stages.draft &&
      !article.stages.polished &&
      !article.stages.final &&
      article.status !== 'published'
    );
  }
  return true;
}

export function buildOverviewStats(
  articles: ArticleSummary[],
  activityMap: Map<string, { articlesUpdated: number; wordCount: number }>,
): OverviewStats {
  const now = new Date();
  const thirtyDaysAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;

  let totalWords = 0;
  let totalAllStageWords = 0;
  let totalDerivatives = 0;
  let totalOutputs = 0;
  let wordsLast30Days = 0;
  let articlesLast30Days = 0;
  let totalReadingMinutes = 0;

  const stageCounts = {
    topic: 0,
    draft: 0,
    polished: 0,
    final: 0,
    derivatives: 0,
    outputs: 0,
    published: 0,
  };

  for (const art of articles) {
    totalWords += art.primaryWordCount;
    totalAllStageWords += art.totalWordCount;
    totalDerivatives += art.derivativeFiles.length;
    totalOutputs += art.platformFiles.length;
    totalReadingMinutes += art.readingMinutes;

    const updatedMs = Date.parse(art.updatedAt);
    if (Number.isFinite(updatedMs) && updatedMs >= thirtyDaysAgoMs) {
      articlesLast30Days += 1;
      wordsLast30Days += art.primaryWordCount;
    }

    if (matchesStageFilter(art, 'topic')) stageCounts.topic += 1;
    if (matchesStageFilter(art, 'draft')) stageCounts.draft += 1;
    if (matchesStageFilter(art, 'polished')) stageCounts.polished += 1;
    if (matchesStageFilter(art, 'final')) stageCounts.final += 1;
    if (matchesStageFilter(art, 'derivatives')) stageCounts.derivatives += 1;
    if (matchesStageFilter(art, 'outputs')) stageCounts.outputs += 1;
    if (matchesStageFilter(art, 'published')) stageCounts.published += 1;
  }

  // Last 252 days (36 weeks) activity series
  const activityByDate: DailyActivity[] = [];
  for (let offset = 251; offset >= 0; offset--) {
    const dayDate = new Date(now);
    dayDate.setDate(now.getDate() - offset);
    const dateKey = formatLocalDate(dayDate);
    const entry = activityMap.get(dateKey);
    activityByDate.push({
      date: dateKey,
      articlesUpdated: entry?.articlesUpdated ?? 0,
      wordCount: entry?.wordCount ?? 0,
    });
  }

  return {
    totalArticles: articles.length,
    totalWords,
    totalAllStageWords,
    totalDerivatives,
    totalOutputs,
    wordsLast30Days,
    articlesLast30Days,
    totalReadingMinutes,
    stageCounts,
    activityByDate,
  };
}

function resolveArticleLocation(
  workspaceDir: string,
  articleId: string,
): { isLegacy: boolean; folderPath: string; legacyFilePath?: string; name: string } {
  const validId = validateArticleId(articleId);

  if (validId.startsWith('legacy:')) {
    const fileName = validId.slice('legacy:'.length);
    const filePath = assertInsideWorkspace(workspaceDir, join(workspaceDir, fileName));
    if (!existsSync(filePath)) {
      throw new Error(`Legacy article not found: ${fileName}`);
    }
    return {
      isLegacy: true,
      folderPath: workspaceDir,
      legacyFilePath: filePath,
      name: fileName,
    };
  }

  const folderPath = assertInsideWorkspace(workspaceDir, join(workspaceDir, validId));
  if (existsSync(folderPath) && statSync(folderPath).isDirectory()) {
    return {
      isLegacy: false,
      folderPath,
      name: validId,
    };
  }

  // Also allow bare legacy filename fallback
  const asLegacyPath = assertInsideWorkspace(workspaceDir, join(workspaceDir, validId));
  if (existsSync(asLegacyPath) && statSync(asLegacyPath).isFile()) {
    return {
      isLegacy: true,
      folderPath: workspaceDir,
      legacyFilePath: asLegacyPath,
      name: validId,
    };
  }

  throw new Error(`Article not found: ${articleId}`);
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

interface RawStage1ArtifactMeta {
  id: string;
  seq: number;
  kind: Stage1ArtifactKind;
  title: string;
  file: string;
  sourceTopicSnapshot: string;
  model: string;
  createdAt: string;
}

function parseStage1ArtifactKind(raw: unknown): Stage1ArtifactKind {
  if (raw === 'feedback') return 'feedback';
  if (raw === 'evidence') return 'evidence';
  return 'claim';
}

function defaultStage1ArtifactTitle(kind: Stage1ArtifactKind): string {
  if (kind === 'feedback') return '选题反馈';
  return kind === 'claim' ? '论点逼问（Claim & Gap）' : '反例与一手弹药';
}

function readRawStage1Meta(folderPath: string): { artifacts: RawStage1ArtifactMeta[] } {
  const empty = { artifacts: [] as RawStage1ArtifactMeta[] };
  const metaPath = join(folderPath, STAGE1_META_FILENAME);
  if (!existsSync(metaPath)) return empty;
  try {
    const raw: unknown = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (!isPlainRecord(raw) || !Array.isArray(raw.artifacts)) return empty;
    const artifacts: RawStage1ArtifactMeta[] = [];
    for (const item of raw.artifacts) {
      if (
        !isPlainRecord(item) ||
        typeof item.file !== 'string' ||
        typeof item.seq !== 'number'
      ) {
        continue;
      }
      const kind = parseStage1ArtifactKind(item.kind);
      const seqStr = String(item.seq).padStart(2, '0');
      artifacts.push({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `artifact-${seqStr}-${kind}`,
        seq: item.seq,
        kind,
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : defaultStage1ArtifactTitle(kind),
        file: item.file,
        sourceTopicSnapshot:
          typeof item.sourceTopicSnapshot === 'string' ? item.sourceTopicSnapshot : '',
        model: typeof item.model === 'string' ? item.model : '',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
      });
    }
    return { artifacts };
  } catch {
    return empty;
  }
}

function writeRawStage1Meta(
  folderPath: string,
  meta: { artifacts: RawStage1ArtifactMeta[] },
): void {
  const metaPath = join(folderPath, STAGE1_META_FILENAME);
  const tmpPath = `${metaPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(meta, null, 2), 'utf8');
  renameSync(tmpPath, metaPath);
}

function listStage1ArtifactFilesOnDisk(
  folderPath: string,
): Map<string, { seq: number; kind: Stage1ArtifactKind; file: string }> {
  const result = new Map<string, { seq: number; kind: Stage1ArtifactKind; file: string }>();
  try {
    const entries = readdirSync(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const m = entry.name.match(STAGE1_ARTIFACT_FILE_RE);
      if (m) {
        const seq = Number.parseInt(m[1], 10);
        const kind = parseStage1ArtifactKind(m[2]);
        if (Number.isFinite(seq) && seq > 0) {
          result.set(entry.name, { seq, kind, file: entry.name });
        }
      }
    }
  } catch {
    // ignore
  }
  return result;
}

export function loadStage1Artifacts(
  folderPath: string,
  workspaceDir: string,
): Stage1Artifact[] {
  const rawMeta = readRawStage1Meta(folderPath);
  const metaByFile = new Map<string, RawStage1ArtifactMeta>();
  for (const item of rawMeta.artifacts) {
    metaByFile.set(item.file, item);
  }

  const diskMap = listStage1ArtifactFilesOnDisk(folderPath);
  const candidateFiles = new Set<string>([
    ...diskMap.keys(),
    ...rawMeta.artifacts.map((a) => a.file),
  ]);

  const artifacts: Stage1Artifact[] = [];
  for (const fileName of candidateFiles) {
    const parsedName = diskMap.get(fileName);
    if (!parsedName) continue;
    const safePath = assertInsideWorkspace(workspaceDir, join(folderPath, fileName));
    const info = safeReadText(safePath);
    if (!info.exists || !info.content.trim()) continue;

    const meta = metaByFile.get(fileName);
    const seqStr = String(parsedName.seq).padStart(2, '0');
    artifacts.push({
      id: meta?.id || `artifact-${seqStr}-${parsedName.kind}`,
      seq: parsedName.seq,
      kind: parsedName.kind,
      title: meta?.title || defaultStage1ArtifactTitle(parsedName.kind),
      file: fileName,
      path: safePath,
      content: info.content,
      wordCount: countWords(info.content).total,
      sourceTopicSnapshot: meta?.sourceTopicSnapshot ?? '',
      model: meta?.model ?? '',
      createdAt: meta?.createdAt || toIsoTime(info.birthtimeMs || info.mtimeMs),
      updatedAt: toIsoTime(info.mtimeMs || info.birthtimeMs),
    });
  }

  artifacts.sort((a, b) => {
    if (b.seq !== a.seq) return b.seq - a.seq;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });

  return artifacts;
}

export function prepareStage1Artifact(
  workspaceDir: string,
  articleId: string,
  input: {
    kind: Stage1ArtifactKind;
    model: string;
  },
): {
  file: string;
  id: string;
  seq: number;
  title: string;
  detail: ArticleDetail;
} {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before running Stage 01 AI helpers.');
  }

  const topicPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '01-topic.md'));
  const rawTopic = existsSync(topicPath) ? readFileSync(topicPath, 'utf8') : '';
  const sourceTopicSnapshot = parseFrontmatter(rawTopic).body.trim();

  const rawMeta = readRawStage1Meta(loc.folderPath);
  const diskMap = listStage1ArtifactFilesOnDisk(loc.folderPath);

  let maxSeq = 0;
  for (const item of rawMeta.artifacts) {
    if (item.seq > maxSeq) maxSeq = item.seq;
  }
  for (const diskItem of diskMap.values()) {
    if (diskItem.seq > maxSeq) maxSeq = diskItem.seq;
  }

  const seq = maxSeq + 1;
  const seqStr = String(seq).padStart(2, '0');
  const file = `01-artifact-${seqStr}-${input.kind}.md`;
  const id = `artifact-${seqStr}-${input.kind}`;
  const title = defaultStage1ArtifactTitle(input.kind);

  const nextArtifacts = rawMeta.artifacts.filter((a) => a.file !== file);
  nextArtifacts.push({
    id,
    seq,
    kind: input.kind,
    title,
    file,
    sourceTopicSnapshot,
    model: input.model,
    createdAt: new Date().toISOString(),
  });
  writeRawStage1Meta(loc.folderPath, { artifacts: nextArtifacts });

  return {
    file,
    id,
    seq,
    title,
    detail: getArticleDetail(workspaceDir, articleId),
  };
}

export function deleteStage1Artifact(
  workspaceDir: string,
  articleId: string,
  file: string,
): ArticleDetail {
  if (!STAGE1_ARTIFACT_FILE_RE.test(file)) {
    throw new Error(`Invalid Stage 01 artifact filename: ${file}`);
  }
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Legacy articles do not contain Stage 01 artifacts.');
  }

  const targetPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, file));
  if (existsSync(targetPath)) {
    moveToTrash(workspaceDir, targetPath, `${loc.name}-${file}`);
  }

  const rawMeta = readRawStage1Meta(loc.folderPath);
  const nextArtifacts = rawMeta.artifacts.filter((a) => a.file !== file);
  if (nextArtifacts.length !== rawMeta.artifacts.length) {
    writeRawStage1Meta(loc.folderPath, { artifacts: nextArtifacts });
  }

  return getArticleDetail(workspaceDir, articleId);
}

function readRawStage3Meta(folderPath: string): {
  activeVersion?: number;
  versions: Stage3VersionMeta[];
  annotationsByVersion: Record<string, Stage3Annotation[]>;
  generalFeedbackByVersion: Record<string, string>;
} {
  const empty = {
    versions: [] as Stage3VersionMeta[],
    annotationsByVersion: {} as Record<string, Stage3Annotation[]>,
    generalFeedbackByVersion: {} as Record<string, string>,
  };
  const metaPath = join(folderPath, STAGE3_META_FILENAME);
  if (!existsSync(metaPath)) return empty;
  try {
    const raw: unknown = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (!isPlainRecord(raw)) return empty;

    const versions: Stage3VersionMeta[] = [];
    if (Array.isArray(raw.versions)) {
      for (const item of raw.versions) {
        if (!isPlainRecord(item) || typeof item.version !== 'number' || typeof item.file !== 'string') {
          continue;
        }
        versions.push({
          version: item.version,
          file: item.file,
          parentVersion: typeof item.parentVersion === 'number' ? item.parentVersion : null,
          generalFeedback: typeof item.generalFeedback === 'string' ? item.generalFeedback : '',
          annotationsUsedCount:
            typeof item.annotationsUsedCount === 'number' ? item.annotationsUsedCount : 0,
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
          wordCount: typeof item.wordCount === 'number' ? item.wordCount : 0,
        });
      }
    }

    const annotationsByVersion: Record<string, Stage3Annotation[]> = {};
    if (isPlainRecord(raw.annotationsByVersion)) {
      for (const [k, arr] of Object.entries(raw.annotationsByVersion)) {
        if (!Array.isArray(arr)) continue;
        const parsedArr: Stage3Annotation[] = [];
        for (const a of arr) {
          if (!isPlainRecord(a) || typeof a.id !== 'string' || typeof a.quote !== 'string') continue;
          const author = a.author === 'ai' ? 'ai' : a.author === 'human' ? 'human' : undefined;
          const validCat =
            a.category === 'fluff' ||
            a.category === 'structure' ||
            a.category === 'logic' ||
            a.category === 'specificity' ||
            a.category === 'slop'
              ? a.category
              : undefined;
          parsedArr.push({
            id: a.id,
            version: typeof a.version === 'number' ? a.version : Number(k) || 1,
            quote: a.quote,
            prefix: typeof a.prefix === 'string' ? a.prefix : '',
            suffix: typeof a.suffix === 'string' ? a.suffix : '',
            blockIndex: typeof a.blockIndex === 'number' ? a.blockIndex : 0,
            comment: typeof a.comment === 'string' ? a.comment : '',
            ...(author ? { author } : {}),
            ...(validCat ? { category: validCat } : {}),
            createdAt: typeof a.createdAt === 'string' ? a.createdAt : '',
            updatedAt: typeof a.updatedAt === 'string' ? a.updatedAt : '',
          });
        }
        annotationsByVersion[k] = parsedArr;
      }
    }

    const generalFeedbackByVersion: Record<string, string> = {};
    if (isPlainRecord(raw.generalFeedbackByVersion)) {
      for (const [k, v] of Object.entries(raw.generalFeedbackByVersion)) {
        if (typeof v === 'string') {
          generalFeedbackByVersion[k] = v;
        }
      }
    }

    return {
      activeVersion: typeof raw.activeVersion === 'number' ? raw.activeVersion : undefined,
      versions,
      annotationsByVersion,
      generalFeedbackByVersion,
    };
  } catch {
    return empty;
  }
}

function writeRawStage3Meta(
  folderPath: string,
  meta: {
    activeVersion?: number;
    versions: Stage3VersionMeta[];
    annotationsByVersion: Record<string, Stage3Annotation[]>;
    generalFeedbackByVersion: Record<string, string>;
  },
): void {
  const metaPath = join(folderPath, STAGE3_META_FILENAME);
  const tmpPath = `${metaPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(meta, null, 2), 'utf8');
  renameSync(tmpPath, metaPath);
}

function listStage3VersionFilesOnDisk(folderPath: string): Map<number, string> {
  const result = new Map<number, string>();
  try {
    const entries = readdirSync(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const m = entry.name.match(STAGE3_VERSION_FILE_RE);
      if (m) {
        const ver = Number.parseInt(m[1], 10);
        if (Number.isFinite(ver) && ver > 0) {
          result.set(ver, entry.name);
        }
      }
    }
  } catch {
    // ignore
  }
  return result;
}

export function loadStage3State(folderPath: string): Stage3State {
  const rawMeta = readRawStage3Meta(folderPath);
  const diskMap = listStage3VersionFilesOnDisk(folderPath);
  const metaByVer = new Map<number, Stage3VersionMeta>();
  for (const v of rawMeta.versions) {
    metaByVer.set(v.version, v);
  }

  const versions: Stage3VersionMeta[] = [];

  if (diskMap.size === 0) {
    const legacyPolishedPath = join(folderPath, '03-polished.md');
    const info = safeReadText(legacyPolishedPath);
    if (info.exists && info.content.trim().length > 0) {
      const existingV1 = metaByVer.get(1);
      versions.push({
        version: 1,
        file: '03-polished.md',
        parentVersion: null,
        generalFeedback: existingV1?.generalFeedback ?? '',
        annotationsUsedCount: existingV1?.annotationsUsedCount ?? 0,
        createdAt: existingV1?.createdAt || toIsoTime(info.birthtimeMs || info.mtimeMs),
        wordCount: countWords(info.content).total,
      });
    }
  } else {
    const sortedEntries = Array.from(diskMap.entries()).sort((a, b) => a[0] - b[0]);
    for (const [ver, fileName] of sortedEntries) {
      const filePath = join(folderPath, fileName);
      const info = safeReadText(filePath);
      if (!info.exists) continue;
      const existing = metaByVer.get(ver);
      versions.push({
        version: ver,
        file: fileName,
        parentVersion:
          existing?.parentVersion !== undefined
            ? existing.parentVersion
            : ver > 1
              ? ver - 1
              : null,
        generalFeedback: existing?.generalFeedback ?? '',
        annotationsUsedCount: existing?.annotationsUsedCount ?? 0,
        createdAt: existing?.createdAt || toIsoTime(info.birthtimeMs || info.mtimeMs),
        wordCount: countWords(info.content).total,
      });
    }
  }

  let activeVersion = 0;
  if (versions.length > 0) {
    const hasPreferred =
      typeof rawMeta.activeVersion === 'number' &&
      versions.some((v) => v.version === rawMeta.activeVersion);
    activeVersion = hasPreferred
      ? (rawMeta.activeVersion as number)
      : versions[versions.length - 1].version;
  }

  return {
    activeVersion,
    versions,
    annotationsByVersion: rawMeta.annotationsByVersion,
    generalFeedbackByVersion: rawMeta.generalFeedbackByVersion,
  };
}

export function getArticleDetail(
  workspaceDir: string,
  articleId: string,
  activeAiJobs: ArticleDetail['activeAiJobs'] = [],
): ArticleDetail {
  const validId = validateArticleId(articleId);
  const loc = resolveArticleLocation(workspaceDir, validId);

  if (loc.isLegacy && loc.legacyFilePath) {
    const legacy = readLegacyArticle(workspaceDir, loc.name);
    if (!legacy) {
      throw new Error(`Legacy article could not be read: ${articleId}`);
    }
    const info = safeReadText(loc.legacyFilePath);
    const wc = countWords(info.content);
    const files: StageFilePayload[] = [
      {
        file: '02-draft.md',
        label: labelForStageFile('02-draft.md'),
        path: loc.legacyFilePath,
        exists: info.exists,
        content: info.content,
        wordCount: wc.total,
        readingMinutes: wc.readingMinutes,
        updatedAt: toIsoTime(info.mtimeMs),
      },
    ];
    return {
      article: legacy.summary,
      files,
      activeAiJobs,
    };
  }

  const folderRes = readFolderArticle(workspaceDir, loc.name);
  if (!folderRes) {
    throw new Error(`Folder is not a valid Article Studio article: ${articleId}`);
  }

  const versionFiles = Array.from(listStage3VersionFilesOnDisk(loc.folderPath).entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, f]) => f);

  const stageFilesOrder = [
    '01-topic.md',
    '02-draft.md',
    '03-review.md',
    '03-polished.md',
    ...versionFiles,
    '04-final.md',
    '04-audit.md',
    ...folderRes.summary.derivativeFiles,
    ...ORDERED_PLATFORM_FILES,
  ];

  const files: StageFilePayload[] = stageFilesOrder.map((fileName) => {
    const filePath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, fileName));
    const info = safeReadText(filePath);
    const wc = countWords(info.content);
    return {
      file: fileName,
      label: labelForStageFile(fileName),
      path: filePath,
      exists: info.exists,
      content: info.content,
      wordCount: wc.total,
      readingMinutes: wc.readingMinutes,
      updatedAt: info.exists ? toIsoTime(info.mtimeMs) : '',
    };
  });

  const stage1Artifacts = loadStage1Artifacts(loc.folderPath, workspaceDir);
  const stage3 = loadStage3State(loc.folderPath);

  return {
    article: folderRes.summary,
    files,
    activeAiJobs,
    stage1Artifacts,
    stage3,
  };
}

export function createArticle(
  workspaceDir: string,
  input: {
    title: string;
    tags?: string[];
    angle?: string;
    audience?: string;
    topicNotes?: string;
  },
): ArticleDetail {
  if (!workspaceDir || !existsSync(workspaceDir)) {
    throw new Error('Obsidian workspace folder is not configured or does not exist.');
  }

  const title = input.title.trim();
  if (!title) {
    throw new Error('Article title is required.');
  }

  const datePrefix = formatLocalDate();
  const baseSlug = slugifyTitle(title);
  let folderName = `${datePrefix}-${baseSlug}`;
  let suffix = 2;
  while (existsSync(join(workspaceDir, folderName))) {
    folderName = `${datePrefix}-${baseSlug}-${suffix++}`;
  }

  const folderPath = assertInsideWorkspace(workspaceDir, join(workspaceDir, folderName));
  mkdirSync(folderPath, { recursive: true });

  const nowIso = new Date().toISOString();
  const tags = normalizeTagList(input.tags ?? []);
  const angle = (input.angle ?? '').trim();
  const audience = (input.audience ?? '').trim();
  const notes = (input.topicNotes ?? '').trim();

  const sections: string[] = [];
  if (angle) sections.push(`## 核心观点\n${angle}`);
  if (audience) sections.push(`## 目标读者\n${audience}`);
  if (notes) sections.push(notes);
  const topicBody = sections.length > 0 ? `${sections.join('\n\n')}\n` : '';

  const topicContent = serializeFrontmatter(
    {
      title,
      status: 'topic',
      created: nowIso,
      updated: nowIso,
      tags,
      angle,
      audience,
      summary: '',
    },
    topicBody,
  );

  writeFileSync(join(folderPath, '01-topic.md'), topicContent, 'utf8');
  writeFileSync(join(folderPath, '02-draft.md'), '', 'utf8');

  return getArticleDetail(workspaceDir, folderName);
}

function updateTopicFrontmatter(
  topicPath: string,
  patch: ArticleMetadataPatch,
  touchUpdated = true,
): void {
  const existing = safeReadText(topicPath);
  const parsed = existing.exists
    ? parseFrontmatter(existing.content)
    : { data: {}, body: '', hasFrontmatter: false };

  const nextData: Record<string, unknown> = { ...parsed.data };
  if (patch.title !== undefined) {
    nextData.title = patch.title.trim() || 'Untitled';
  }
  if (patch.status !== undefined) {
    nextData.status = normalizeStatus(patch.status, 'topic');
  }
  if (patch.tags !== undefined) {
    nextData.tags = normalizeTagList(patch.tags);
  }
  if (patch.angle !== undefined) {
    nextData.angle = patch.angle.trim();
  }
  if (patch.audience !== undefined) {
    nextData.audience = patch.audience.trim();
  }
  if (patch.summary !== undefined) {
    nextData.summary = patch.summary.trim();
  }
  if (!nextData.created) {
    nextData.created = new Date().toISOString();
  }
  if (touchUpdated) {
    nextData.updated = new Date().toISOString();
  }

  const nextContent = serializeFrontmatter(nextData, parsed.body);
  writeFileSync(topicPath, nextContent, 'utf8');
}

export function readStageFile(
  workspaceDir: string,
  articleId: string,
  file: string,
): StageFilePayload {
  if (!isValidStageFileName(file)) {
    throw new Error(`Invalid stage file name: ${file}`);
  }
  const loc = resolveArticleLocation(workspaceDir, articleId);

  if (loc.isLegacy && loc.legacyFilePath) {
    if (file !== '02-draft.md') {
      throw new Error(
        `Legacy single-file article "${loc.name}" only supports reading 02-draft.md. Upgrade it to a 4-stage folder first.`,
      );
    }
    const info = safeReadText(loc.legacyFilePath);
    const wc = countWords(info.content);
    return {
      file: '02-draft.md',
      label: labelForStageFile('02-draft.md'),
      path: loc.legacyFilePath,
      exists: info.exists,
      content: info.content,
      wordCount: wc.total,
      readingMinutes: wc.readingMinutes,
      updatedAt: toIsoTime(info.mtimeMs),
    };
  }

  const targetPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, file));
  const info = safeReadText(targetPath);
  const wc = countWords(info.content);
  return {
    file,
    label: labelForStageFile(file),
    path: targetPath,
    exists: info.exists,
    content: info.content,
    wordCount: wc.total,
    readingMinutes: wc.readingMinutes,
    updatedAt: info.exists ? toIsoTime(info.mtimeMs) : '',
  };
}

export function saveStageFile(
  workspaceDir: string,
  articleId: string,
  file: string,
  content: string,
  metadata?: ArticleMetadataPatch,
): ArticleDetail {
  if (!isValidStageFileName(file)) {
    throw new Error(`Invalid stage file name: ${file}`);
  }
  const loc = resolveArticleLocation(workspaceDir, articleId);

  if (loc.isLegacy && loc.legacyFilePath) {
    if (file !== '02-draft.md') {
      throw new Error(
        `Legacy single-file article "${loc.name}" must be upgraded to a staged folder before writing ${file}.`,
      );
    }
    let nextContent = content;
    if (metadata) {
      const parsed = parseFrontmatter(content);
      const nextData: Record<string, unknown> = { ...parsed.data };
      if (metadata.title !== undefined) nextData.title = metadata.title.trim();
      if (metadata.status !== undefined) nextData.status = normalizeStatus(metadata.status);
      if (metadata.tags !== undefined) nextData.tags = normalizeTagList(metadata.tags);
      if (metadata.angle !== undefined) nextData.angle = metadata.angle.trim();
      if (metadata.audience !== undefined) nextData.audience = metadata.audience.trim();
      if (metadata.summary !== undefined) nextData.summary = metadata.summary.trim();
      nextData.updated = new Date().toISOString();
      nextContent = serializeFrontmatter(nextData, parsed.body);
    }
    writeFileSync(loc.legacyFilePath, nextContent, 'utf8');
    return getArticleDetail(workspaceDir, articleId);
  }

  const targetPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, file));
  const topicPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '01-topic.md'));

  writeFileSync(targetPath, content, 'utf8');

  const versionMatch = file.match(STAGE3_VERSION_FILE_RE);
  if (versionMatch) {
    const ver = Number.parseInt(versionMatch[1], 10);
    // Mirror latest generated revision to 03-polished.md so overview/Obsidian/Stage 04 stay in sync
    const polishedPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '03-polished.md'));
    writeFileSync(polishedPath, content, 'utf8');

    const rawMeta = readRawStage3Meta(loc.folderPath);
    const existingIdx = rawMeta.versions.findIndex((v) => v.version === ver);
    const wcTotal = countWords(content).total;
    if (existingIdx >= 0) {
      rawMeta.versions[existingIdx] = {
        ...rawMeta.versions[existingIdx],
        file,
        wordCount: wcTotal,
      };
    } else {
      rawMeta.versions.push({
        version: ver,
        file,
        parentVersion: ver > 1 ? ver - 1 : null,
        generalFeedback: '',
        annotationsUsedCount: 0,
        createdAt: new Date().toISOString(),
        wordCount: wcTotal,
      });
    }
    rawMeta.activeVersion = ver;
    writeRawStage3Meta(loc.folderPath, rawMeta);
  }

  const artifactMatch = file.match(STAGE1_ARTIFACT_FILE_RE);
  if (artifactMatch) {
    const seq = Number.parseInt(artifactMatch[1], 10);
    const kind = parseStage1ArtifactKind(artifactMatch[2]);
    const rawMeta = readRawStage1Meta(loc.folderPath);
    if (!rawMeta.artifacts.some((a) => a.file === file)) {
      const rawTopic = existsSync(topicPath) ? readFileSync(topicPath, 'utf8') : '';
      const seqStr = String(seq).padStart(2, '0');
      rawMeta.artifacts.push({
        id: `artifact-${seqStr}-${kind}`,
        seq,
        kind,
        title: defaultStage1ArtifactTitle(kind),
        file,
        sourceTopicSnapshot: parseFrontmatter(rawTopic).body.trim(),
        model: '',
        createdAt: new Date().toISOString(),
      });
      writeRawStage1Meta(loc.folderPath, rawMeta);
    }
  }

  if (file === '01-topic.md') {
    if (metadata) {
      updateTopicFrontmatter(topicPath, metadata, true);
    }
  } else {
    // Bump updated timestamp (and optional metadata) in 01-topic.md
    if (existsSync(topicPath) || metadata) {
      updateTopicFrontmatter(topicPath, metadata ?? {}, true);
    }
  }

  // If status wasn't explicitly locked to published, advance status gently when saving 02, 03, or 04
  if (!metadata?.status && existsSync(topicPath)) {
    const parsedTopic = parseFrontmatter(readFileSync(topicPath, 'utf8'));
    const curStatus = normalizeStatus(parsedTopic.data.status, 'topic');
    if (curStatus !== 'published') {
      if (file === '04-final.md' && content.trim().length > 0 && curStatus !== 'final') {
        updateTopicFrontmatter(topicPath, { status: 'final' }, false);
      } else if (
        (file === '03-polished.md' || Boolean(versionMatch)) &&
        content.trim().length > 0 &&
        curStatus !== 'polished' &&
        curStatus !== 'final'
      ) {
        updateTopicFrontmatter(topicPath, { status: 'polished' }, false);
      } else if (
        file === '03-review.md' &&
        content.trim().length > 0 &&
        (curStatus === 'topic' || curStatus === 'draft')
      ) {
        updateTopicFrontmatter(topicPath, { status: 'reviewing' }, false);
      } else if (file === '02-draft.md' && content.trim().length > 0 && curStatus === 'topic') {
        updateTopicFrontmatter(topicPath, { status: 'draft' }, false);
      }
    }
  }

  return getArticleDetail(workspaceDir, articleId);
}

export function saveStage3Feedback(
  workspaceDir: string,
  articleId: string,
  patch: {
    activeVersion?: number;
    version?: number;
    annotations?: Stage3Annotation[];
    generalFeedback?: string;
  },
): ArticleDetail {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before saving Stage 03 feedback.');
  }

  const state = loadStage3State(loc.folderPath);
  const rawMeta = readRawStage3Meta(loc.folderPath);
  const nextMeta = {
    activeVersion: patch.activeVersion !== undefined ? patch.activeVersion : state.activeVersion,
    versions: rawMeta.versions.length > 0 ? rawMeta.versions : state.versions,
    annotationsByVersion: { ...state.annotationsByVersion },
    generalFeedbackByVersion: { ...state.generalFeedbackByVersion },
  };

  if (patch.version !== undefined) {
    const key = String(patch.version);
    if (patch.annotations !== undefined) {
      nextMeta.annotationsByVersion[key] = patch.annotations;
    }
    if (patch.generalFeedback !== undefined) {
      nextMeta.generalFeedbackByVersion[key] = patch.generalFeedback;
    }
  }

  writeRawStage3Meta(loc.folderPath, nextMeta);
  return getArticleDetail(workspaceDir, articleId);
}

export function resolveStage3SourceFile(folderPath: string, sourceVersion: number): string {
  if (sourceVersion <= 0) return '02-draft.md';
  const versionedFile = `03-polished-v${sourceVersion}.md`;
  if (existsSync(join(folderPath, versionedFile))) {
    return versionedFile;
  }
  if (sourceVersion === 1 && existsSync(join(folderPath, '03-polished.md'))) {
    return '03-polished.md';
  }
  return '02-draft.md';
}

function projectMarkdownToPlain(markdown: string): string {
  return parseFrontmatter(markdown)
    .body.replace(/^```[^\n]*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1');
}

function computeQuoteContext(
  plainText: string,
  quote: string,
): { prefix: string; suffix: string } {
  const idx = plainText.indexOf(quote);
  if (idx < 0) return { prefix: '', suffix: '' };
  return {
    prefix: plainText.slice(Math.max(0, idx - 32), idx),
    suffix: plainText.slice(idx + quote.length, idx + quote.length + 32),
  };
}

export function writeStage3Diagnosis(
  workspaceDir: string,
  articleId: string,
  input: {
    version: number;
    annotations: Array<{
      quote: string;
      comment: string;
      category?: Stage3AnnotationCategory;
    }>;
    generalFeedback?: string;
    replaceExisting?: boolean;
  },
): { detail: ArticleDetail; addedCount: number } {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before writing Stage 03 diagnosis.');
  }

  const sourceFile = resolveStage3SourceFile(loc.folderPath, input.version);
  const sourcePath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, sourceFile));
  const rawSource = existsSync(sourcePath) ? readFileSync(sourcePath, 'utf8') : '';
  const plainSource = projectMarkdownToPlain(rawSource);

  const nowIso = new Date().toISOString();
  const validCategories = new Set<Stage3AnnotationCategory>([
    'fluff',
    'structure',
    'logic',
    'specificity',
    'slop',
  ]);

  const aiAnnotations: Stage3Annotation[] = [];
  input.annotations.forEach((item, idx) => {
    const quote = item.quote.trim();
    const comment = item.comment.trim();
    if (!quote || !comment) return;
    const ctx = computeQuoteContext(plainSource, quote);
    const category =
      item.category && validCategories.has(item.category) ? item.category : undefined;
    aiAnnotations.push({
      id: `ai_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      version: input.version,
      quote,
      prefix: ctx.prefix,
      suffix: ctx.suffix,
      blockIndex: 0,
      comment,
      author: 'ai',
      ...(category ? { category } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });

  const state = loadStage3State(loc.folderPath);
  const rawMeta = readRawStage3Meta(loc.folderPath);
  const key = String(input.version);
  const existingForVersion = state.annotationsByVersion[key] ?? [];
  const nextForVersion = input.replaceExisting
    ? aiAnnotations
    : [...existingForVersion.filter((a) => a.author !== 'ai'), ...aiAnnotations];

  const nextGeneralFeedbackByVersion = { ...state.generalFeedbackByVersion };
  const trimmedFeedback = input.generalFeedback?.trim();
  if (
    trimmedFeedback &&
    (input.replaceExisting || !nextGeneralFeedbackByVersion[key]?.trim())
  ) {
    nextGeneralFeedbackByVersion[key] = trimmedFeedback;
  }

  writeRawStage3Meta(loc.folderPath, {
    activeVersion: input.version,
    versions: rawMeta.versions.length > 0 ? rawMeta.versions : state.versions,
    annotationsByVersion: {
      ...state.annotationsByVersion,
      [key]: nextForVersion,
    },
    generalFeedbackByVersion: nextGeneralFeedbackByVersion,
  });

  return {
    detail: getArticleDetail(workspaceDir, articleId),
    addedCount: aiAnnotations.length,
  };
}

export function prepareStage3Revision(
  workspaceDir: string,
  articleId: string,
  input: {
    sourceVersion: number;
    generalFeedback: string;
    annotations: Stage3Annotation[];
  },
): {
  sourceFile: string;
  targetVersion: number;
  targetFile: string;
  detail: ArticleDetail;
} {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before generating Stage 03 revisions.');
  }

  const currentState = loadStage3State(loc.folderPath);
  const rawMeta = readRawStage3Meta(loc.folderPath);
  const versionsList: Stage3VersionMeta[] = [];
  const mergedByVer = new Map<number, Stage3VersionMeta>();
  for (const v of rawMeta.versions) mergedByVer.set(v.version, v);
  for (const v of currentState.versions) mergedByVer.set(v.version, v);

  // Snapshot existing 03-polished.md -> 03-polished-v1.md before creating v2+
  if (input.sourceVersion === 1) {
    const v1Path = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '03-polished-v1.md'));
    const legacyPolishedPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '03-polished.md'));
    if (!existsSync(v1Path) && existsSync(legacyPolishedPath)) {
      const legacyText = readFileSync(legacyPolishedPath, 'utf8');
      writeFileSync(v1Path, legacyText, 'utf8');
    }
    const existingV1 = mergedByVer.get(1);
    if (existingV1) {
      mergedByVer.set(1, { ...existingV1, file: '03-polished-v1.md' });
    }
  }

  let sourceFile = '02-draft.md';
  if (input.sourceVersion > 0) {
    const vMeta = mergedByVer.get(input.sourceVersion);
    sourceFile = vMeta?.file || `03-polished-v${input.sourceVersion}.md`;
    const srcPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, sourceFile));
    if (!existsSync(srcPath)) {
      throw new Error(`Source version file not found: ${sourceFile}`);
    }
  } else {
    const draftPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '02-draft.md'));
    if (!existsSync(draftPath) || !readFileSync(draftPath, 'utf8').trim()) {
      throw new Error('02-draft.md is empty; complete the human draft before running Stage 03.');
    }
  }

  const diskVersions = Array.from(listStage3VersionFilesOnDisk(loc.folderPath).keys());
  const maxExisting = Math.max(
    0,
    ...diskVersions,
    ...currentState.versions.map((v) => v.version),
  );
  const targetVersion = maxExisting + 1;
  const targetFile = `03-polished-v${targetVersion}.md`;

  const annotationsByVersion = {
    ...currentState.annotationsByVersion,
    [String(input.sourceVersion)]: input.annotations,
  };
  const generalFeedbackByVersion = {
    ...currentState.generalFeedbackByVersion,
    [String(input.sourceVersion)]: input.generalFeedback,
  };

  mergedByVer.set(targetVersion, {
    version: targetVersion,
    file: targetFile,
    parentVersion: input.sourceVersion === 0 ? null : input.sourceVersion,
    generalFeedback: input.generalFeedback,
    annotationsUsedCount: input.annotations.length,
    createdAt: new Date().toISOString(),
    wordCount: 0,
  });

  for (const v of Array.from(mergedByVer.values()).sort((a, b) => a.version - b.version)) {
    versionsList.push(v);
  }

  writeRawStage3Meta(loc.folderPath, {
    activeVersion: currentState.activeVersion,
    versions: versionsList,
    annotationsByVersion,
    generalFeedbackByVersion,
  });

  return {
    sourceFile,
    targetVersion,
    targetFile,
    detail: getArticleDetail(workspaceDir, articleId),
  };
}

export function createDerivativeFile(
  workspaceDir: string,
  articleId: string,
  rawSlug: string,
  initialContent = '',
): { detail: ArticleDetail; file: string } {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before creating derivatives.');
  }

  const slug = sanitizeDerivativeSlug(rawSlug);
  const fileName = `05-${slug}.md`;
  const targetPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, fileName));
  if (existsSync(targetPath)) {
    throw new Error(`Derivative file already exists: ${fileName}`);
  }

  writeFileSync(targetPath, initialContent, 'utf8');
  const topicPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, '01-topic.md'));
  if (existsSync(topicPath)) {
    updateTopicFrontmatter(topicPath, {}, true);
  }

  return {
    detail: getArticleDetail(workspaceDir, articleId),
    file: fileName,
  };
}

export function promoteStage3ToFinal(
  workspaceDir: string,
  articleId: string,
  sourceVersion: number,
): ArticleDetail {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before setting Stage 04 final.');
  }

  let sourceFile = '02-draft.md';
  if (sourceVersion > 0) {
    const state = loadStage3State(loc.folderPath);
    const matched = state.versions.find((v) => v.version === sourceVersion);
    sourceFile = matched?.file || `03-polished-v${sourceVersion}.md`;
    if (!existsSync(join(loc.folderPath, sourceFile))) {
      sourceFile = '03-polished.md';
    }
  }

  const sourcePath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, sourceFile));
  if (!existsSync(sourcePath)) {
    throw new Error(`Source file not found: ${sourceFile}`);
  }
  const content = readFileSync(sourcePath, 'utf8');
  if (!content.trim()) {
    throw new Error(`Source file ${sourceFile} is empty.`);
  }

  return saveStageFile(workspaceDir, articleId, '04-final.md', content);
}

export function syncMarkdownOutputDirect(
  workspaceDir: string,
  articleId: string,
  sourceFile: string,
): ArticleDetail {
  if (!isValidStageFileName(sourceFile)) {
    throw new Error(`Invalid source file name: ${sourceFile}`);
  }
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Upgrade the legacy .md article to a staged folder before generating Stage 06 outputs.');
  }

  const sourcePath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, sourceFile));
  if (!existsSync(sourcePath)) {
    throw new Error(`Source file not found: ${sourceFile}`);
  }
  const raw = readFileSync(sourcePath, 'utf8');
  const cleanBody = parseFrontmatter(raw).body.replace(/^\r?\n+/, '');
  if (!cleanBody.trim()) {
    throw new Error(`Source file ${sourceFile} is empty.`);
  }

  return saveStageFile(workspaceDir, articleId, '06-markdown.md', cleanBody);
}

function moveToTrash(workspaceDir: string, sourcePath: string, label: string): string {
  const trashDir = assertInsideWorkspace(workspaceDir, join(workspaceDir, '.trash'));
  mkdirSync(trashDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const targetPath = assertInsideWorkspace(workspaceDir, join(trashDir, `${stamp}-${label}`));
  renameSync(sourcePath, targetPath);
  return targetPath;
}

export function deleteDerivativeFile(
  workspaceDir: string,
  articleId: string,
  file: string,
): ArticleDetail {
  if (!DERIVATIVE_FILE_RE.test(file)) {
    throw new Error(`Only 05-*.md derivative files can be deleted individually (got ${file}).`);
  }
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy) {
    throw new Error('Legacy articles do not contain derivative files.');
  }
  const targetPath = assertInsideWorkspace(workspaceDir, join(loc.folderPath, file));
  if (!existsSync(targetPath)) {
    throw new Error(`Derivative file not found: ${file}`);
  }
  moveToTrash(workspaceDir, targetPath, `${loc.name}-${file}`);
  return getArticleDetail(workspaceDir, articleId);
}

export function deleteArticle(workspaceDir: string, articleId: string): void {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (loc.isLegacy && loc.legacyFilePath) {
    moveToTrash(workspaceDir, loc.legacyFilePath, loc.name);
    return;
  }
  moveToTrash(workspaceDir, loc.folderPath, loc.name);
}

export function upgradeLegacyArticle(
  workspaceDir: string,
  articleId: string,
): ArticleDetail {
  const loc = resolveArticleLocation(workspaceDir, articleId);
  if (!loc.isLegacy || !loc.legacyFilePath) {
    return getArticleDetail(workspaceDir, articleId);
  }

  const rawContent = readFileSync(loc.legacyFilePath, 'utf8');
  const st = statSync(loc.legacyFilePath);
  const parsed = parseFrontmatter(rawContent);
  const fm = parsed.data;
  const baseName = loc.name.replace(/\.md$/i, '');
  const title =
    (typeof fm.title === 'string' && fm.title.trim()) ||
    extractBodyHeading(rawContent) ||
    baseName;

  const createdIso = parseDateValue(
    fm.created,
    toIsoTime(st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs),
  );
  const updatedIso = parseDateValue(fm.updated, toIsoTime(st.mtimeMs));
  const datePrefix = formatLocalDate(new Date(createdIso));
  const baseSlug = slugifyTitle(title);

  let folderName = `${datePrefix}-${baseSlug}`;
  let suffix = 2;
  while (existsSync(join(workspaceDir, folderName))) {
    folderName = `${datePrefix}-${baseSlug}-${suffix++}`;
  }

  const folderPath = assertInsideWorkspace(workspaceDir, join(workspaceDir, folderName));
  mkdirSync(folderPath, { recursive: true });

  const topicContent = serializeFrontmatter(
    {
      ...fm,
      title,
      status: parsed.body.trim().length > 0 ? normalizeStatus(fm.status, 'draft') : 'topic',
      created: createdIso,
      updated: updatedIso,
      tags: normalizeTagList(fm.tags),
      angle: typeof fm.angle === 'string' ? fm.angle.trim() : '',
      audience: typeof fm.audience === 'string' ? fm.audience.trim() : '',
      summary: typeof fm.summary === 'string' ? fm.summary.trim() : '',
    },
    `# ${title}\n\n## 选题说明\n- 从原有文档 \`${loc.name}\` 升级为四阶段写作目录。\n`,
  );

  writeFileSync(join(folderPath, '01-topic.md'), topicContent, 'utf8');
  writeFileSync(join(folderPath, '02-draft.md'), parsed.body.replace(/^\r?\n/, ''), 'utf8');

  // Safely archive original standalone .md into .trash
  moveToTrash(workspaceDir, loc.legacyFilePath, `upgraded-${loc.name}`);

  return getArticleDetail(workspaceDir, folderName);
}

export async function pickWorkspaceDirMac(): Promise<{ cancelled: boolean; path?: string }> {
  try {
    const { stdout } = await execFileAsync('osascript', [
      '-e',
      'POSIX path of (choose folder with prompt "Select Obsidian Folder for Article Studio")',
    ]);
    const picked = stdout.trim().replace(/\/+$/, '');
    if (!picked) return { cancelled: true };
    return { cancelled: false, path: picked };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('-128') || msg.toLowerCase().includes('cancel')) {
      return { cancelled: true };
    }
    throw new Error(`Failed to open macOS folder picker: ${msg}`);
  }
}

export async function openInObsidian(
  workspaceDir: string,
  targetPath: string,
  revealInFinder = false,
): Promise<{ opened: boolean; targetPath: string }> {
  const safePath = assertInsideWorkspace(workspaceDir, targetPath);
  if (!existsSync(safePath)) {
    throw new Error(`Target path does not exist: ${safePath}`);
  }

  if (revealInFinder) {
    await execFileAsync('open', ['-R', safePath]);
    return { opened: true, targetPath: safePath };
  }

  const uri = `obsidian://open?path=${encodeURIComponent(safePath)}`;
  await execFileAsync('open', [uri]);
  return { opened: true, targetPath: safePath };
}
