#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  buildDerivativePrompt,
  buildFinalSlopAuditPrompt,
  buildPlatformOutputPrompt,
  buildStage3DiagnosisPrompt,
  buildStage3Prompt,
  buildStage3RevisionPrompt,
  buildTopicHelperPrompt,
  dispatchConversation,
  pollConversation,
} from './antigravity.js';
import {
  buildOverviewStats,
  createArticle,
  createDerivativeFile,
  deleteArticle,
  deleteDerivativeFile,
  deleteStage1Artifact,
  detectObsidianVaults,
  getArticleDetail,
  matchesStageFilter,
  openInObsidian,
  pickWorkspaceDirMac,
  PLATFORM_FILES,
  prepareStage1Artifact,
  prepareStage3Revision,
  promoteStage3ToFinal,
  readStageFile,
  resolveStage3SourceFile,
  saveStage3Feedback,
  saveStageFile,
  scanWorkspace,
  syncMarkdownOutputDirect,
  upgradeLegacyArticle,
  writeStage3Diagnosis,
} from './obsidian.js';
import {
  defaultDataDir,
  defaultWorkspaceDir,
  ensureDir,
  listJobs,
  loadConfig,
  readLsEnv,
  resolveWorkspaceDir,
  saveConfig,
  upsertAiJob,
} from './storage.js';
import type {
  AiActionType,
  AiJobRecord,
  PlatformId,
  Stage1ArtifactKind,
  Stage3RevisionMode,
  StageId,
  StudioOverviewPayload,
} from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://article-studio/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

interface CliArgs {
  dataDir: string;
  htmlPath: string;
  pluginRoot: string;
}

function parseCliArgs(argv: readonly string[]): CliArgs {
  let dataDir = process.env.PLUGIN_DATA || defaultDataDir();
  let htmlPath =
    process.env.ARTICLE_STUDIO_APP_HTML ||
    join(__dirname, '..', '..', 'web', 'dist', 'app.html');
  let pluginRoot =
    process.env.ARTICLE_STUDIO_PLUGIN_ROOT || join(__dirname, '..', '..');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length).trim();
      if (val) dataDir = val;
    } else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i];
    } else if (arg.startsWith('--html=')) {
      const val = arg.slice('--html='.length).trim();
      if (val) htmlPath = val;
    } else if (arg === '--html' && argv[i + 1]) {
      htmlPath = argv[++i];
    } else if (arg.startsWith('--plugin-root=')) {
      const val = arg.slice('--plugin-root='.length).trim();
      if (val) pluginRoot = val;
    } else if (arg === '--plugin-root' && argv[i + 1]) {
      pluginRoot = argv[++i];
    }
  }

  return { dataDir, htmlPath, pluginRoot };
}

function readPluginVersion(pluginRoot: string): string {
  try {
    const raw = JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8')) as {
      version?: unknown;
    };
    if (typeof raw.version === 'string' && raw.version.trim()) {
      return raw.version.trim();
    }
  } catch {
    // fallback
  }
  return '0.1.0';
}

function loadAppHtml(htmlPath: string): string {
  if (!existsSync(htmlPath)) {
    return `<!doctype html><html><body style="font-family:system-ui;padding:24px"><h3>Article Studio UI bundle missing</h3><p>Expected HTML at: <code>${htmlPath}</code></p><p>Run <code>npm run build:web</code> inside the plugin directory.</p></body></html>`;
  }
  return readFileSync(htmlPath, 'utf8');
}

function okResult(text: string, structuredContent?: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text }],
    ...(structuredContent !== undefined ? { structuredContent } : {}),
  };
}

function errResult(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

function resolveUserPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === '~') return homedir();
  if (trimmed.startsWith('~/')) return join(homedir(), trimmed.slice(2));
  return resolve(trimmed);
}

function buildOverviewPayload(
  dataDir: string,
  initialTarget?: StudioOverviewPayload['initialTarget'],
): StudioOverviewPayload {
  const config = loadConfig(dataDir);
  const { workspaceDir, defaultWorkspaceDir: defaultWs, isDefaultWorkspace } =
    resolveWorkspaceDir(dataDir);
  const workspaceExists = Boolean(
    workspaceDir &&
      existsSync(workspaceDir) &&
      statSync(workspaceDir).isDirectory(),
  );
  const { articles, activityMap } = workspaceExists
    ? scanWorkspace(workspaceDir)
    : { articles: [], activityMap: new Map() };
  const stats = buildOverviewStats(articles, activityMap);
  const detectedVaults = detectObsidianVaults();
  const activeJobs = listJobs(dataDir).filter((j) => j.status === 'running');

  return {
    workspaceDir,
    workspaceExists,
    defaultWorkspaceDir: defaultWs,
    isDefaultWorkspace,
    defaultModel: config.defaultModel,
    stats,
    articles,
    detectedVaults,
    activeJobs,
    ...(initialTarget ? { initialTarget } : {}),
  };
}

function formatOverviewText(payload: StudioOverviewPayload): string {
  if (!payload.workspaceExists) {
    return `Configured workspace folder does not exist: ${payload.workspaceDir}`;
  }
  const { stats, articles } = payload;
  const scopeLabel = payload.isDefaultWorkspace
    ? `local plugin storage: ${payload.workspaceDir}`
    : payload.workspaceDir;
  const lines = [
    `Article Studio (${scopeLabel}) — ${stats.totalArticles} article(s), ${stats.totalWords} words total (~${stats.totalReadingMinutes} min read), ${stats.totalDerivatives} derivative(s), ${stats.totalOutputs} output(s).`,
  ];
  for (const a of articles.slice(0, 15)) {
    const flags = [
      a.stages.topic ? '01' : '--',
      a.stages.draft ? '02' : '--',
      a.stages.polished ? '03' : '--',
      a.stages.final ? '04' : '--',
      a.stages.derivativesCount > 0 ? `05(${a.stages.derivativesCount})` : '--',
      a.stages.outputsCount > 0 ? `06(${a.stages.outputsCount})` : '--',
    ].join('/');
    lines.push(
      `- [${a.id}] ${a.title} | ${a.primaryWordCount} words | ${a.status} | stages: ${flags} | updated: ${a.updatedAt}`,
    );
  }
  if (articles.length > 15) {
    lines.push(`... and ${articles.length - 15} more article(s).`);
  }
  return lines.join('\n');
}

function requireWorkspaceDir(dataDir: string): string {
  const { workspaceDir } = resolveWorkspaceDir(dataDir);
  if (!existsSync(workspaceDir) || !statSync(workspaceDir).isDirectory()) {
    throw new Error(`Configured workspace folder does not exist: ${workspaceDir}`);
  }
  return workspaceDir;
}

const { dataDir, htmlPath, pluginRoot } = parseCliArgs(process.argv.slice(2));
ensureDir(dataDir);
const pluginVersion = readPluginVersion(pluginRoot);

const server = new McpServer({
  name: 'article-studio',
  version: pluginVersion,
});

// UI resource served fresh on each open (mime: text/html;profile=mcp-app)
server.registerResource(
  'article-studio-app',
  APP_URI,
  {
    title: 'Article Studio',
    description:
      'Markdown-first 6-stage writing studio with local plugin storage and optional Obsidian Vault support',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: APP_MIME,
        text: loadAppHtml(htmlPath),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  }),
);

// 1. Primary UI Entrypoint (Model + App)
server.registerTool(
  'open_article_studio',
  {
    title: 'Article Studio',
    description:
      'Open the Article Studio writing workbench (Overview dashboard or a specific article stage in Obsidian Markdown workspace).',
    inputSchema: {
      article_id: z
        .string()
        .optional()
        .describe('Optional article ID (folder name) to open directly in the workbench.'),
      stage: z
        .enum(['01', '02', '03', '04', '05', '06'])
        .optional()
        .describe(
          'Optional initial stage tab (01 topic, 02 draft, 03 AI review, 04 final, 05 derivatives, 06 platform outputs).',
        ),
      view: z
        .enum(['overview', 'workbench'])
        .optional()
        .describe('Optional initial view: overview dashboard or article workbench.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'global', title: 'Article Studio' },
          { type: 'aux_pane', title: 'Article Studio' },
        ],
      },
    },
  },
  async (args) => {
    const initialTarget: StudioOverviewPayload['initialTarget'] =
      args.article_id || args.stage || args.view
        ? {
            articleId: args.article_id?.trim() || undefined,
            stage: args.stage as StageId | undefined,
            view: args.view ?? (args.article_id ? 'workbench' : 'overview'),
          }
        : undefined;

    const payload = buildOverviewPayload(dataDir, initialTarget);
    return okResult(formatOverviewText(payload), payload as unknown as Record<string, unknown>);
  },
);

// 2. Model + App: list articles
server.registerTool(
  'list_articles',
  {
    title: 'List Articles',
    description: 'List articles in the configured Obsidian Article Studio folder with word counts and stage status.',
    inputSchema: {
      stage: z
        .enum(['all', 'topic', 'draft', 'polished', 'final', 'derivatives', 'outputs', 'published'])
        .optional()
        .describe('Optional stage filter.'),
      query: z
        .string()
        .optional()
        .describe('Optional search query matching title, tags, or folder name.'),
    },
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const { articles } = scanWorkspace(workspaceDir);
      const q = args.query?.trim().toLowerCase() || '';
      const filtered = articles.filter((a) => {
        if (!matchesStageFilter(a, args.stage)) return false;
        if (!q) return true;
        return (
          a.title.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q) ||
          a.tags.some((t) => t.toLowerCase().includes(q))
        );
      });

      const summaryLines = filtered.map(
        (a) =>
          `- [${a.id}] ${a.title} | status: ${a.status} | ${a.primaryWordCount} words | updated: ${a.updatedAt}`,
      );
      return okResult(
        filtered.length
          ? `Found ${filtered.length} article(s):\n${summaryLines.join('\n')}`
          : 'No matching articles found.',
        { workspaceDir, articles: filtered },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 3. Model + App: read article stage
server.registerTool(
  'read_article_stage',
  {
    title: 'Read Article Stage',
    description:
      'Read the Markdown content of a specific stage file (01-topic.md, 02-draft.md, 03-review.md, 03-polished.md, or 04-*.md) for an article.',
    inputSchema: {
      article_id: z.string().describe('Article ID (folder name or legacy:<filename>).'),
      file: z
        .string()
        .describe('Stage filename: 01-topic.md, 02-draft.md, 03-review.md, 03-polished.md, or 04-*.md'),
    },
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const stageFile = readStageFile(workspaceDir, args.article_id, args.file);
      return okResult(
        stageFile.exists
          ? `# ${stageFile.file} (${stageFile.wordCount} words)\nPath: ${stageFile.path}\n\n${stageFile.content}`
          : `${stageFile.file} does not exist yet at ${stageFile.path}.`,
        { stageFile },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 4. Model + App: write article stage (protects non-empty 02-draft.md)
server.registerTool(
  'write_article_stage',
  {
    title: 'Write Article Stage',
    description:
      'Write Markdown content to a stage file (01-topic.md, 03-review.md, 03-polished.md, 04-*.md). Writing to a non-empty 02-draft.md is blocked unless allow_overwrite_draft is true.',
    inputSchema: {
      article_id: z.string().describe('Article ID (folder name).'),
      file: z.string().describe('Target stage filename (e.g. 03-review.md, 03-polished.md, 04-en.md).'),
      content: z.string().describe('Full Markdown content to write.'),
      allow_overwrite_draft: z
        .boolean()
        .optional()
        .describe('Must be true to overwrite a non-empty 02-draft.md human draft.'),
    },
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      if (args.file === '02-draft.md' && !args.allow_overwrite_draft) {
        const existing = readStageFile(workspaceDir, args.article_id, '02-draft.md');
        if (existing.exists && existing.content.trim().length > 0) {
          return errResult(
            'Refusing to overwrite non-empty human draft (02-draft.md). Write to 03-polished.md instead, or pass allow_overwrite_draft: true if the user explicitly requested editing 02-draft.md.',
          );
        }
      }
      const detail = saveStageFile(workspaceDir, args.article_id, args.file, args.content);
      const saved = detail.files.find((f) => f.file === args.file);
      return okResult(
        `Saved ${args.file} for "${detail.article.title}" (${saved?.wordCount ?? 0} words).`,
        { detail },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// 5. Model + App: write Stage 03 adversarial diagnosis annotations directly
server.registerTool(
  'write_stage3_diagnosis',
  {
    title: 'Write Stage 3 Diagnosis Annotations',
    description:
      'Write adversarial editorial diagnosis annotations directly onto a Stage 03 version (or Stage 02 draft baseline version 0) without modifying the article text.',
    inputSchema: {
      article_id: z.string().describe('Article ID (folder name).'),
      version: z.number().describe('Target Stage 03 version number being annotated (use 0 for 02-draft.md baseline).'),
      annotations: z.array(
        z.object({
          quote: z.string().describe('Exact verbatim quote copied from the article text.'),
          comment: z.string().describe('Direct editorial diagnosis and actionable question/suggestion.'),
          category: z.enum(['fluff', 'structure', 'logic', 'specificity', 'slop']).optional(),
        }),
      ),
      general_feedback: z.string().optional().describe('Optional top-level structural critique summary.'),
      replace_existing: z.boolean().optional().describe('Replace previous annotations instead of preserving human annotations.'),
    },
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const res = writeStage3Diagnosis(workspaceDir, args.article_id, {
        version: args.version,
        annotations: args.annotations,
        generalFeedback: args.general_feedback,
        replaceExisting: args.replace_existing,
      });
      return okResult(
        `Saved ${res.addedCount} diagnosis annotation(s) on v${args.version} for "${res.detail.article.title}".`,
        { detail: res.detail, addedCount: res.addedCount },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

// --- App-only tools (visibility: ["app"]) ---

const APP_ONLY_META = {
  ui: { visibility: ['app'] as Array<'app' | 'model'> },
};

server.registerTool(
  'app_get_overview',
  {
    title: 'App Get Overview',
    description: 'Internal UI tool: fetch full workspace overview, stats, and article list.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const payload = buildOverviewPayload(dataDir);
    return okResult('Overview loaded.', payload as unknown as Record<string, unknown>);
  },
);

server.registerTool(
  'app_set_workspace',
  {
    title: 'App Set Workspace',
    description:
      'Internal UI tool: configure the article storage directory (default plugin folder, local folder, or Obsidian vault).',
    inputSchema: {
      workspace_dir: z.string(),
      create_if_missing: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const defaultWs = defaultWorkspaceDir(dataDir);
      const rawInput = args.workspace_dir.trim();
      if (!rawInput || resolveUserPath(rawInput) === resolve(defaultWs)) {
        ensureDir(defaultWs);
        saveConfig(dataDir, { workspaceDir: '' });
        const payload = buildOverviewPayload(dataDir);
        return okResult(
          `Workspace set to default plugin directory (${defaultWs})`,
          payload as unknown as Record<string, unknown>,
        );
      }

      const resolved = resolveUserPath(rawInput);
      if (!existsSync(resolved)) {
        if (args.create_if_missing) {
          mkdirSync(resolved, { recursive: true });
        } else {
          return errResult(`Directory does not exist: ${resolved}`);
        }
      } else if (!statSync(resolved).isDirectory()) {
        return errResult(`Path is not a directory: ${resolved}`);
      }
      saveConfig(dataDir, { workspaceDir: resolved });
      const payload = buildOverviewPayload(dataDir);
      return okResult(`Workspace set to ${resolved}`, payload as unknown as Record<string, unknown>);
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

function isObsidianDirPath(targetDir: string): boolean {
  let cur = resolve(targetDir);
  for (;;) {
    if (existsSync(join(cur, '.obsidian'))) return true;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return false;
}

server.registerTool(
  'app_pick_workspace_dir',
  {
    title: 'App Pick Workspace Directory',
    description: 'Internal UI tool: open native macOS folder picker.',
    inputSchema: {
      apply: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const res = await pickWorkspaceDirMac();
      if (res.cancelled || !res.path) {
        return okResult('Folder selection cancelled.', { cancelled: true });
      }
      const isObsidian = isObsidianDirPath(res.path);
      if (args.apply === false) {
        return okResult(`Selected folder: ${res.path}`, {
          cancelled: false,
          path: res.path,
          isObsidian,
        });
      }
      saveConfig(dataDir, { workspaceDir: res.path });
      const payload = buildOverviewPayload(dataDir);
      return okResult(`Workspace set to ${res.path}`, {
        cancelled: false,
        path: res.path,
        isObsidian,
        overview: payload,
      });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_update_settings',
  {
    title: 'App Update Settings',
    description: 'Internal UI tool: update default AI model or preferences.',
    inputSchema: {
      default_model: z.enum(['pro', 'flash', 'flash_lite']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    const config = saveConfig(dataDir, {
      ...(args.default_model ? { defaultModel: args.default_model } : {}),
    });
    return okResult('Settings saved.', { config });
  },
);

server.registerTool(
  'app_create_article',
  {
    title: 'App Create Article',
    description: 'Internal UI tool: create a new staged article folder.',
    inputSchema: {
      title: z.string(),
      tags: z.array(z.string()).optional(),
      angle: z.string().optional(),
      audience: z.string().optional(),
      topic_notes: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = createArticle(workspaceDir, {
        title: args.title,
        tags: args.tags,
        angle: args.angle,
        audience: args.audience,
        topicNotes: args.topic_notes,
      });
      return okResult(`Created article "${detail.article.title}"`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_get_article',
  {
    title: 'App Get Article',
    description: 'Internal UI tool: load full stage files for an article.',
    inputSchema: {
      article_id: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const jobs = listJobs(dataDir, args.article_id);
      const detail = getArticleDetail(workspaceDir, args.article_id, jobs);
      return okResult(`Loaded article "${detail.article.title}"`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_save_stage',
  {
    title: 'App Save Stage',
    description: 'Internal UI tool: save a stage file and optional frontmatter metadata.',
    inputSchema: {
      article_id: z.string(),
      file: z.string(),
      content: z.string(),
      metadata: z
        .object({
          title: z.string().optional(),
          status: z
            .enum(['topic', 'draft', 'reviewing', 'polished', 'final', 'published'])
            .optional(),
          tags: z.array(z.string()).optional(),
          angle: z.string().optional(),
          audience: z.string().optional(),
          summary: z.string().optional(),
        })
        .optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = saveStageFile(
        workspaceDir,
        args.article_id,
        args.file,
        args.content,
        args.metadata,
      );
      return okResult(`Saved ${args.file}`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_create_derivative',
  {
    title: 'App Create Derivative',
    description: 'Internal UI tool: create a new 04-*.md derivative file.',
    inputSchema: {
      article_id: z.string(),
      slug: z.string(),
      initial_content: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const result = createDerivativeFile(
        workspaceDir,
        args.article_id,
        args.slug,
        args.initial_content ?? '',
      );
      return okResult(`Created derivative ${result.file}`, result);
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_delete_derivative',
  {
    title: 'App Delete Derivative',
    description: 'Internal UI tool: move a 04-*.md derivative file to .trash.',
    inputSchema: {
      article_id: z.string(),
      file: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = deleteDerivativeFile(workspaceDir, args.article_id, args.file);
      return okResult(`Moved ${args.file} to .trash`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_upgrade_legacy_article',
  {
    title: 'App Upgrade Legacy Article',
    description: 'Internal UI tool: upgrade a standalone .md file into a 4-stage article folder.',
    inputSchema: {
      article_id: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = upgradeLegacyArticle(workspaceDir, args.article_id);
      return okResult(`Upgraded "${detail.article.title}" to ${detail.article.id}`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_delete_article',
  {
    title: 'App Delete Article',
    description: 'Internal UI tool: move an article folder or legacy file into workspace .trash.',
    inputSchema: {
      article_id: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      deleteArticle(workspaceDir, args.article_id);
      const overview = buildOverviewPayload(dataDir);
      return okResult(`Moved ${args.article_id} to .trash`, { overview });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_open_in_obsidian',
  {
    title: 'App Open in Obsidian',
    description: 'Internal UI tool: open an article file or folder in Obsidian or Finder.',
    inputSchema: {
      path: z.string(),
      reveal_in_finder: z.boolean().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const res = await openInObsidian(workspaceDir, args.path, Boolean(args.reveal_in_finder));
      return okResult(`Opened ${res.targetPath}`, res);
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_promote_to_final',
  {
    title: 'App Promote To Final',
    description: 'Internal UI tool: copy a Stage 03 version (or Stage 02 draft) into 04-final.md.',
    inputSchema: {
      article_id: z.string(),
      source_version: z.number(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = promoteStage3ToFinal(workspaceDir, args.article_id, args.source_version);
      return okResult('Promoted to 04-final.md.', { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_sync_markdown_output',
  {
    title: 'App Sync Markdown Output',
    description: 'Internal UI tool: copy clean Markdown directly from a source stage into 06-markdown.md.',
    inputSchema: {
      article_id: z.string(),
      source_file: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = syncMarkdownOutputDirect(workspaceDir, args.article_id, args.source_file);
      return okResult(`Synced ${args.source_file} to 06-markdown.md.`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_run_ai_action',
  {
    title: 'App Run AI Action',
    description:
      'Internal UI tool: launch an Antigravity Agent conversation to review, polish, generate Stage 05 derivatives, or generate Stage 06 platform outputs.',
    inputSchema: {
      article_id: z.string(),
      action: z.enum([
        'review_and_polish',
        'review_only',
        'polish_light',
        'custom_stage3',
        'topic_feedback',
        'topic_sharpen_claim',
        'topic_research_evidence',
        'final_slop_check',
        'generate_derivative',
        'generate_platform_output',
      ]),
      target_file: z.string().optional(),
      platform: z.enum(['x', 'wechat', 'xiaohongshu', 'markdown']).optional(),
      source_file: z.string().optional(),
      source_stage: z.enum(['04-final.md', '03-polished.md', '02-draft.md']).optional(),
      instructions: z.string().optional(),
      model: z.enum(['pro', 'flash', 'flash_lite']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const config = loadConfig(dataDir);
      const detail = getArticleDetail(workspaceDir, args.article_id);
      const action = args.action as AiActionType;
      const model = args.model ?? config.defaultModel;

      let targetFile = args.target_file?.trim() || '03-polished.md';
      let prompt = '';
      const resolvedSource = args.source_file?.trim() || args.source_stage;

      if (
        action === 'topic_feedback' ||
        action === 'topic_sharpen_claim' ||
        action === 'topic_research_evidence'
      ) {
        const kind: Stage1ArtifactKind =
          action === 'topic_feedback'
            ? 'feedback'
            : action === 'topic_sharpen_claim'
              ? 'claim'
              : 'evidence';
        const prep = prepareStage1Artifact(workspaceDir, args.article_id, { kind, model });
        targetFile = prep.file;
        prompt = buildTopicHelperPrompt(prep.detail, action, targetFile);
      } else if (action === 'final_slop_check') {
        targetFile = '04-audit.md';
        prompt = buildFinalSlopAuditPrompt(detail);
      } else if (action === 'generate_platform_output') {
        const platform = (args.platform ?? 'markdown') as PlatformId;
        targetFile = PLATFORM_FILES[platform];
        prompt = buildPlatformOutputPrompt(detail, platform, resolvedSource, args.instructions);
      } else if (action === 'generate_derivative') {
        if (!/^(?:05|04)-[A-Za-z0-9._-]+\.md$/.test(targetFile) || targetFile === '04-final.md') {
          targetFile = '05-en.md';
        }
        prompt = buildDerivativePrompt(detail, targetFile, resolvedSource, args.instructions);
      } else {
        targetFile = action === 'review_only' ? '03-review.md' : '03-polished.md';
        prompt = buildStage3Prompt(detail, action, args.instructions);
      }

      const lsEnv = readLsEnv(dataDir);
      const convTitle =
        action === 'topic_feedback' ||
        action === 'topic_sharpen_claim' ||
        action === 'topic_research_evidence' ||
        action === 'final_slop_check' ||
        action === 'generate_derivative' ||
        action === 'generate_platform_output'
          ? `Article Studio: ${detail.article.title} -> ${targetFile}`
          : `Article Studio: ${detail.article.title} (Stage 03)`;

      const dispatch = await dispatchConversation(lsEnv, {
        title: convTitle,
        prompt,
        model,
        tags: [action],
      });

      let job: AiJobRecord | undefined;
      if (dispatch.dispatched && dispatch.conversationId) {
        const nowIso = new Date().toISOString();
        job = {
          conversationId: dispatch.conversationId,
          articleId: detail.article.id,
          action,
          targetFile,
          model,
          status: 'running',
          runState: dispatch.runState || 'RUN_STATE_RUNNING',
          summary: dispatch.summary || '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        upsertAiJob(dataDir, job);
      }

      return okResult(
        dispatch.dispatched
          ? `Dispatched AI task (${dispatch.conversationId})`
          : `AI task prepared (fallback required: ${dispatch.fallbackReason || 'no LS env'})`,
        { ...dispatch, job, targetFile },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

const Stage3AnnotationSchema = z.object({
  id: z.string(),
  version: z.number(),
  quote: z.string(),
  prefix: z.string(),
  suffix: z.string(),
  blockIndex: z.number(),
  comment: z.string(),
  author: z.enum(['human', 'ai']).optional(),
  category: z.enum(['fluff', 'structure', 'logic', 'specificity', 'slop']).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

server.registerTool(
  'app_delete_stage1_artifact',
  {
    title: 'App Delete Stage 1 Artifact',
    description: 'Internal UI tool: move a Stage 01 AI artifact file into workspace .trash.',
    inputSchema: {
      article_id: z.string(),
      file: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = deleteStage1Artifact(workspaceDir, args.article_id, args.file);
      return okResult(`Deleted Stage 01 artifact ${args.file}`, { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_save_stage3_state',
  {
    title: 'App Save Stage 3 State',
    description: 'Internal UI tool: persist Stage 03 active version, annotations, and general feedback.',
    inputSchema: {
      article_id: z.string(),
      active_version: z.number().optional(),
      version: z.number().optional(),
      annotations: z.array(Stage3AnnotationSchema).optional(),
      general_feedback: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const detail = saveStage3Feedback(workspaceDir, args.article_id, {
        activeVersion: args.active_version,
        version: args.version,
        annotations: args.annotations,
        generalFeedback: args.general_feedback,
      });
      return okResult('Saved Stage 03 feedback.', { detail });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_run_stage3_diagnosis',
  {
    title: 'App Run Stage 3 Diagnosis',
    description:
      'Internal UI tool: launch an adversarial editor Agent to annotate Stage 03 (without modifying body text).',
    inputSchema: {
      article_id: z.string(),
      source_version: z.number(),
      model: z.enum(['pro', 'flash', 'flash_lite']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const config = loadConfig(dataDir);
      const detail = getArticleDetail(workspaceDir, args.article_id);
      const model = args.model ?? config.defaultModel;
      const sourceFile = resolveStage3SourceFile(detail.article.folderPath, args.source_version);
      const sourceContent = detail.files.find((f) => f.file === sourceFile)?.content ?? '';
      if (!sourceContent.trim()) {
        throw new Error(`${sourceFile} is empty; add content before running AI diagnosis.`);
      }

      const prompt = buildStage3DiagnosisPrompt(detail, {
        sourceVersion: args.source_version,
        sourceFile,
      });

      const lsEnv = readLsEnv(dataDir);
      const convTitle = `Article Studio: ${detail.article.title} (诊断 v${args.source_version})`;
      const dispatch = await dispatchConversation(lsEnv, {
        title: convTitle,
        prompt,
        model,
        tags: ['stage3_diagnose', `v${args.source_version}`],
      });

      let job: AiJobRecord | undefined;
      if (dispatch.dispatched && dispatch.conversationId) {
        const nowIso = new Date().toISOString();
        job = {
          conversationId: dispatch.conversationId,
          articleId: detail.article.id,
          action: 'stage3_diagnose',
          targetFile: '.stage3-meta.json',
          model,
          status: 'running',
          runState: dispatch.runState || 'RUN_STATE_RUNNING',
          summary: dispatch.summary || '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        upsertAiJob(dataDir, job);
      }

      return okResult(
        dispatch.dispatched
          ? `Dispatched Stage 03 diagnosis (${dispatch.conversationId})`
          : `Prepared Stage 03 diagnosis prompt`,
        {
          ...dispatch,
          job,
          sourceFile,
        },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_run_stage3_revision',
  {
    title: 'App Run Stage 3 Revision',
    description:
      'Internal UI tool: branch a new Stage 03 version from source_version using general feedback and inline annotations.',
    inputSchema: {
      article_id: z.string(),
      source_version: z.number(),
      general_feedback: z.string().optional(),
      annotations: z.array(Stage3AnnotationSchema).optional(),
      mode: z.enum(['reorganize', 'targeted', 'cleanup_dictation']).optional(),
      model: z.enum(['pro', 'flash', 'flash_lite']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const workspaceDir = requireWorkspaceDir(dataDir);
      const config = loadConfig(dataDir);
      const model = args.model ?? config.defaultModel;
      const generalFeedback = args.general_feedback ?? '';
      const annotations = args.annotations ?? [];

      const prep = prepareStage3Revision(workspaceDir, args.article_id, {
        sourceVersion: args.source_version,
        generalFeedback,
        annotations,
      });

      const prompt = buildStage3RevisionPrompt(prep.detail, {
        sourceVersion: args.source_version,
        sourceFile: prep.sourceFile,
        targetVersion: prep.targetVersion,
        targetFile: prep.targetFile,
        generalFeedback,
        annotations,
        mode: args.mode as Stage3RevisionMode | undefined,
      });

      const lsEnv = readLsEnv(dataDir);
      const convTitle = `Article Studio: ${prep.detail.article.title} (v${prep.targetVersion})`;
      const dispatch = await dispatchConversation(lsEnv, {
        title: convTitle,
        prompt,
        model,
        tags: ['stage3_revise', `v${prep.targetVersion}`],
      });

      let job: AiJobRecord | undefined;
      if (dispatch.dispatched && dispatch.conversationId) {
        const nowIso = new Date().toISOString();
        job = {
          conversationId: dispatch.conversationId,
          articleId: prep.detail.article.id,
          action: 'stage3_revise',
          targetFile: prep.targetFile,
          model,
          status: 'running',
          runState: dispatch.runState || 'RUN_STATE_RUNNING',
          summary: dispatch.summary || '',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        upsertAiJob(dataDir, job);
      }

      return okResult(
        dispatch.dispatched
          ? `Dispatched Stage 03 v${prep.targetVersion} revision (${dispatch.conversationId})`
          : `Prepared Stage 03 v${prep.targetVersion} prompt`,
        {
          ...dispatch,
          job,
          targetVersion: prep.targetVersion,
          targetFile: prep.targetFile,
          detail: prep.detail,
        },
      );
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

server.registerTool(
  'app_poll_ai_job',
  {
    title: 'App Poll AI Job',
    description: 'Internal UI tool: poll an Antigravity Agent conversation run state.',
    inputSchema: {
      conversation_id: z.string(),
    },
    _meta: APP_ONLY_META,
  },
  async (args) => {
    try {
      const lsEnv = readLsEnv(dataDir);
      const result = await pollConversation(lsEnv, args.conversation_id);
      const existing = listJobs(dataDir).find(
        (j) => j.conversationId === args.conversation_id,
      );
      if (existing) {
        upsertAiJob(dataDir, {
          ...existing,
          status: result.error ? 'error' : result.done ? 'idle' : 'running',
          runState: result.runState,
          summary: result.summary || existing.summary,
          updatedAt: result.updateTime || new Date().toISOString(),
        });
      }
      return okResult(`Job ${args.conversation_id}: ${result.runState}`, { ...result });
    } catch (err) {
      return errResult(err instanceof Error ? err.message : String(err));
    }
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('article-studio server fatal error:', err);
  process.exit(1);
});
