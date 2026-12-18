import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostCapabilities,
  type McpUiHostContext,
} from '@modelcontextprotocol/ext-apps';
import { NewArticleModal } from './components/NewArticleModal';
import { OverviewView } from './components/OverviewView';
import { PipelineModal } from './components/PipelineModal';
import { TopBar } from './components/TopBar';
import { WorkbenchView } from './components/WorkbenchView';
import { WorkspaceModal } from './components/WorkspaceModal';
import type {
  AiActionType,
  AiJobRecord,
  AiModelAlias,
  ArticleDetail,
  ArticleMetadataPatch,
  PlatformId,
  Stage3Annotation,
  Stage3RevisionMode,
  StageId,
  StudioOverviewPayload,
} from './types';

declare const __APP_VERSION__: string;

const EMPTY_OVERVIEW: StudioOverviewPayload = {
  workspaceDir: '',
  workspaceExists: false,
  defaultWorkspaceDir: '',
  isDefaultWorkspace: true,
  defaultModel: 'pro',
  stats: {
    totalArticles: 0,
    totalWords: 0,
    totalAllStageWords: 0,
    totalDerivatives: 0,
    totalOutputs: 0,
    wordsLast30Days: 0,
    articlesLast30Days: 0,
    totalReadingMinutes: 0,
    stageCounts: {
      topic: 0,
      draft: 0,
      polished: 0,
      final: 0,
      derivatives: 0,
      outputs: 0,
      published: 0,
    },
    activityByDate: [],
  },
  articles: [],
  detectedVaults: [],
  activeJobs: [],
};

interface ToastState {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

function applyThemeContext(ctx: Partial<McpUiHostContext> | undefined) {
  if (!ctx) return;
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
}

export const App: React.FC = () => {
  const appRef = useRef<McpApp | null>(null);
  const [connected, setConnected] = useState(false);
  const [capabilities, setCapabilities] = useState<McpUiHostCapabilities | undefined>(undefined);
  const [overview, setOverview] = useState<StudioOverviewPayload>(EMPTY_OVERVIEW);
  const [activeArticle, setActiveArticle] = useState<ArticleDetail | null>(null);
  const [workbenchStage, setWorkbenchStage] = useState<StageId>('01');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastIdRef = useRef(0);
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [newArticleModalOpen, setNewArticleModalOpen] = useState(false);
  const [pipelineModalOpen, setPipelineModalOpen] = useState(false);
  const [runningJobs, setRunningJobs] = useState<AiJobRecord[]>([]);
  const [lastFallbackPrompt, setLastFallbackPrompt] = useState<string | null>(null);
  const activeArticleIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeArticleIdRef.current = activeArticle?.article.id ?? null;
  }, [activeArticle]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const showBanner = useCallback((kind: ToastState['kind'], text: string) => {
    toastIdRef.current += 1;
    setToast({ id: toastIdRef.current, kind, text });
  }, []);

  const callTool = useCallback(
    async <T = Record<string, unknown>>(
      name: string,
      args: Record<string, unknown> = {},
    ): Promise<T | null> => {
      const app = appRef.current;
      if (!app) return null;
      const res = await app.callServerTool({ name, arguments: args });
      if (res.isError) {
        const msg = res.content
          ?.map((c) => (c.type === 'text' ? c.text : ''))
          .filter(Boolean)
          .join(' ');
        showBanner('error', msg || `操作 ${name} 失败`);
        return null;
      }
      return (res.structuredContent ?? null) as T | null;
    },
    [showBanner],
  );

  const loadArticle = useCallback(
    async (articleId: string, stage?: StageId | 'preserve') => {
      setBusy(true);
      try {
        const res = await callTool<{ detail?: ArticleDetail }>('app_get_article', {
          article_id: articleId,
        });
        if (res?.detail) {
          setActiveArticle(res.detail);
          setLastFallbackPrompt(null);
          if (stage && stage !== 'preserve') {
            setWorkbenchStage(stage);
          } else if (!stage) {
            const st = res.detail.article.stages;
            setWorkbenchStage(st.final ? '04' : st.polished ? '03' : st.draft ? '02' : '01');
          }
        }
      } finally {
        setBusy(false);
      }
    },
    [callTool],
  );

  const refreshOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await callTool<StudioOverviewPayload>('app_get_overview', {});
      if (res) {
        setOverview(res);
        setRunningJobs(res.activeJobs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [callTool]);

  useEffect(() => {
    const app = new McpApp({ name: 'Article Studio', version: __APP_VERSION__ }, {});
    appRef.current = app;

    app.ontoolinput = () => {
      setLoading(true);
    };

    app.ontoolresult = (result) => {
      setLoading(false);
      const sc = result.structuredContent as StudioOverviewPayload | undefined;
      if (!sc || typeof sc !== 'object') return;
      if ('articles' in sc && 'stats' in sc) {
        setOverview(sc);
        setRunningJobs(sc.activeJobs ?? []);
        if (sc.initialTarget?.articleId) {
          void loadArticle(sc.initialTarget.articleId, sc.initialTarget.stage);
        } else if (sc.initialTarget?.view === 'overview') {
          setActiveArticle(null);
        }
      }
    };

    app.onhostcontextchanged = (ctx) => {
      applyThemeContext(ctx);
    };

    void (async () => {
      try {
        await app.connect();
        setConnected(true);
        setCapabilities(app.getHostCapabilities());
        applyThemeContext(app.getHostContext());

        // Hydrate immediately in case initial view opened without waiting for ontoolresult
        const initial = await app.callServerTool({
          name: 'app_get_overview',
          arguments: {},
        });
        if (!initial.isError && initial.structuredContent) {
          const payload = initial.structuredContent as unknown as StudioOverviewPayload;
          setOverview(payload);
          setRunningJobs(payload.activeJobs ?? []);
        }
      } catch (err) {
        showBanner(
          'error',
          `MCP 连接失败：${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        setLoading(false);
      }
    })();
  }, [loadArticle, showBanner]);

  // Poll active AI background conversations
  useEffect(() => {
    if (!connected || runningJobs.length === 0) return;
    let cancelled = false;
    let inFlight = false;

    const timer = window.setInterval(() => {
      if (inFlight || cancelled) return;
      inFlight = true;
      void (async () => {
        try {
          const stillRunning: AiJobRecord[] = [];
          const finishedArticleIds = new Set<string>();

          for (const job of runningJobs) {
            const res = await callTool<{
              runState?: string;
              summary?: string;
              done?: boolean;
              error?: string;
            }>('app_poll_ai_job', { conversation_id: job.conversationId });

            if (cancelled) return;

            if (!res || res.done) {
              finishedArticleIds.add(job.articleId);
              if (res?.error) {
                showBanner('error', `AI 处理出错：${res.error}`);
              } else {
                showBanner('success', `AI 已完成《${job.targetFile}》处理，结果已同步。`);
              }
            } else {
              stillRunning.push({
                ...job,
                runState: res.runState || job.runState,
                summary: res.summary || job.summary,
              });
            }
          }

          if (cancelled) return;

          if (finishedArticleIds.size > 0 || stillRunning.length !== runningJobs.length) {
            setRunningJobs(stillRunning);
            await refreshOverview();
            const currentId = activeArticleIdRef.current;
            if (currentId && finishedArticleIds.has(currentId)) {
              await loadArticle(currentId, 'preserve');
            }
          }
        } finally {
          inFlight = false;
        }
      })();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [callTool, connected, loadArticle, refreshOverview, runningJobs, showBanner]);

  const handlePickNativeWorkspace = async () => {
    setBusy(true);
    try {
      const res = await callTool<{
        cancelled?: boolean;
        overview?: StudioOverviewPayload;
      }>('app_pick_workspace_dir', {});
      if (res && !res.cancelled && res.overview) {
        setOverview(res.overview);
        setActiveArticle(null);
        showBanner('success', `已将工作文件夹设为 ${res.overview.workspaceDir}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePickNativePath = async (): Promise<{
    path: string;
    isObsidian: boolean;
  } | null> => {
    setBusy(true);
    try {
      const res = await callTool<{
        cancelled?: boolean;
        path?: string;
        isObsidian?: boolean;
      }>('app_pick_workspace_dir', { apply: false });
      if (!res || res.cancelled || !res.path) return null;
      return { path: res.path, isObsidian: Boolean(res.isObsidian) };
    } finally {
      setBusy(false);
    }
  };

  const handleSelectWorkspacePath = async (dirPath: string, createIfMissing: boolean) => {
    setBusy(true);
    try {
      const res = await callTool<StudioOverviewPayload>('app_set_workspace', {
        workspace_dir: dirPath,
        create_if_missing: createIfMissing,
      });
      if (res) {
        setOverview(res);
        setActiveArticle(null);
        showBanner('success', `工作文件夹已切换至 ${res.workspaceDir}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateModel = async (model: AiModelAlias) => {
    const res = await callTool<{ config?: { defaultModel: AiModelAlias } }>(
      'app_update_settings',
      { default_model: model },
    );
    if (res?.config) {
      setOverview((prev) => ({ ...prev, defaultModel: res.config!.defaultModel }));
      showBanner('info', `默认 AI 模型已更新为 ${model}`);
    }
  };

  const handleCreateArticle = async (input: {
    title: string;
    topicNotes: string;
  }) => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail }>('app_create_article', {
        title: input.title,
        topic_notes: input.topicNotes,
      });
      if (res?.detail) {
        setActiveArticle(res.detail);
        setWorkbenchStage('01');
        await refreshOverview();
        showBanner('success', `已创建文章《${res.detail.article.title}》`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStage = async (
    articleId: string,
    file: string,
    content: string,
    metadata?: ArticleMetadataPatch,
  ) => {
    const res = await callTool<{ detail?: ArticleDetail }>('app_save_stage', {
      article_id: articleId,
      file,
      content,
      ...(metadata ? { metadata } : {}),
    });
    if (res?.detail) {
      setActiveArticle(res.detail);
    }
  };

  const handleSaveStage3State = async (
    articleId: string,
    patch: {
      activeVersion?: number;
      version?: number;
      annotations?: Stage3Annotation[];
      generalFeedback?: string;
    },
  ) => {
    const res = await callTool<{ detail?: ArticleDetail }>('app_save_stage3_state', {
      article_id: articleId,
      ...(patch.activeVersion !== undefined ? { active_version: patch.activeVersion } : {}),
      ...(patch.version !== undefined ? { version: patch.version } : {}),
      ...(patch.annotations !== undefined ? { annotations: patch.annotations } : {}),
      ...(patch.generalFeedback !== undefined ? { general_feedback: patch.generalFeedback } : {}),
    });
    if (res?.detail) {
      setActiveArticle(res.detail);
    }
  };

  const tryDispatchViaHostMessage = async (prompt: string): Promise<boolean> => {
    const app = appRef.current;
    if (!app || !capabilities?.message) return false;
    try {
      const msgParams = {
        role: 'user',
        content: [{ type: 'text', text: prompt }],
        _meta: { 'com.google.antigravity/message': { target: 'new' } },
      } as unknown as Parameters<McpApp['sendMessage']>[0];
      const res = await app.sendMessage(msgParams);
      if (res.isError) return false;
      setLastFallbackPrompt(null);
      showBanner('info', '已通过 Antigravity 启动后台任务，完成后请点击刷新或等待同步。');
      return true;
    } catch {
      return false;
    }
  };

  const handleRunStage3Diagnosis = async (params: {
    articleId: string;
    sourceVersion: number;
    model: AiModelAlias;
  }) => {
    setBusy(true);
    setLastFallbackPrompt(null);
    try {
      const res = await callTool<{
        dispatched?: boolean;
        conversationId?: string;
        prompt?: string;
        fallbackReason?: string;
        job?: AiJobRecord;
      }>('app_run_stage3_diagnosis', {
        article_id: params.articleId,
        source_version: params.sourceVersion,
        model: params.model,
      });

      if (!res) return;
      if (res.dispatched && res.job) {
        setRunningJobs((prev) => [res.job!, ...prev]);
        showBanner('info', '已启动 AI 诊断，正在向右侧生成可定位批注…');
      } else if (res.prompt) {
        const sent = await tryDispatchViaHostMessage(res.prompt);
        if (!sent) {
          setLastFallbackPrompt(res.prompt);
          showBanner(
            'warning',
            res.fallbackReason || '无法直接启动后台会话，请发送至对话或复制诊断 Prompt。',
          );
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunStage3Revision = async (params: {
    articleId: string;
    sourceVersion: number;
    generalFeedback: string;
    annotations: Stage3Annotation[];
    mode?: Stage3RevisionMode;
    model: AiModelAlias;
  }) => {
    setBusy(true);
    setLastFallbackPrompt(null);
    try {
      const res = await callTool<{
        dispatched?: boolean;
        conversationId?: string;
        prompt?: string;
        fallbackReason?: string;
        job?: AiJobRecord;
        targetVersion?: number;
        targetFile?: string;
        detail?: ArticleDetail;
      }>('app_run_stage3_revision', {
        article_id: params.articleId,
        source_version: params.sourceVersion,
        general_feedback: params.generalFeedback,
        annotations: params.annotations,
        ...(params.mode ? { mode: params.mode } : {}),
        model: params.model,
      });

      if (!res) return;
      if (res.detail) {
        setActiveArticle(res.detail);
      }
      if (res.dispatched && res.job) {
        setRunningJobs((prev) => [res.job!, ...prev]);
        showBanner(
          'info',
          `已启动第 ${res.targetVersion ?? ''} 版 AI 修订，完成后将自动切换展示。`,
        );
      } else if (res.prompt) {
        const sent = await tryDispatchViaHostMessage(res.prompt);
        if (!sent) {
          setLastFallbackPrompt(res.prompt);
          showBanner(
            'warning',
            res.fallbackReason || '无法直接启动后台会话，请发送至对话或复制 Prompt。',
          );
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePromoteToFinal = async (articleId: string, sourceVersion: number) => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail }>('app_promote_to_final', {
        article_id: articleId,
        source_version: sourceVersion,
      });
      if (res?.detail) {
        setActiveArticle(res.detail);
        showBanner('success', '已设为 04 定稿（04-final.md）');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncMarkdownOutput = async (articleId: string, sourceFile: string) => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail }>('app_sync_markdown_output', {
        article_id: articleId,
        source_file: sourceFile,
      });
      if (res?.detail) {
        setActiveArticle(res.detail);
        showBanner('success', `已从 ${sourceFile} 同步到 06-markdown.md`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunAi = async (params: {
    articleId: string;
    action: AiActionType;
    targetFile?: string;
    platform?: PlatformId;
    sourceFile?: string;
    instructions?: string;
    model: AiModelAlias;
  }) => {
    setBusy(true);
    setLastFallbackPrompt(null);
    try {
      const res = await callTool<{
        dispatched?: boolean;
        conversationId?: string;
        prompt?: string;
        fallbackReason?: string;
        job?: AiJobRecord;
      }>('app_run_ai_action', {
        article_id: params.articleId,
        action: params.action,
        ...(params.targetFile ? { target_file: params.targetFile } : {}),
        ...(params.platform ? { platform: params.platform } : {}),
        ...(params.sourceFile ? { source_file: params.sourceFile } : {}),
        ...(params.instructions ? { instructions: params.instructions } : {}),
        model: params.model,
      });

      if (!res) return;
      if (res.dispatched && res.job) {
        setRunningJobs((prev) => [res.job!, ...prev]);
        showBanner('info', '已派发 Antigravity Agent 处理，完成后将自动同步到工作台。');
      } else if (res.prompt) {
        const sent = await tryDispatchViaHostMessage(res.prompt);
        if (!sent) {
          setLastFallbackPrompt(res.prompt);
          showBanner(
            'warning',
            res.fallbackReason || '无法直接启动后台会话，请点击发送或复制 Prompt。',
          );
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDerivative = async (params: {
    articleId: string;
    slug: string;
    runAiImmediately: boolean;
    sourceStage: '04-final.md' | '03-polished.md' | '02-draft.md';
    instructions: string;
    model: AiModelAlias;
  }): Promise<string | null> => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail; file?: string }>(
        'app_create_derivative',
        {
          article_id: params.articleId,
          slug: params.slug,
        },
      );
      if (!res?.detail || !res.file) return null;
      setActiveArticle(res.detail);
      if (params.runAiImmediately) {
        await handleRunAi({
          articleId: params.articleId,
          action: 'generate_derivative',
          targetFile: res.file,
          sourceFile: params.sourceStage,
          instructions: params.instructions,
          model: params.model,
        });
      }
      return res.file;
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDerivative = async (articleId: string, file: string) => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail }>('app_delete_derivative', {
        article_id: articleId,
        file,
      });
      if (res?.detail) {
        setActiveArticle(res.detail);
        showBanner('info', `已将 ${file} 移入 .trash 回收站`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStage1Artifact = async (articleId: string, file: string) => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail }>('app_delete_stage1_artifact', {
        article_id: articleId,
        file,
      });
      if (res?.detail) {
        setActiveArticle(res.detail);
        showBanner('info', '已将选题产物移入 .trash 回收站');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUpgradeLegacy = async (articleId: string) => {
    setBusy(true);
    try {
      const res = await callTool<{ detail?: ArticleDetail }>('app_upgrade_legacy_article', {
        article_id: articleId,
      });
      if (res?.detail) {
        setActiveArticle(res.detail);
        await refreshOverview();
        showBanner('success', `已升级为四阶段目录 ${res.detail.article.id}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteArticle = async (articleId: string) => {
    setBusy(true);
    try {
      const res = await callTool<{ overview?: StudioOverviewPayload }>('app_delete_article', {
        article_id: articleId,
      });
      if (res?.overview) {
        setOverview(res.overview);
        if (activeArticle?.article.id === articleId) {
          setActiveArticle(null);
        }
        showBanner('info', '已将文章移入工作区 .trash 回收站');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenInObsidian = async (targetPath: string, revealInFinder = false) => {
    await callTool('app_open_in_obsidian', {
      path: targetPath,
      reveal_in_finder: revealInFinder,
    });
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showBanner('success', `已复制 ${label}`);
    } catch {
      showBanner('error', '剪贴板复制失败，请手动选中复制。');
    }
  };

  const handleSendChatPrompt = async (prompt: string) => {
    const app = appRef.current;
    if (!app || !capabilities?.message) return;
    const res = await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prompt }],
    });
    if (res.isError) {
      showBanner('error', '当前视图不支持向对话发送消息。');
    } else {
      setLastFallbackPrompt(null);
      showBanner('success', '已发送至当前 Antigravity 对话。');
    }
  };

  const activeRunningJobForCurrent = useMemo(() => {
    if (!activeArticle) return null;
    return runningJobs.find((j) => j.articleId === activeArticle.article.id) ?? null;
  }, [activeArticle, runningJobs]);

  const canSendMessage = Boolean(capabilities?.message);

  return (
    <div className="app-shell">
      <TopBar
        canCreateArticle={Boolean(overview.workspaceDir && overview.workspaceExists)}
        loading={loading || busy}
        onOpenPipelineModal={() => setPipelineModalOpen(true)}
        onOpenWorkspaceModal={() => setWorkspaceModalOpen(true)}
        onOpenNewArticle={() => setNewArticleModalOpen(true)}
        onRefresh={() => {
          void refreshOverview();
          if (activeArticle) {
            void loadArticle(activeArticle.article.id, 'preserve');
          }
        }}
      />

      {toast && (
        <div className="toast-viewport" role="status" aria-live="polite">
          <div key={toast.id} className={`toast toast-${toast.kind}`}>
            <span className="toast-dot" aria-hidden="true" />
            <span className="toast-text">{toast.text}</span>
            <button
              type="button"
              className="toast-close"
              onClick={() => setToast(null)}
              aria-label="关闭通知"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {activeArticle ? (
        <WorkbenchView
          detail={activeArticle}
          initialStage={workbenchStage}
          defaultModel={overview.defaultModel}
          runningJob={activeRunningJobForCurrent}
          canSendMessage={canSendMessage}
          lastFallbackPrompt={lastFallbackPrompt}
          busy={busy}
          onBackOverview={async () => {
            setActiveArticle(null);
            await refreshOverview();
          }}
          onSaveStage={handleSaveStage}
          onSaveStage3State={handleSaveStage3State}
          onRunStage3Diagnosis={handleRunStage3Diagnosis}
          onRunStage3Revision={handleRunStage3Revision}
          onPromoteToFinal={handlePromoteToFinal}
          onSyncMarkdownOutput={handleSyncMarkdownOutput}
          onCreateDerivative={handleCreateDerivative}
          onDeleteDerivative={handleDeleteDerivative}
          onDeleteStage1Artifact={handleDeleteStage1Artifact}
          onUpgradeLegacy={handleUpgradeLegacy}
          onOpenInObsidian={handleOpenInObsidian}
          onRunAi={handleRunAi}
          onStageChange={setWorkbenchStage}
          onSendChatPrompt={handleSendChatPrompt}
          onCopyText={handleCopyText}
          onClearFallbackPrompt={() => setLastFallbackPrompt(null)}
        />
      ) : (
        <OverviewView
          workspaceDir={overview.workspaceDir}
          workspaceExists={overview.workspaceExists}
          defaultWorkspaceDir={overview.defaultWorkspaceDir}
          stats={overview.stats}
          articles={overview.articles}
          detectedVaults={overview.detectedVaults}
          activeJobs={runningJobs}
          busy={busy}
          onPickNativeWorkspace={handlePickNativeWorkspace}
          onSelectWorkspacePath={handleSelectWorkspacePath}
          onOpenArticle={loadArticle}
          onOpenInObsidian={handleOpenInObsidian}
          onRevealInFinder={(targetPath) => handleOpenInObsidian(targetPath, true)}
          onCopyPath={(targetPath) => handleCopyText(targetPath, '路径')}
          onUpgradeLegacy={handleUpgradeLegacy}
          onDeleteArticle={handleDeleteArticle}
          onOpenNewArticle={() => setNewArticleModalOpen(true)}
        />
      )}

      <WorkspaceModal
        open={workspaceModalOpen}
        workspaceDir={overview.workspaceDir}
        defaultWorkspaceDir={overview.defaultWorkspaceDir}
        isDefaultWorkspace={overview.isDefaultWorkspace}
        defaultModel={overview.defaultModel}
        detectedVaults={overview.detectedVaults}
        busy={busy}
        onClose={() => setWorkspaceModalOpen(false)}
        onPickNativePath={handlePickNativePath}
        onSelectPath={handleSelectWorkspacePath}
        onUpdateModel={handleUpdateModel}
      />

      <NewArticleModal
        open={newArticleModalOpen}
        busy={busy}
        onClose={() => setNewArticleModalOpen(false)}
        onCreate={handleCreateArticle}
      />

      <PipelineModal open={pipelineModalOpen} onClose={() => setPipelineModalOpen(false)} />
    </div>
  );
};
