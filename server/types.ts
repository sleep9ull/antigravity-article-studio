export type ArticleStatus = 'topic' | 'draft' | 'reviewing' | 'polished' | 'final' | 'published';

export type StageId = '01' | '02' | '03' | '04' | '05' | '06';

export type PlatformId = 'x' | 'wechat' | 'xiaohongshu' | 'markdown';

export type AiModelAlias = 'pro' | 'flash' | 'flash_lite';

export type Stage3RevisionMode = 'reorganize' | 'targeted' | 'cleanup_dictation';

export type Stage1ArtifactKind = 'feedback' | 'claim' | 'evidence';

export interface Stage1Artifact {
  id: string;
  seq: number;
  kind: Stage1ArtifactKind;
  title: string;
  file: string;
  path: string;
  content: string;
  wordCount: number;
  sourceTopicSnapshot: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export type Stage3AnnotationCategory =
  | 'fluff'
  | 'structure'
  | 'logic'
  | 'specificity'
  | 'slop';

export type AiActionType =
  | 'review_and_polish'
  | 'review_only'
  | 'polish_light'
  | 'custom_stage3'
  | 'topic_feedback'
  | 'topic_sharpen_claim'
  | 'topic_research_evidence'
  | 'stage3_diagnose'
  | 'stage3_revise'
  | 'final_slop_check'
  | 'generate_derivative'
  | 'generate_platform_output';

export interface PluginConfig {
  workspaceDir: string;
  defaultModel: AiModelAlias;
  updatedAt: string;
}

export interface LsEnv {
  address: string;
  csrfToken: string;
  appDataDir: string;
  projectId: string;
}

export interface AiJobRecord {
  conversationId: string;
  articleId: string;
  action: AiActionType;
  targetFile: string;
  model: string;
  status: 'running' | 'idle' | 'error';
  runState: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
}

export interface StageProgress {
  topic: boolean;
  draft: boolean;
  review: boolean;
  polished: boolean;
  final: boolean;
  derivativesCount: number;
  outputsCount: number;
}

export interface WordBreakdown {
  topic: number;
  draft: number;
  review: number;
  polished: number;
  final: number;
  derivatives: number;
  outputs: number;
  primary: number;
  totalAllStages: number;
}

export interface ArticleSummary {
  id: string;
  folderName: string;
  folderPath: string;
  title: string;
  status: ArticleStatus;
  tags: string[];
  angle: string;
  audience: string;
  summary: string;
  createdAt: string;
  updatedAt: string;
  primaryWordCount: number;
  totalWordCount: number;
  readingMinutes: number;
  wordCounts: WordBreakdown;
  stages: StageProgress;
  derivativeFiles: string[];
  platformFiles: string[];
  isLegacySingleFile: boolean;
  legacyFilePath?: string;
}

export interface StageFilePayload {
  file: string;
  label: string;
  path: string;
  exists: boolean;
  content: string;
  wordCount: number;
  readingMinutes: number;
  updatedAt: string;
}

export interface Stage3Annotation {
  id: string;
  version: number;
  quote: string;
  prefix: string;
  suffix: string;
  blockIndex: number;
  comment: string;
  author?: 'human' | 'ai';
  category?: Stage3AnnotationCategory;
  createdAt: string;
  updatedAt: string;
}

export interface Stage3VersionMeta {
  version: number;
  file: string;
  parentVersion: number | null;
  generalFeedback: string;
  annotationsUsedCount: number;
  createdAt: string;
  wordCount: number;
}

export interface Stage3State {
  activeVersion: number;
  versions: Stage3VersionMeta[];
  annotationsByVersion: Record<string, Stage3Annotation[]>;
  generalFeedbackByVersion: Record<string, string>;
}

export interface ArticleDetail {
  article: ArticleSummary;
  files: StageFilePayload[];
  activeAiJobs: AiJobRecord[];
  stage1Artifacts?: Stage1Artifact[];
  stage3?: Stage3State;
}

export interface ObsidianVaultSubfolder {
  name: string;
  path: string;
}

export interface ObsidianVaultCandidate {
  id: string;
  name: string;
  path: string;
  open: boolean;
  subfolders: ObsidianVaultSubfolder[];
}

export interface DailyActivity {
  date: string;
  articlesUpdated: number;
  wordCount: number;
}

export interface OverviewStats {
  totalArticles: number;
  totalWords: number;
  totalAllStageWords: number;
  totalDerivatives: number;
  totalOutputs: number;
  wordsLast30Days: number;
  articlesLast30Days: number;
  totalReadingMinutes: number;
  stageCounts: {
    topic: number;
    draft: number;
    polished: number;
    final: number;
    derivatives: number;
    outputs: number;
    published: number;
  };
  activityByDate: DailyActivity[];
}

export interface StudioOverviewPayload {
  workspaceDir: string;
  workspaceExists: boolean;
  defaultWorkspaceDir: string;
  isDefaultWorkspace: boolean;
  defaultModel: AiModelAlias;
  stats: OverviewStats;
  articles: ArticleSummary[];
  detectedVaults: ObsidianVaultCandidate[];
  activeJobs: AiJobRecord[];
  initialTarget?: {
    articleId?: string;
    stage?: StageId;
    view?: 'overview' | 'workbench';
  };
}

export interface ArticleMetadataPatch {
  title?: string;
  status?: ArticleStatus;
  tags?: string[];
  angle?: string;
  audience?: string;
  summary?: string;
}
