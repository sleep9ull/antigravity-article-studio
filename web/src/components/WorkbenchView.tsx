import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiActionType,
  AiJobRecord,
  AiModelAlias,
  ArticleDetail,
  ArticleMetadataPatch,
  ArticleStatus,
  StageId,
} from '../types';
import { MarkdownEditor } from './MarkdownEditor';
import { StageDerivativesPanel } from './StageDerivativesPanel';
import { StageReviewPanel } from './StageReviewPanel';

interface WorkbenchViewProps {
  detail: ArticleDetail;
  initialStage: StageId;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  busy: boolean;
  onBackOverview: () => Promise<void>;
  onSaveStage: (
    articleId: string,
    file: string,
    content: string,
    metadata?: ArticleMetadataPatch,
  ) => Promise<void>;
  onCreateDerivative: (params: {
    articleId: string;
    slug: string;
    runAiImmediately: boolean;
    sourceStage: '03-polished.md' | '02-draft.md';
    instructions: string;
    model: AiModelAlias;
  }) => Promise<string | null>;
  onDeleteDerivative: (articleId: string, file: string) => Promise<void>;
  onUpgradeLegacy: (articleId: string) => Promise<void>;
  onOpenInObsidian: (targetPath: string) => Promise<void>;
  onRunAi: (params: {
    articleId: string;
    action: AiActionType;
    targetFile?: string;
    sourceStage?: '03-polished.md' | '02-draft.md';
    instructions?: string;
    model: AiModelAlias;
  }) => Promise<void>;
  onSendChatPrompt: (prompt: string) => Promise<void>;
  onCopyText: (text: string, label: string) => Promise<void>;
  onClearFallbackPrompt: () => void;
}

export const WorkbenchView: React.FC<WorkbenchViewProps> = ({
  detail,
  initialStage,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  busy,
  onBackOverview,
  onSaveStage,
  onCreateDerivative,
  onDeleteDerivative,
  onUpgradeLegacy,
  onOpenInObsidian,
  onRunAi,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const { article, files } = detail;
  const [stage, setStage] = useState<StageId>(initialStage);
  const [title, setTitle] = useState(article.title);
  const [status, setStatus] = useState<ArticleStatus>(article.status);
  const [tagsText, setTagsText] = useState(article.tags.join(', '));
  const [angle, setAngle] = useState(article.angle);
  const [audience, setAudience] = useState(article.audience);
  const [summary, setSummary] = useState(article.summary);

  const [draftsMap, setDraftsMap] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [isSplitWide, setIsSplitWide] = useState(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const prevArticleIdRef = useRef<string>(article.id);

  useEffect(() => {
    setStage(initialStage);
    setIsSplitWide(false);
  }, [article.id, initialStage]);

  useEffect(() => {
    const isNewArticle = prevArticleIdRef.current !== article.id;
    prevArticleIdRef.current = article.id;
    if (isNewArticle) {
      setDirtyFiles({});
      setSaveState('idle');
    }

    setTitle(article.title);
    setStatus(article.status);
    setTagsText(article.tags.join(', '));
    setAngle(article.angle);
    setAudience(article.audience);
    setSummary(article.summary);

    setDraftsMap((prev) => {
      const next: Record<string, string> = {};
      for (const f of files) {
        next[f.file] =
          !isNewArticle && dirtyFiles[f.file] ? (prev[f.file] ?? f.content) : f.content;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const fileContent = useCallback(
    (fileName: string): string => {
      if (fileName in draftsMap) return draftsMap[fileName];
      return files.find((f) => f.file === fileName)?.content ?? '';
    },
    [draftsMap, files],
  );

  const filePath = useCallback(
    (fileName: string): string =>
      files.find((f) => f.file === fileName)?.path ?? `${article.folderPath}/${fileName}`,
    [files, article.folderPath],
  );

  const flushFileSave = useCallback(
    async (fileName: string, overrideContent?: string, metadataPatch?: ArticleMetadataPatch) => {
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      const contentToSave = overrideContent ?? fileContent(fileName);
      setSaveState('saving');
      try {
        await onSaveStage(article.id, fileName, contentToSave, metadataPatch);
        setDirtyFiles((prev) => ({ ...prev, [fileName]: false }));
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [article.id, fileContent, onSaveStage],
  );

  const handleFileChange = (fileName: string, nextContent: string) => {
    setDraftsMap((prev) => ({ ...prev, [fileName]: nextContent }));
    setDirtyFiles((prev) => ({ ...prev, [fileName]: true }));
    setSaveState('idle');

    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      void flushFileSave(fileName, nextContent);
    }, 1500);
  };

  const commitMetadataPatch = async (patch: ArticleMetadataPatch) => {
    const targetFile = article.isLegacySingleFile ? '02-draft.md' : '01-topic.md';
    await flushFileSave(targetFile, fileContent(targetFile), patch);
  };

  const flushAllDirty = async () => {
    for (const [fName, isDirty] of Object.entries(dirtyFiles)) {
      if (isDirty) {
        await flushFileSave(fName);
      }
    }
  };

  const handleSwitchStage = async (nextStage: StageId) => {
    await flushAllDirty();
    setIsSplitWide(false);
    setStage(nextStage);
  };

  const handleBack = async () => {
    await flushAllDirty();
    await onBackOverview();
  };

  const derivativeFiles = useMemo(
    () => files.filter((f) => f.file.startsWith('04-')),
    [files],
  );

  const openCurrentStageInObsidian = async () => {
    if (article.isLegacySingleFile && article.legacyFilePath) {
      await onOpenInObsidian(article.legacyFilePath);
      return;
    }
    const target =
      stage === '01'
        ? filePath('01-topic.md')
        : stage === '02'
          ? filePath('02-draft.md')
          : stage === '03'
            ? filePath(article.stages.polished ? '03-polished.md' : '03-review.md')
            : derivativeFiles[0]?.path ?? filePath('01-topic.md');
    await onOpenInObsidian(target);
  };

  const hasAnyDirty = Object.values(dirtyFiles).some(Boolean);

  return (
    <div className="workbench-shell">
      <div className="workbench-header">
        <div className="workbench-title-row">
          <button type="button" className="btn btn-sm" onClick={() => void handleBack()}>
            ← 返回总览
          </button>

          <input
            className="title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title.trim() && title.trim() !== article.title) {
                void commitMetadataPatch({ title: title.trim() });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            aria-label="文章标题"
          />

          <select
            className="select status-select"
            value={status}
            onChange={(e) => {
              const nextStatus = e.target.value as ArticleStatus;
              setStatus(nextStatus);
              void commitMetadataPatch({ status: nextStatus });
            }}
            aria-label="文章状态"
          >
            <option value="topic">01 选题中</option>
            <option value="draft">02 初稿中</option>
            <option value="reviewing">03 审阅中</option>
            <option value="polished">03 已润色</option>
            <option value="published">已发布</option>
          </select>

          <input
            className="input"
            style={{ width: 170, fontSize: 12.5 }}
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            onBlur={() => {
              const nextTags = tagsText
                .split(/[,，]/)
                .map((t) => t.trim())
                .filter(Boolean);
              if (nextTags.join(',') !== article.tags.join(',')) {
                void commitMetadataPatch({ tags: nextTags });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            placeholder="标签：AI, 写作"
            aria-label="标签"
          />

          <span className={`save-badge ${saveState}`}>
            {saveState === 'saving'
              ? '保存中…'
              : hasAnyDirty
                ? '待保存'
                : saveState === 'saved'
                  ? '已保存到 Obsidian'
                  : '同步就绪'}
          </span>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void openCurrentStageInObsidian()}
          >
            在 Obsidian 中打开
          </button>
        </div>

        {article.isLegacySingleFile && (
          <div className="banner banner-warning" style={{ borderRadius: 7, border: '1px solid var(--border-primary)' }}>
            <span>
              该文章为根目录单文件（{article.folderName}），升级为四阶段目录后即可使用 01 选题、03 AI 润色和 04 衍生稿功能。
            </span>
            <button
              type="button"
              className="btn btn-info btn-sm"
              disabled={busy}
              onClick={() => void onUpgradeLegacy(article.id)}
            >
              一键升级为四阶段目录
            </button>
          </div>
        )}
      </div>

      <div className="workbench-workspace">
        <aside className="workbench-sidebar" aria-label="写作阶段">
          <div className="sidebar-section-title">写作流程</div>
          <div className="sidebar-stepper">
            <button
              type="button"
              className={`step-tab ${stage === '01' ? 'active' : ''} ${article.stages.topic ? 'done' : ''}`}
              onClick={() => void handleSwitchStage('01')}
            >
              <span className="step-tab-label">
                <span className="step-num">01</span>
                <span>选题大纲</span>
              </span>
              <span className="step-meta">{article.wordCounts.topic} 字</span>
            </button>

            <button
              type="button"
              className={`step-tab ${stage === '02' ? 'active' : ''} ${article.stages.draft ? 'done' : ''}`}
              onClick={() => void handleSwitchStage('02')}
            >
              <span className="step-tab-label">
                <span className="step-num">02</span>
                <span>人类初稿</span>
              </span>
              <span className="step-meta">{article.wordCounts.draft} 字</span>
            </button>

            <button
              type="button"
              className={`step-tab ${stage === '03' ? 'active' : ''} ${article.stages.polished ? 'done' : ''}`}
              onClick={() => void handleSwitchStage('03')}
            >
              <span className="step-tab-label">
                <span className="step-num">03</span>
                <span>AI 审阅润色</span>
              </span>
              <span className="step-meta">
                {runningJob && runningJob.action !== 'generate_derivative' ? (
                  <span className="spinner" />
                ) : (
                  `${article.wordCounts.polished} 字`
                )}
              </span>
            </button>

            <button
              type="button"
              className={`step-tab ${stage === '04' ? 'active' : ''} ${article.derivativeFiles.length > 0 ? 'done' : ''}`}
              onClick={() => void handleSwitchStage('04')}
            >
              <span className="step-tab-label">
                <span className="step-num">04</span>
                <span>衍生稿</span>
              </span>
              <span className="step-meta">
                {runningJob && runningJob.action === 'generate_derivative' ? (
                  <span className="spinner" />
                ) : (
                  `${article.derivativeFiles.length} 篇`
                )}
              </span>
            </button>
          </div>
        </aside>

        <main className="workbench-main">
        {stage === '01' && (
          <div className="stage-section">
            <div className={`stage-column ${isSplitWide ? 'wide' : ''}`}>
            {article.isLegacySingleFile ? (
              <div className="panel-card">
                <div>单文件模式下请先点击上方「一键升级为四阶段目录」，即可解锁独立的 `01-topic.md`。</div>
              </div>
            ) : (
              <>
                <div className="meta-strip">
                  <div className="field-group">
                    <label className="field-label" htmlFor="wb-angle">
                      核心切入点 (angle)
                    </label>
                    <input
                      id="wb-angle"
                      className="input"
                      value={angle}
                      onChange={(e) => setAngle(e.target.value)}
                      onBlur={() => {
                        if (angle !== article.angle) {
                          void commitMetadataPatch({ angle });
                        }
                      }}
                      placeholder="核心观点 / 切入角度"
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="wb-audience">
                      目标读者 (audience)
                    </label>
                    <input
                      id="wb-audience"
                      className="input"
                      value={audience}
                      onChange={(e) => setAudience(e.target.value)}
                      onBlur={() => {
                        if (audience !== article.audience) {
                          void commitMetadataPatch({ audience });
                        }
                      }}
                      placeholder="读者画像"
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label" htmlFor="wb-summary">
                      一句话摘要 (summary)
                    </label>
                    <input
                      id="wb-summary"
                      className="input"
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      onBlur={() => {
                        if (summary !== article.summary) {
                          void commitMetadataPatch({ summary });
                        }
                      }}
                      placeholder="文章核心概括"
                    />
                  </div>
                </div>

                <MarkdownEditor
                  value={fileContent('01-topic.md')}
                  onChange={(next) => handleFileChange('01-topic.md', next)}
                  onSave={() => void flushFileSave('01-topic.md')}
                  onModeChange={(m) => setIsSplitWide(m === 'split')}
                  placeholder="在这里记录选题灵感、核心论点与文章结构大纲..."
                  extraToolbarRight={
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void handleSwitchStage('02')}
                    >
                      去写 02 初稿 →
                    </button>
                  }
                />
              </>
            )}
            </div>
          </div>
        )}

        {stage === '02' && (
          <div className="stage-section">
            <div className={`stage-column ${isSplitWide ? 'wide' : ''}`}>
            <MarkdownEditor
              value={fileContent('02-draft.md')}
              onChange={(next) => handleFileChange('02-draft.md', next)}
              onSave={() => void flushFileSave('02-draft.md')}
              onModeChange={(m) => setIsSplitWide(m === 'split')}
              placeholder="专注完成你的人类完整初稿（02-draft.md）。AI 不会覆盖这里的原始内容..."
              referenceLabel={article.isLegacySingleFile ? undefined : '01 选题与大纲'}
              referenceContent={article.isLegacySingleFile ? undefined : fileContent('01-topic.md')}
              extraToolbarRight={
                !article.isLegacySingleFile ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleSwitchStage('03')}
                  >
                    进入 03 AI 审阅润色 →
                  </button>
                ) : undefined
              }
            />
            </div>
          </div>
        )}

        {stage === '03' && (
          article.isLegacySingleFile ? (
            <div className="stage-section">
              <div className="stage-column">
              <div className="panel-card">
                <div>单文件模式下请先点击上方「一键升级为四阶段目录」，即可保留原始初稿并生成 03-review.md 与 03-polished.md。</div>
              </div>
              </div>
            </div>
          ) : (
            <StageReviewPanel
              draftContent={fileContent('02-draft.md')}
              reviewContent={fileContent('03-review.md')}
              polishedContent={fileContent('03-polished.md')}
              defaultModel={defaultModel}
              runningJob={runningJob}
              canSendMessage={canSendMessage}
              lastFallbackPrompt={lastFallbackPrompt}
              onChangeReview={(next) => handleFileChange('03-review.md', next)}
              onChangePolished={(next) => handleFileChange('03-polished.md', next)}
              onSaveFile={(f) => void flushFileSave(f)}
              onRunAi={async ({ action, model, instructions }) => {
                await flushAllDirty();
                await onRunAi({
                  articleId: article.id,
                  action,
                  model,
                  instructions,
                });
              }}
              onSendChatPrompt={onSendChatPrompt}
              onCopyText={onCopyText}
              onClearFallbackPrompt={onClearFallbackPrompt}
            />
          )
        )}

        {stage === '04' && (
          article.isLegacySingleFile ? (
            <div className="stage-section">
              <div className="stage-column">
              <div className="panel-card">
                <div>单文件模式下请先点击上方「一键升级为四阶段目录」，即可管理与生成 04-*.md 衍生稿。</div>
              </div>
              </div>
            </div>
          ) : (
            <StageDerivativesPanel
              derivativeFiles={derivativeFiles}
              hasPolished={Boolean(fileContent('03-polished.md').trim())}
              hasDraft={Boolean(fileContent('02-draft.md').trim())}
              defaultModel={defaultModel}
              runningJob={runningJob}
              canSendMessage={canSendMessage}
              lastFallbackPrompt={lastFallbackPrompt}
              draftsMap={draftsMap}
              onChangeFileContent={handleFileChange}
              onSaveFile={(f) => void flushFileSave(f)}
              onCreateDerivative={async ({
                slug,
                runAiImmediately,
                sourceStage,
                instructions,
                model,
              }) => {
                await flushAllDirty();
                return onCreateDerivative({
                  articleId: article.id,
                  slug,
                  runAiImmediately,
                  sourceStage,
                  instructions,
                  model,
                });
              }}
              onDeleteDerivative={(f) => onDeleteDerivative(article.id, f)}
              onRunAiDerivative={async ({
                targetFile,
                sourceStage,
                instructions,
                model,
              }) => {
                await flushAllDirty();
                await onRunAi({
                  articleId: article.id,
                  action: 'generate_derivative',
                  targetFile,
                  sourceStage,
                  instructions,
                  model,
                });
              }}
              onOpenInObsidian={onOpenInObsidian}
              onSendChatPrompt={onSendChatPrompt}
              onCopyText={onCopyText}
              onClearFallbackPrompt={onClearFallbackPrompt}
            />
          )
        )}
        </main>
      </div>
    </div>
  );
};
