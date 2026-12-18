import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AiActionType, AiJobRecord, AiModelAlias, LsEnv, PluginConfig } from './types.js';

const DEFAULT_CONFIG: PluginConfig = {
  workspaceDir: '',
  defaultModel: 'pro',
  updatedAt: '',
};

const MAX_JOBS_RETAINED = 50;

export function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function defaultDataDir(): string {
  return join(homedir(), '.gemini', 'antigravity', 'plugin_data', 'article-studio');
}

export function defaultWorkspaceDir(dataDir: string): string {
  return join(dataDir, 'articles');
}

export function ensureDir(dirPath: string): void {
  mkdirSync(dirPath, { recursive: true });
}

export function resolveWorkspaceDir(dataDir: string): {
  workspaceDir: string;
  defaultWorkspaceDir: string;
  isDefaultWorkspace: boolean;
} {
  const defaultDir = defaultWorkspaceDir(dataDir);
  const config = loadConfig(dataDir);
  const configured = config.workspaceDir.trim();
  if (!configured || resolve(configured) === resolve(defaultDir)) {
    ensureDir(defaultDir);
    return {
      workspaceDir: defaultDir,
      defaultWorkspaceDir: defaultDir,
      isDefaultWorkspace: true,
    };
  }
  return {
    workspaceDir: configured,
    defaultWorkspaceDir: defaultDir,
    isDefaultWorkspace: false,
  };
}

function writeJsonAtomic(filePath: string, payload: unknown, mode = 0o600): void {
  const dir = join(filePath, '..');
  ensureDir(dir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { mode });
  renameSync(tmpPath, filePath);
}

function parseModelAlias(raw: unknown): AiModelAlias {
  if (raw === 'pro' || raw === 'flash' || raw === 'flash_lite') {
    return raw;
  }
  return 'pro';
}

export function loadConfig(dataDir: string): PluginConfig {
  const configPath = join(dataDir, 'config.json');
  try {
    if (!existsSync(configPath)) {
      return { ...DEFAULT_CONFIG };
    }
    const raw: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
    if (!isRecord(raw)) {
      return { ...DEFAULT_CONFIG };
    }
    return {
      workspaceDir: typeof raw.workspaceDir === 'string' ? raw.workspaceDir : '',
      defaultModel: parseModelAlias(raw.defaultModel),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(dataDir: string, patch: Partial<PluginConfig>): PluginConfig {
  const current = loadConfig(dataDir);
  const next: PluginConfig = {
    workspaceDir:
      typeof patch.workspaceDir === 'string' ? patch.workspaceDir : current.workspaceDir,
    defaultModel:
      patch.defaultModel !== undefined ? parseModelAlias(patch.defaultModel) : current.defaultModel,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(join(dataDir, 'config.json'), next);
  return next;
}

export function readLsEnv(dataDir: string): LsEnv | null {
  const envAddress = process.env.ANTIGRAVITY_LS_ADDRESS?.trim();
  const envToken = process.env.ANTIGRAVITY_CSRF_TOKEN?.trim();
  if (envAddress && envToken) {
    return {
      address: envAddress,
      csrfToken: envToken,
      appDataDir: process.env.ANTIGRAVITY_APP_DATA_DIR?.trim() || '',
      projectId: process.env.ANTIGRAVITY_PROJECT_ID?.trim() || '',
    };
  }

  const envPath = join(dataDir, 'ls_env.json');
  try {
    if (!existsSync(envPath)) return null;
    const raw: unknown = JSON.parse(readFileSync(envPath, 'utf8'));
    if (!isRecord(raw)) return null;
    const address = typeof raw.address === 'string' ? raw.address.trim() : '';
    const csrfToken = typeof raw.csrfToken === 'string' ? raw.csrfToken.trim() : '';
    if (!address || !csrfToken) return null;
    return {
      address,
      csrfToken,
      appDataDir: typeof raw.appDataDir === 'string' ? raw.appDataDir.trim() : '',
      projectId: typeof raw.projectId === 'string' ? raw.projectId.trim() : '',
    };
  } catch {
    return null;
  }
}

const VALID_AI_ACTIONS = new Set<AiActionType>([
  'review_and_polish',
  'review_only',
  'polish_light',
  'custom_stage3',
  'topic_sharpen_claim',
  'topic_research_evidence',
  'stage3_diagnose',
  'stage3_revise',
  'final_slop_check',
  'generate_derivative',
  'generate_platform_output',
]);

function parseJobRecord(raw: unknown): AiJobRecord | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.conversationId !== 'string' || !raw.conversationId.trim()) return null;
  if (typeof raw.articleId !== 'string' || !raw.articleId.trim()) return null;
  const action: AiActionType =
    typeof raw.action === 'string' && VALID_AI_ACTIONS.has(raw.action as AiActionType)
      ? (raw.action as AiActionType)
      : 'review_and_polish';
  const status =
    raw.status === 'running' || raw.status === 'idle' || raw.status === 'error'
      ? raw.status
      : 'idle';
  return {
    conversationId: raw.conversationId.trim(),
    articleId: raw.articleId.trim(),
    action,
    targetFile: typeof raw.targetFile === 'string' ? raw.targetFile : '',
    model: typeof raw.model === 'string' ? raw.model : 'pro',
    status,
    runState: typeof raw.runState === 'string' ? raw.runState : '',
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
}

export function loadJobs(dataDir: string): AiJobRecord[] {
  const jobsPath = join(dataDir, 'jobs.json');
  try {
    if (!existsSync(jobsPath)) return [];
    const raw: unknown = JSON.parse(readFileSync(jobsPath, 'utf8'));
    if (!Array.isArray(raw)) return [];
    const jobs: AiJobRecord[] = [];
    for (const item of raw) {
      const parsed = parseJobRecord(item);
      if (parsed) jobs.push(parsed);
    }
    return jobs;
  } catch {
    return [];
  }
}

export function listJobs(dataDir: string, articleId?: string): AiJobRecord[] {
  const all = loadJobs(dataDir);
  if (!articleId) return all;
  return all.filter((j) => j.articleId === articleId);
}

export function upsertAiJob(dataDir: string, job: AiJobRecord): AiJobRecord[] {
  const current = loadJobs(dataDir);
  const idx = current.findIndex((j) => j.conversationId === job.conversationId);
  if (idx >= 0) {
    current[idx] = job;
  } else {
    current.unshift(job);
  }
  const trimmed = current.slice(0, MAX_JOBS_RETAINED);
  writeJsonAtomic(join(dataDir, 'jobs.json'), trimmed);
  return trimmed;
}
