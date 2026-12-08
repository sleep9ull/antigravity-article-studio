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
import { computeLineDiff } from '../utils/diff';
import { countMarkdownWords, renderSafeMarkdownHtml } from '../utils/markdown';
import { type EditorViewMode, MarkdownEditor } from './MarkdownEditor';
import { StageDerivativesSidebarControls } from './StageDerivativesPanel';
import {
  type Stage3Tab,
  StageDiffCanvas,
  StageReviewSidebarControls,
} from './StageReviewPanel';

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
  const [editorMode, setEditorMode] = useState<EditorViewMode>('edit');
  const [stage3Tab, setStage3Tab] = useState<Stage3Tab>('polished');
  const [diffChangesOnly, setDiffChangesOnly] = useState(false);

  const derivativeFiles = useMemo(
    () => files.filter((f) => f.file.startsWith('04-')),
    [files],
  );
  const [selectedDerivativeFile, setSelectedDerivativeFile] = useState<string>(
    derivativeFiles[0]?.file ?? '',
  );

  const [title, setTitle] = useState(article.title);
  const [status, setStatus] = useState<ArticleStatus>(article.status);
  const [tagsText, setTagsText] = useState(article.tags.join(', '));
  const [angle, setAngle] = useState(article.angle);
  const [audience, setAudience] = useState(article.audience);
  const [summary, setSummary] = useState(article.summary);
  const [showTopicRef, setShowTopicRef] = useState(false);

  const [draftsMap, setDraftsMap] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const autosaveTimerRef = useRef<number | null>(null);
  const prevArticleIdRef = useRef<string>(article.id);

  useEffect(() => {
    setStage(initialStage);
  }, [article.id, initialStage]);

  useEffect(() => {
    if (derivativeFiles.length === 0) {
      setSelectedDerivativeFile('');
    } else if (!derivativeFiles.some((f) => f.file === selectedDerivativeFile)) {
      setSelectedDerivativeFile(derivativeFiles[0].file);
    }
  }, [derivativeFiles, selectedDerivativeFile]);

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
    setStage(nextStage);
  };

  const handleBack = async () => {
    await flushAllDirty();
    await onBackOverview();
  };

  // Active file in the main canvas
  const activeCanvasFile = useMemo(() => {
    if (article.isLegacySingleFile) {
      return stage === '02' ? '02-draft.md' : '';
    }
    if (stage === '01') return '01-topic.md';
    if (stage === '02') return '02-draft.md';
    if (stage === '03') {
      if (stage3Tab === 'diff') return '';
      return stage3Tab === 'review' ? '03-review.md' : '03-polished.md';
    }
    return selectedDerivativeFile;
  }, [article.isLegacySingleFile, selectedDerivativeFile, stage, stage3Tab]);

  const activeCanvasContent = activeCanvasFile ? fileContent(activeCanvasFile) : '';
  const activeCanvasWc = useMemo(
    () => countMarkdownWords(activeCanvasContent),
    [activeCanvasContent],
  );

  const stage3DiffSummary = useMemo(() => {
    if (stage !== '03' || stage3Tab !== 'diff' || article.isLegacySingleFile) {
      return null;
    }
    return computeLineDiff(fileContent('02-draft.md'), fileContent('03-polished.md'));
  }, [article.isLegacySingleFile, fileContent, stage, stage3Tab]);

  const topicRefHtml = useMemo(
    () => (showTopicRef ? renderSafeMarkdownHtml(fileContent('01-topic.md')) : ''),
    [fileContent, showTopicRef],
  );

  const openCurrentStageInObsidian = async () => {
    if (article.isLegacySingleFile && article.legacyFilePath) {
      await onOpenInObsidian(article.legacyFilePath);
      return;
    }
    const target =
      activeCanvasFile
        ? filePath(activeCanvasFile)
        : stage === '03'
          ? filePath(article.stages.polished ? '03-polished.md' : '03-review.md')
          : derivativeFiles[0]?.path ?? filePath('01-topic.md');
    await onOpenInObsidian(target);
  };

  const hasAnyDirty = Object.values(dirtyFiles).some(Boolean);
  const isDiffView = !article.isLegacySingleFile && stage === '03' && stage3Tab === 'diff';
  const showEditorModeToggle = Boolean(activeCanvasFile) && !isDiffView;
  const isWideCanvas = isDiffView || (showEditorModeToggle && editorMode === 'split');

  return (
    <div className="workbench-shell">
      <div className="workbench-workspace">
        <aside className="workbench-sidebar" aria-label="写作流程与功能区">
          {/* Upper Section: Navigation & 4 Steps */}
          <div className="sidebar-section">
            <div className="sidebar-top-nav">
              <button type="button" className="btn btn-sm" onClick={() => void handleBack()}>
                ← 返回总览
              </button>
              <span className={`save-badge ${saveState}`}>
                {saveState === 'saving'
                  ? '保存中…'
                  : hasAnyDirty
                    ? '待保存'
                    : saveState === 'saved'
                      ? '已保存'
                      : '就绪'}
              </span>
            </div>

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
          </div>

          <div className="sidebar-divider" />

          {/* Lower Section: Functional Tools Area */}
          <div className="sidebar-tools">
            {article.isLegacySingleFile && (
              <div className="sidebar-warning-box">
                <div>
                  当前为根目录单文件（{article.folderName}），升级后可使用完整四阶段流程。
                </div>
                <button
                  type="button"
                  className="btn btn-info btn-sm"
                  style={{ width: '100%' }}
                  disabled={busy}
                  onClick={() => void onUpgradeLegacy(article.id)}
                >
                  一键升级为四阶段目录
                </button>
              </div>
            )}

            {/* View mode, word count & quick actions */}
            <div className="sidebar-section">
              {activeCanvasFile && (
                <div className="sidebar-stat-line">
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                    {activeCanvasFile}
                  </span>
                  <span>
                    {activeCanvasWc.total.toLocaleString()} 字
                    {activeCanvasWc.readingMinutes > 0 ? ` · ${activeCanvasWc.readingMinutes} 分钟` : ''}
                  </span>
                </div>
              )}

              {showEditorModeToggle && (
                <div className="subtabs" style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  {(
                    [
                      ['edit', '编辑'],
                      ['split', '分栏'],
                      ['preview', '预览'],
                    ] as Array<[EditorViewMode, string]>
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      className={`subtab ${editorMode === m ? 'active' : ''}`}
                      onClick={() => setEditorMode(m)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              <div className="sidebar-actions-row">
                {activeCanvasFile && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void flushFileSave(activeCanvasFile)}
                    disabled={saveState === 'saving'}
                  >
                    保存
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void openCurrentStageInObsidian()}
                >
                  Obsidian
                </button>
                {activeCanvasFile && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!activeCanvasContent.trim()}
                    onClick={() => void onCopyText(activeCanvasContent, activeCanvasFile)}
                  >
                    复制
                  </button>
                )}
              </div>
            </div>

            <div className="sidebar-divider" />

            {/* Stage-specific functional controls */}
            {stage === '01' && !article.isLegacySingleFile && (
              <div className="sidebar-panel-stack">
                <div className="sidebar-section-title">01 选题属性</div>
                <div className="field-group">
                  <label className="field-label" htmlFor="wb-angle">
                    核心切入点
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
                    目标读者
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
                    一句话摘要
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
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%' }}
                  onClick={() => void handleSwitchStage('02')}
                >
                  去写 02 初稿 →
                </button>
              </div>
            )}

            {stage === '02' && !article.isLegacySingleFile && (
              <div className="sidebar-panel-stack">
                <div className="sidebar-section-title">02 写作辅助</div>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ width: '100%' }}
                  onClick={() => setShowTopicRef((prev) => !prev)}
                >
                  {showTopicRef ? '收起 01 选题参考' : '查看 01 选题与大纲'}
                </button>
                {showTopicRef && (
                  <div
                    className="sidebar-ref-preview md-preview"
                    dangerouslySetInnerHTML={{ __html: topicRefHtml }}
                  />
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%' }}
                  onClick={() => void handleSwitchStage('03')}
                >
                  进入 03 AI 审阅润色 →
                </button>
              </div>
            )}

            {stage === '03' && !article.isLegacySingleFile && (
              <StageReviewSidebarControls
                subTab={stage3Tab}
                hasDraft={Boolean(fileContent('02-draft.md').trim())}
                hasPolished={Boolean(fileContent('03-polished.md').trim())}
                defaultModel={defaultModel}
                runningJob={runningJob}
                canSendMessage={canSendMessage}
                lastFallbackPrompt={lastFallbackPrompt}
                diffChangesOnly={diffChangesOnly}
                diffSummary={stage3DiffSummary}
                onChangeSubTab={setStage3Tab}
                onChangeDiffChangesOnly={setDiffChangesOnly}
                onCopyDraftToPolished={() =>
                  handleFileChange('03-polished.md', fileContent('02-draft.md'))
                }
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
            )}

            {stage === '04' && !article.isLegacySingleFile && (
              <StageDerivativesSidebarControls
                derivativeFiles={derivativeFiles}
                selectedFile={selectedDerivativeFile}
                hasPolished={Boolean(fileContent('03-polished.md').trim())}
                hasDraft={Boolean(fileContent('02-draft.md').trim())}
                defaultModel={defaultModel}
                runningJob={runningJob}
                canSendMessage={canSendMessage}
                lastFallbackPrompt={lastFallbackPrompt}
                onSelectFile={setSelectedDerivativeFile}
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
                onSendChatPrompt={onSendChatPrompt}
                onCopyText={onCopyText}
                onClearFallbackPrompt={onClearFallbackPrompt}
              />
            )}

            <div className="sidebar-divider" />

            {/* Article metadata section */}
            <details className="sidebar-details" open>
              <summary className="sidebar-section-title" style={{ cursor: 'pointer' }}>
                文章信息
              </summary>
              <div className="sidebar-panel-stack" style={{ marginTop: 8 }}>
                <div className="field-group">
                  <label className="field-label" htmlFor="wb-title">
                    标题
                  </label>
                  <input
                    id="wb-title"
                    className="input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onBlur={() => {
                      if (title.trim() && title.trim() !== article.title) {
                        void commitMetadataPatch({ title: title.trim() });
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="wb-status">
                    状态
                  </label>
                  <select
                    id="wb-status"
                    className="select"
                    value={status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as ArticleStatus;
                      setStatus(nextStatus);
                      void commitMetadataPatch({ status: nextStatus });
                    }}
                  >
                    <option value="topic">01 选题中</option>
                    <option value="draft">02 初稿中</option>
                    <option value="reviewing">03 审阅中</option>
                    <option value="polished">03 已润色</option>
                    <option value="published">已发布</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="wb-tags">
                    标签（逗号分隔）
                  </label>
                  <input
                    id="wb-tags"
                    className="input"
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
                    placeholder="AI, 写作"
                  />
                </div>
              </div>
            </details>
          </div>
        </aside>

        {/* Right Main Canvas: Pure, borderless writing workspace */}
        <main className="workbench-main">
          <div className="stage-section">
            <div className={`stage-column ${isWideCanvas ? 'wide' : ''}`}>
              {article.isLegacySingleFile && stage !== '02' ? (
                <div className="pure-empty-note">
                  该文章为根目录单文件，请点击左侧「一键升级为四阶段目录」以解锁此阶段。
                </div>
              ) : isDiffView ? (
                <StageDiffCanvas
                  draftContent={fileContent('02-draft.md')}
                  polishedContent={fileContent('03-polished.md')}
                  diffChangesOnly={diffChangesOnly}
                />
              ) : stage === '04' && !selectedDerivativeFile ? (
                <div className="pure-empty-note">
                  请在左侧「04 衍生版本」点击「+ 新建」，创建英文版或其它衍生稿后直接在此写作。
                </div>
              ) : (
                <MarkdownEditor
                  value={activeCanvasContent}
                  mode={editorMode}
                  onChange={(next) => {
                    if (activeCanvasFile) {
                      handleFileChange(activeCanvasFile, next);
                    }
                  }}
                  onSave={() => {
                    if (activeCanvasFile) {
                      void flushFileSave(activeCanvasFile);
                    }
                  }}
                  placeholder={
                    stage === '01'
                      ? '在这里用纯 Markdown 记录选题灵感、核心论点与大纲...'
                      : stage === '02'
                        ? '开始写作你的人类完整初稿（02-draft.md）...'
                        : stage === '03'
                          ? stage3Tab === 'review'
                            ? 'AI 审阅意见与结构重组建议会显示在这里...'
                            : 'AI 重组润色稿会显示在这里，也可直接手动微调...'
                          : `开始编辑 ${selectedDerivativeFile}...`
                  }
                />
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};
