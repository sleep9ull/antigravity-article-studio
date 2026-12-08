import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiActionType,
  AiJobRecord,
  AiModelAlias,
  ArticleDetail,
  ArticleMetadataPatch,
  Stage3Annotation,
  Stage3State,
  StageId,
} from '../types';
import { MarkdownEditor } from './MarkdownEditor';
import { StageDerivativesSidebarControls } from './StageDerivativesPanel';
import {
  type DraftSelectionAnchor,
  Stage3PreviewCanvas,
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
  onSaveStage3State: (
    articleId: string,
    patch: {
      activeVersion?: number;
      version?: number;
      annotations?: Stage3Annotation[];
      generalFeedback?: string;
    },
  ) => Promise<void>;
  onRunStage3Revision: (params: {
    articleId: string;
    sourceVersion: number;
    generalFeedback: string;
    annotations: Stage3Annotation[];
    model: AiModelAlias;
  }) => Promise<void>;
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

const EMPTY_STAGE3: Stage3State = {
  activeVersion: 0,
  versions: [],
  annotationsByVersion: {},
  generalFeedbackByVersion: {},
};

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
  onSaveStage3State,
  onRunStage3Revision,
  onCreateDerivative,
  onDeleteDerivative,
  onUpgradeLegacy,
  onRunAi,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const { article, files } = detail;
  const [stage, setStage] = useState<StageId>(initialStage);

  const derivativeFiles = useMemo(
    () => files.filter((f) => f.file.startsWith('04-')),
    [files],
  );
  const [selectedDerivativeFile, setSelectedDerivativeFile] = useState<string>(
    derivativeFiles[0]?.file ?? '',
  );

  const [title, setTitle] = useState(article.title);
  const [draftsMap, setDraftsMap] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const autosaveTimerRef = useRef<number | null>(null);
  const prevArticleIdRef = useRef<string>(article.id);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Stage 03 state (versioning, inline annotations, general feedback)
  const [stage3Local, setStage3Local] = useState<Stage3State>(detail.stage3 ?? EMPTY_STAGE3);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [jumpRequestTick, setJumpRequestTick] = useState(0);
  const feedbackTimerRef = useRef<number | null>(null);
  const feedbackDirtyRef = useRef(false);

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
      setActiveAnnotationId(null);
      feedbackDirtyRef.current = false;
    }

    setTitle(article.title);
    setDraftsMap((prev) => {
      const next: Record<string, string> = {};
      for (const f of files) {
        next[f.file] =
          !isNewArticle && dirtyFiles[f.file] ? (prev[f.file] ?? f.content) : f.content;
      }
      return next;
    });

    if (detail.stage3) {
      setStage3Local((prev) => {
        if (isNewArticle || !feedbackDirtyRef.current) {
          return detail.stage3!;
        }
        // Keep unsaved local general feedback edits while syncing versions/annotations
        return {
          ...detail.stage3!,
          generalFeedbackByVersion: {
            ...detail.stage3!.generalFeedbackByVersion,
            ...prev.generalFeedbackByVersion,
          },
        };
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const fileContent = useCallback(
    (fileName: string): string => {
      if (fileName in draftsMap) return draftsMap[fileName];
      return files.find((f) => f.file === fileName)?.content ?? '';
    },
    [draftsMap, files],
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

  const flushStage3Feedback = useCallback(
    async (overrideVersion?: number, overrideText?: string) => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      if (!feedbackDirtyRef.current && overrideText === undefined) return;
      const ver = overrideVersion ?? stage3Local.activeVersion;
      const text =
        overrideText ?? stage3Local.generalFeedbackByVersion[String(ver)] ?? '';
      feedbackDirtyRef.current = false;
      setSaveState('saving');
      try {
        await onSaveStage3State(article.id, {
          activeVersion: stage3Local.activeVersion,
          version: ver,
          generalFeedback: text,
        });
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [article.id, onSaveStage3State, stage3Local.activeVersion, stage3Local.generalFeedbackByVersion],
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

  const commitTitleIfChanged = () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(article.title);
      return;
    }
    if (trimmed !== article.title) {
      const targetFile = article.isLegacySingleFile ? '02-draft.md' : '01-topic.md';
      void flushFileSave(targetFile, fileContent(targetFile), { title: trimmed });
    }
  };

  const flushAllDirty = async () => {
    for (const [fName, isDirty] of Object.entries(dirtyFiles)) {
      if (isDirty) {
        await flushFileSave(fName);
      }
    }
    await flushStage3Feedback();
  };

  const handleSwitchStage = async (nextStage: StageId) => {
    await flushAllDirty();
    setStage(nextStage);
  };

  const handleBack = async () => {
    await flushAllDirty();
    await onBackOverview();
  };

  // Stage 03 handlers
  const activeStage3Version = stage3Local.activeVersion;
  const activeVersionKey = String(activeStage3Version);
  const activeStage3Meta = useMemo(
    () => stage3Local.versions.find((v) => v.version === activeStage3Version) ?? null,
    [stage3Local.versions, activeStage3Version],
  );
  const activeStage3Markdown = useMemo(() => {
    if (activeStage3Version === 0) return fileContent('02-draft.md');
    const targetFile = activeStage3Meta?.file || '03-polished.md';
    return fileContent(targetFile) || fileContent('03-polished.md');
  }, [activeStage3Meta, activeStage3Version, fileContent]);

  const activeStage3Annotations = stage3Local.annotationsByVersion[activeVersionKey] ?? [];
  const activeStage3GeneralFeedback = stage3Local.generalFeedbackByVersion[activeVersionKey] ?? '';

  const handleSelectStage3Version = async (ver: number) => {
    await flushStage3Feedback(activeStage3Version);
    setActiveAnnotationId(null);
    setStage3Local((prev) => ({ ...prev, activeVersion: ver }));
    setSaveState('saving');
    try {
      await onSaveStage3State(article.id, { activeVersion: ver });
      setSaveState('saved');
    } catch {
      setSaveState('idle');
    }
  };

  const handleChangeGeneralFeedback = (nextText: string) => {
    const ver = stage3Local.activeVersion;
    const key = String(ver);
    feedbackDirtyRef.current = true;
    setSaveState('idle');
    setStage3Local((prev) => ({
      ...prev,
      generalFeedbackByVersion: {
        ...prev.generalFeedbackByVersion,
        [key]: nextText,
      },
    }));

    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      void flushStage3Feedback(ver, nextText);
    }, 600);
  };

  const persistAnnotationsList = async (ver: number, nextList: Stage3Annotation[]) => {
    const key = String(ver);
    setStage3Local((prev) => ({
      ...prev,
      annotationsByVersion: {
        ...prev.annotationsByVersion,
        [key]: nextList,
      },
    }));
    setSaveState('saving');
    try {
      await onSaveStage3State(article.id, {
        activeVersion: ver,
        version: ver,
        annotations: nextList,
      });
      setSaveState('saved');
    } catch {
      setSaveState('idle');
    }
  };

  const handleAddAnnotation = (draft: DraftSelectionAnchor, comment: string) => {
    const nowIso = new Date().toISOString();
    const newAnno: Stage3Annotation = {
      id: `anno_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      version: activeStage3Version,
      quote: draft.quote,
      prefix: draft.prefix,
      suffix: draft.suffix,
      blockIndex: draft.blockIndex,
      comment,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const nextList = [...activeStage3Annotations, newAnno];
    setActiveAnnotationId(newAnno.id);
    void persistAnnotationsList(activeStage3Version, nextList);
  };

  const handleUpdateAnnotationComment = (id: string, comment: string) => {
    const nowIso = new Date().toISOString();
    const nextList = activeStage3Annotations.map((a) =>
      a.id === id ? { ...a, comment, updatedAt: nowIso } : a,
    );
    void persistAnnotationsList(activeStage3Version, nextList);
  };

  const handleDeleteAnnotation = (id: string) => {
    const nextList = activeStage3Annotations.filter((a) => a.id !== id);
    if (activeAnnotationId === id) {
      setActiveAnnotationId(null);
    }
    void persistAnnotationsList(activeStage3Version, nextList);
  };

  const handleJumpToAnnotation = (id: string) => {
    setActiveAnnotationId(id);
    setJumpRequestTick((t) => t + 1);
  };

  const handleStartStage3Revision = async (model: AiModelAlias) => {
    await flushAllDirty();
    await onRunStage3Revision({
      articleId: article.id,
      sourceVersion: activeStage3Version,
      generalFeedback: activeStage3GeneralFeedback,
      annotations: activeStage3Annotations,
      model,
    });
  };

  const activeCanvasFile = useMemo(() => {
    if (article.isLegacySingleFile) {
      return stage === '02' ? '02-draft.md' : '';
    }
    if (stage === '01') return '01-topic.md';
    if (stage === '02') return '02-draft.md';
    if (stage === '03') return '';
    return selectedDerivativeFile;
  }, [article.isLegacySingleFile, selectedDerivativeFile, stage]);

  const activeCanvasContent = activeCanvasFile ? fileContent(activeCanvasFile) : '';
  const hasAnyDirty = Object.values(dirtyFiles).some(Boolean);
  const isStage3Preview = !article.isLegacySingleFile && stage === '03';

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
                  ) : stage3Local.versions.length > 0 ? (
                    `v${stage3Local.versions.length}`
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

          {/* Lower Section: Stage Controls */}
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

            {stage === '01' && !article.isLegacySingleFile && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ width: '100%' }}
                onClick={() => void handleSwitchStage('02')}
              >
                去写 02 初稿 →
              </button>
            )}

            {stage === '02' && !article.isLegacySingleFile && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ width: '100%' }}
                onClick={() => void handleSwitchStage('03')}
              >
                进入 03 AI 审阅润色 →
              </button>
            )}

            {isStage3Preview && (
              <StageReviewSidebarControls
                stage3={stage3Local}
                hasDraft={Boolean(fileContent('02-draft.md').trim())}
                defaultModel={defaultModel}
                runningJob={runningJob}
                canSendMessage={canSendMessage}
                lastFallbackPrompt={lastFallbackPrompt}
                activeAnnotationId={activeAnnotationId}
                onSelectVersion={(v) => void handleSelectStage3Version(v)}
                onJumpToAnnotation={handleJumpToAnnotation}
                onDeleteAnnotation={handleDeleteAnnotation}
                onStartRevision={handleStartStage3Revision}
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
          </div>
        </aside>

        {/* Right Main Canvas */}
        <main className="workbench-main">
          <div className="stage-section">
            {article.isLegacySingleFile && stage !== '02' ? (
              <div className="stage-column">
                <div className="pure-empty-note">
                  该文章为根目录单文件，请点击左侧「一键升级为四阶段目录」以解锁此阶段。
                </div>
              </div>
            ) : isStage3Preview ? (
              <Stage3PreviewCanvas
                articleTitle={article.title}
                markdown={activeStage3Markdown}
                activeVersionMeta={activeStage3Meta}
                activeVersionNumber={activeStage3Version}
                annotations={activeStage3Annotations}
                generalFeedback={activeStage3GeneralFeedback}
                activeAnnotationId={activeAnnotationId}
                jumpRequestTick={jumpRequestTick}
                onChangeGeneralFeedback={handleChangeGeneralFeedback}
                onBlurGeneralFeedback={() => void flushStage3Feedback()}
                onAddAnnotation={handleAddAnnotation}
                onUpdateAnnotationComment={handleUpdateAnnotationComment}
                onDeleteAnnotation={handleDeleteAnnotation}
                onSelectAnnotation={setActiveAnnotationId}
              />
            ) : (
              <div className="stage-column">
                <input
                  className="pure-inline-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={commitTitleIfChanged}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTitleIfChanged();
                      editorTextareaRef.current?.focus();
                    }
                  }}
                  placeholder="未命名文章"
                  aria-label="文章标题"
                />

                {stage === '04' && !selectedDerivativeFile ? (
                  <div className="pure-empty-note">
                    请在左侧「04 衍生版本」点击「+ 新建」，创建英文版或其它衍生稿后直接在此写作。
                  </div>
                ) : (
                  <MarkdownEditor
                    textareaRef={editorTextareaRef}
                    value={activeCanvasContent}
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
                          : `开始编辑 ${selectedDerivativeFile}...`
                    }
                  />
                )}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};
