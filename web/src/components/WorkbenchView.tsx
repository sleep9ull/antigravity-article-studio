import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiActionType,
  AiJobRecord,
  AiModelAlias,
  ArticleDetail,
  ArticleMetadataPatch,
  PlatformId,
  Stage3Annotation,
  Stage3RevisionMode,
  Stage3State,
  StageId,
} from '../types';
import { MarkdownEditor } from './MarkdownEditor';
import { countMarkdownWords } from '../utils/markdown';
import { Stage1ArtifactCanvas } from './Stage1ArtifactCanvas';
import { Stage2ReferencePane } from './Stage2ReferencePane';
import {
  type DerivativeSourceStage,
  StageDerivativesSidebarControls,
} from './StageDerivativesPanel';
import { PLATFORM_DEFS, StageOutputsSidebarControls } from './StageOutputsPanel';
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
  onRunStage3Diagnosis: (params: {
    articleId: string;
    sourceVersion: number;
    model: AiModelAlias;
  }) => Promise<void>;
  onRunStage3Revision: (params: {
    articleId: string;
    sourceVersion: number;
    generalFeedback: string;
    annotations: Stage3Annotation[];
    mode?: Stage3RevisionMode;
    model: AiModelAlias;
  }) => Promise<void>;
  onPromoteToFinal: (articleId: string, sourceVersion: number) => Promise<void>;
  onSyncMarkdownOutput: (articleId: string, sourceFile: string) => Promise<void>;
  onCreateDerivative: (params: {
    articleId: string;
    slug: string;
    runAiImmediately: boolean;
    sourceStage: DerivativeSourceStage;
    instructions: string;
    model: AiModelAlias;
  }) => Promise<string | null>;
  onDeleteDerivative: (articleId: string, file: string) => Promise<void>;
  onDeleteStage1Artifact: (articleId: string, file: string) => Promise<void>;
  onUpgradeLegacy: (articleId: string) => Promise<void>;
  onOpenInObsidian: (targetPath: string) => Promise<void>;
  onRunAi: (params: {
    articleId: string;
    action: AiActionType;
    targetFile?: string;
    platform?: PlatformId;
    sourceFile?: string;
    instructions?: string;
    model: AiModelAlias;
  }) => Promise<void>;
  onStageChange?: (stage: StageId) => void;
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
  onRunStage3Diagnosis,
  onRunStage3Revision,
  onPromoteToFinal,
  onSyncMarkdownOutput,
  onCreateDerivative,
  onDeleteDerivative,
  onDeleteStage1Artifact,
  onUpgradeLegacy,
  onRunAi,
  onStageChange,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const { article, files } = detail;
  const stage1Artifacts = useMemo(() => detail.stage1Artifacts ?? [], [detail.stage1Artifacts]);
  const [stage, setStage] = useState<StageId>(initialStage);
  const [stage2RefOpen, setStage2RefOpen] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<PlatformId>('x');
  const [selectedStage1ArtifactId, setSelectedStage1ArtifactId] = useState<string | null>(
    () => stage1Artifacts[0]?.id ?? null,
  );
  const prevStage1ArtifactIdsRef = useRef<Set<string>>(
    new Set(stage1Artifacts.map((a) => a.id)),
  );

  const derivativeFiles = useMemo(
    () =>
      files.filter(
        (f) =>
          f.file.startsWith('05-') ||
          (f.file.startsWith('04-') && f.file !== '04-final.md' && f.file !== '04-audit.md'),
      ),
    [files],
  );
  const platformFiles = useMemo(
    () => files.filter((f) => f.file.startsWith('06-')),
    [files],
  );

  const [selectedDerivativeFile, setSelectedDerivativeFile] = useState<string>(
    derivativeFiles[0]?.file ?? '',
  );
  const [isSpeaking, setIsSpeaking] = useState(false);
  const speechAvailable =
    typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined';

  useEffect(() => {
    if (stage !== '04' && speechAvailable) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
    }
  }, [stage, speechAvailable]);

  useEffect(() => {
    return () => {
      if (speechAvailable) {
        window.speechSynthesis.cancel();
      }
    };
  }, [speechAvailable]);

  const [title, setTitle] = useState(article.title);
  const [draftsMap, setDraftsMap] = useState<Record<string, string>>({});
  const [dirtyFiles, setDirtyFiles] = useState<Record<string, boolean>>({});
  const draftsMapRef = useRef<Record<string, string>>({});
  const dirtyFilesRef = useRef<Record<string, boolean>>({});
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
      dirtyFilesRef.current = {};
      draftsMapRef.current = {};
      setDirtyFiles({});
      setSaveState('idle');
      setStage2RefOpen(false);
      setActiveAnnotationId(null);
      feedbackDirtyRef.current = false;
    }

    setTitle(article.title);
    const nextArtifacts = detail.stage1Artifacts ?? [];
    const nextArtifactIds = new Set(nextArtifacts.map((a) => a.id));
    if (isNewArticle) {
      setSelectedStage1ArtifactId(nextArtifacts[0]?.id ?? null);
    } else {
      const newlyArrived = nextArtifacts.find((a) => !prevStage1ArtifactIdsRef.current.has(a.id));
      if (newlyArrived) {
        setSelectedStage1ArtifactId(newlyArrived.id);
      } else {
        setSelectedStage1ArtifactId((prevId) =>
          prevId && nextArtifactIds.has(prevId) ? prevId : (nextArtifacts[0]?.id ?? null),
        );
      }
    }
    prevStage1ArtifactIdsRef.current = nextArtifactIds;

    const prevDrafts = draftsMapRef.current;
    const nextDrafts: Record<string, string> = {};
    for (const f of files) {
      nextDrafts[f.file] =
        !isNewArticle && dirtyFilesRef.current[f.file]
          ? (prevDrafts[f.file] ?? f.content)
          : f.content;
    }
    draftsMapRef.current = nextDrafts;
    setDraftsMap(nextDrafts);

    if (detail.stage3) {
      setStage3Local((prev) => {
        if (isNewArticle || !feedbackDirtyRef.current) {
          return detail.stage3!;
        }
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
      const contentToSave = overrideContent ?? draftsMapRef.current[fileName] ?? fileContent(fileName);
      setSaveState('saving');
      try {
        await onSaveStage(article.id, fileName, contentToSave, metadataPatch);
        const latestContent = draftsMapRef.current[fileName] ?? contentToSave;
        if (latestContent === contentToSave) {
          dirtyFilesRef.current = { ...dirtyFilesRef.current, [fileName]: false };
          setDirtyFiles((prev) => ({ ...prev, [fileName]: false }));
          setSaveState('saved');
        } else {
          dirtyFilesRef.current = { ...dirtyFilesRef.current, [fileName]: true };
          setDirtyFiles((prev) => ({ ...prev, [fileName]: true }));
          setSaveState('idle');
        }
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
    draftsMapRef.current = { ...draftsMapRef.current, [fileName]: nextContent };
    dirtyFilesRef.current = { ...dirtyFilesRef.current, [fileName]: true };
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
    for (const [fName, isDirty] of Object.entries(dirtyFilesRef.current)) {
      if (isDirty) {
        await flushFileSave(fName);
      }
    }
    await flushStage3Feedback();
  };

  const handleSwitchStage = async (nextStage: StageId) => {
    await flushAllDirty();
    setStage(nextStage);
    onStageChange?.(nextStage);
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

  const handleClearAllAnnotations = () => {
    if (activeStage3Annotations.length === 0) return;
    setActiveAnnotationId(null);
    void persistAnnotationsList(activeStage3Version, []);
  };

  const handleJumpToAnnotation = (id: string) => {
    setActiveAnnotationId(id);
    setJumpRequestTick((t) => t + 1);
  };

  const handleRunStage3Diagnosis = async (model: AiModelAlias) => {
    await flushAllDirty();
    await onRunStage3Diagnosis({
      articleId: article.id,
      sourceVersion: activeStage3Version,
      model,
    });
  };

  const handleStartStage3Revision = async (
    model: AiModelAlias,
    mode: Stage3RevisionMode,
  ) => {
    await flushAllDirty();
    await onRunStage3Revision({
      articleId: article.id,
      sourceVersion: activeStage3Version,
      generalFeedback: activeStage3GeneralFeedback,
      annotations: activeStage3Annotations,
      mode,
      model,
    });
  };

  const handleToggleReadAloud = () => {
    if (!speechAvailable) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const raw = fileContent('04-final.md')
      .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[#>*_`~|-]+/g, ' ')
      .trim();
    if (!raw) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(raw);
    utterance.lang = /[\u4E00-\u9FFF]/.test(raw) ? 'zh-CN' : 'en-US';
    utterance.rate = 1.05;
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const handlePromoteToFinal = async (sourceVer: number) => {
    await flushAllDirty();
    await onPromoteToFinal(article.id, sourceVer);
    setStage('04');
    onStageChange?.('04');
  };

  const activePlatformDef =
    PLATFORM_DEFS.find((p) => p.id === selectedPlatform) ?? PLATFORM_DEFS[0];

  const stage6SourceOptions = useMemo(() => {
    const candidates: Array<{ file: string; label: string }> = [
      { file: '04-final.md', label: '04 定稿' },
      { file: '03-polished.md', label: '03 审核' },
      ...derivativeFiles.map((d) => ({ file: d.file, label: d.label })),
      { file: '02-draft.md', label: '02 初稿' },
    ];
    return candidates
      .map((c) => {
        const text = fileContent(c.file);
        const wc = files.find((f) => f.file === c.file)?.wordCount ?? 0;
        return { ...c, hasText: Boolean(text.trim()), wordCount: wc };
      })
      .filter((c) => c.hasText);
  }, [derivativeFiles, fileContent, files]);

  const activeStage1Artifact = useMemo(
    () =>
      stage === '01'
        ? stage1Artifacts.find((a) => a.id === selectedStage1ArtifactId) ??
          stage1Artifacts[0] ??
          null
        : null,
    [stage, selectedStage1ArtifactId, stage1Artifacts],
  );

  const stage1RunningAction =
    runningJob?.action === 'topic_feedback' ||
    runningJob?.action === 'topic_sharpen_claim' ||
    runningJob?.action === 'topic_research_evidence'
      ? runningJob.action
      : null;
  const hasStage1Artifacts = stage1Artifacts.length > 0;

  const draftStats = useMemo(
    () => countMarkdownWords(fileContent('02-draft.md')),
    [fileContent],
  );
  const activeCanvasFile = useMemo(() => {
    if (article.isLegacySingleFile) {
      return stage === '02' ? '02-draft.md' : '';
    }
    if (stage === '01') return '01-topic.md';
    if (stage === '02') return '02-draft.md';
    if (stage === '03') return '';
    if (stage === '04') return '04-final.md';
    if (stage === '05') return selectedDerivativeFile;
    return activePlatformDef.file;
  }, [activePlatformDef.file, article.isLegacySingleFile, selectedDerivativeFile, stage]);

  const activeCanvasContent = activeCanvasFile ? fileContent(activeCanvasFile) : '';
  const hasAnyDirty = Object.values(dirtyFiles).some(Boolean);
  const isStage3Preview = !article.isLegacySingleFile && stage === '03';
  const hasFinalContent = Boolean(fileContent('04-final.md').trim());
  const hasPolishedContent = Boolean(fileContent('03-polished.md').trim());
  const hasDraftContent = Boolean(fileContent('02-draft.md').trim());

  return (
    <div className="workbench-shell">
      <div className="workbench-workspace">
        <aside className="workbench-sidebar" aria-label="写作流程与功能区">
          {/* Upper Section: Navigation & 6 Steps */}
          <div className="sidebar-top-block">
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
                  <span>选题</span>
                </span>
                <span className="step-meta">
                  {runningJob && runningJob.action.startsWith('topic_') ? (
                    <span className="spinner" />
                  ) : (
                    `${article.wordCounts.topic} 字`
                  )}
                </span>
              </button>

              <button
                type="button"
                className={`step-tab ${stage === '02' ? 'active' : ''} ${article.stages.draft ? 'done' : ''}`}
                onClick={() => void handleSwitchStage('02')}
              >
                <span className="step-tab-label">
                  <span className="step-num">02</span>
                  <span>初稿</span>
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
                  <span>审核</span>
                </span>
                <span className="step-meta">
                  {runningJob &&
                  (runningJob.action === 'stage3_diagnose' ||
                    runningJob.action === 'stage3_revise' ||
                    runningJob.action.includes('review') ||
                    runningJob.action.includes('polish')) ? (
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
                className={`step-tab ${stage === '04' ? 'active' : ''} ${article.stages.final ? 'done' : ''}`}
                onClick={() => void handleSwitchStage('04')}
              >
                <span className="step-tab-label">
                  <span className="step-num">04</span>
                  <span>定稿</span>
                </span>
                <span className="step-meta">
                  {runningJob && runningJob.action === 'final_slop_check' ? (
                    <span className="spinner" />
                  ) : (
                    `${article.wordCounts.final} 字`
                  )}
                </span>
              </button>

              <button
                type="button"
                className={`step-tab ${stage === '05' ? 'active' : ''} ${article.derivativeFiles.length > 0 ? 'done' : ''}`}
                onClick={() => void handleSwitchStage('05')}
              >
                <span className="step-tab-label">
                  <span className="step-num">05</span>
                  <span>衍生</span>
                </span>
                <span className="step-meta">
                  {runningJob && runningJob.action === 'generate_derivative' ? (
                    <span className="spinner" />
                  ) : (
                    `${article.derivativeFiles.length} 篇`
                  )}
                </span>
              </button>

              <button
                type="button"
                className={`step-tab ${stage === '06' ? 'active' : ''} ${article.stages.outputsCount > 0 ? 'done' : ''}`}
                onClick={() => void handleSwitchStage('06')}
              >
                <span className="step-tab-label">
                  <span className="step-num">06</span>
                  <span>发布</span>
                </span>
                <span className="step-meta">
                  {runningJob && runningJob.action === 'generate_platform_output' ? (
                    <span className="spinner" />
                  ) : (
                    `${article.stages.outputsCount}/4`
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* Lower Section: Scrollable Status/Lists + Bottom Action Footer */}
          <div className="sidebar-tools">
            {article.isLegacySingleFile && (
              <div className="sidebar-stage-container">
                <div className="sidebar-stage-scroll">
                  <div className="sidebar-warning-box">
                    <div>
                      当前为根目录单文件（{article.folderName}），升级后可使用完整六阶段流程。
                    </div>
                  </div>
                </div>
                <div className="sidebar-footer-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: '100%' }}
                    disabled={busy}
                    onClick={() => void onUpgradeLegacy(article.id)}
                  >
                    一键升级为多阶段目录
                  </button>
                </div>
              </div>
            )}

            {stage === '01' && !article.isLegacySingleFile && (
              <div className="sidebar-stage-container">
                <div className="sidebar-stage-scroll">
                  {stage1Artifacts.length > 0 ? (
                    <div className="field-group">
                      <div className="sidebar-section-title">
                        AI 产物历史 ({stage1Artifacts.length})
                      </div>
                      <div className="stage1-artifact-list">
                        {stage1Artifacts.map((item) => {
                          const isActive = activeStage1Artifact?.id === item.id;
                          const ts = Date.parse(item.createdAt || item.updatedAt);
                          const timeLabel = Number.isFinite(ts)
                            ? `${String(new Date(ts).getMonth() + 1).padStart(2, '0')}-${String(
                                new Date(ts).getDate(),
                              ).padStart(2, '0')} ${String(new Date(ts).getHours()).padStart(
                                2,
                                '0',
                              )}:${String(new Date(ts).getMinutes()).padStart(2, '0')}`
                            : '';
                          const modelLabel =
                            item.model === 'pro'
                              ? 'Pro'
                              : item.model === 'flash'
                                ? 'Flash'
                                : item.model === 'flash_lite'
                                  ? 'Flash Lite'
                                  : item.model;
                          const snippet = item.sourceTopicSnapshot.replace(/\s+/g, ' ').trim();
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={`stage1-artifact-item ${isActive ? 'active' : ''}`}
                              onClick={() => setSelectedStage1ArtifactId(item.id)}
                            >
                              <div className="stage3-version-top">
                                <strong>
                                  #{item.seq} ·{' '}
                                  {item.kind === 'feedback'
                                    ? '选题反馈'
                                    : item.kind === 'claim'
                                      ? '论点逼问'
                                      : '反例与弹药'}
                                </strong>
                                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                                  {item.wordCount.toLocaleString()} 字
                                </span>
                              </div>
                              <div className="stage3-version-lineage">
                                {timeLabel && <span>{timeLabel}</span>}
                                {modelLabel && <span>· {modelLabel}</span>}
                              </div>
                              {snippet && <div className="stage1-artifact-snippet">{snippet}</div>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="sidebar-status-card">
                      <div className="sidebar-status-row">
                        <span>当前状态</span>
                        <strong>构思选题</strong>
                      </div>
                      <div className="sidebar-status-note">
                        写下标题与核心观点后，点击下方按钮生成完整选题反馈，右栏将实时呈现多轮对比结果。
                      </div>
                    </div>
                  )}

                  {lastFallbackPrompt && (
                    <div className="sidebar-fallback-box">
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        可通过对话执行或复制 Prompt：
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {canSendMessage && (
                          <button
                            type="button"
                            className="btn btn-info btn-sm"
                            onClick={() => onSendChatPrompt(lastFallbackPrompt)}
                          >
                            发送到对话
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onCopyText(lastFallbackPrompt, 'Stage 01 Prompt')}
                        >
                          复制 Prompt
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={onClearFallbackPrompt}
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="sidebar-footer-actions">
                  <button
                    type="button"
                    className={`btn btn-sm ${hasStage1Artifacts ? '' : 'btn-primary'}`}
                    style={{ width: '100%' }}
                    disabled={busy || Boolean(runningJob)}
                    onClick={async () => {
                      await flushAllDirty();
                      await onRunAi({
                        articleId: article.id,
                        action: 'topic_feedback',
                        model: defaultModel,
                      });
                    }}
                    title="基于当前标题与核心观点生成完整只读选题反馈，不改动原稿"
                  >
                    {stage1RunningAction ? (
                      <>
                        <span className="spinner" />
                        <span>生成选题反馈中…</span>
                      </>
                    ) : hasStage1Artifacts ? (
                      '再次生成选题反馈'
                    ) : (
                      '生成选题反馈'
                    )}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${hasStage1Artifacts ? 'btn-primary' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => void handleSwitchStage('02')}
                  >
                    去写 02 初稿 →
                  </button>
                </div>
              </div>
            )}

            {stage === '02' && !article.isLegacySingleFile && (
              <div className="sidebar-stage-container">
                <div className="sidebar-stage-scroll">
                  <div className="sidebar-status-card">
                    <div className="sidebar-status-row">
                      <span>当前字数</span>
                      <strong>{draftStats.total.toLocaleString()} 字</strong>
                    </div>
                    <div className="sidebar-status-row">
                      <span>预计阅读</span>
                      <span>
                        {draftStats.readingMinutes > 0 ? `${draftStats.readingMinutes} 分钟` : '—'}
                      </span>
                    </div>
                    <div className="sidebar-status-row">
                      <span>写稿模式</span>
                      <span>人类原创保护</span>
                    </div>
                    <div className="sidebar-status-note">
                      初稿受防覆写保护。需要对照选题结论时，可点击右上角「选题参考」展开右栏。
                    </div>
                  </div>
                </div>

                <div className="sidebar-footer-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => void handleSwitchStage('03')}
                  >
                    进入 03 审核 →
                  </button>
                </div>
              </div>
            )}

            {isStage3Preview && (
              <StageReviewSidebarControls
                stage3={stage3Local}
                hasDraft={hasDraftContent}
                defaultModel={defaultModel}
                runningJob={runningJob}
                canSendMessage={canSendMessage}
                lastFallbackPrompt={lastFallbackPrompt}
                activeAnnotationId={activeAnnotationId}
                onSelectVersion={(v) => void handleSelectStage3Version(v)}
                onJumpToAnnotation={handleJumpToAnnotation}
                onDeleteAnnotation={handleDeleteAnnotation}
                onClearAllAnnotations={handleClearAllAnnotations}
                onRunDiagnosis={handleRunStage3Diagnosis}
                onStartRevision={handleStartStage3Revision}
                onPromoteToFinal={handlePromoteToFinal}
                onSendChatPrompt={onSendChatPrompt}
                onCopyText={onCopyText}
                onClearFallbackPrompt={onClearFallbackPrompt}
              />
            )}

            {stage === '04' && !article.isLegacySingleFile && (
              <div className="sidebar-stage-container">
                <div className="sidebar-stage-scroll">
                  <div className="stage-helper-group">
                    <div className="sidebar-section-title">04 定稿来源与自检</div>
                    {(hasPolishedContent || stage3Local.versions.length > 0) && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ width: '100%' }}
                        disabled={busy}
                        onClick={() =>
                          void onPromoteToFinal(
                            article.id,
                            activeStage3Version > 0
                              ? activeStage3Version
                              : stage3Local.versions[stage3Local.versions.length - 1]?.version ?? 1,
                          )
                        }
                      >
                        从 03 审核导入定稿
                      </button>
                    )}
                    {!hasFinalContent && hasDraftContent && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ width: '100%' }}
                        disabled={busy}
                        onClick={() => void onPromoteToFinal(article.id, 0)}
                      >
                        从 02 初稿导入定稿
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ width: '100%' }}
                      disabled={!speechAvailable || !hasFinalContent}
                      onClick={handleToggleReadAloud}
                      title={
                        speechAvailable
                          ? '使用浏览器语音朗读定稿，用耳朵发现卡顿句子'
                          : '当前运行环境不支持语音朗读'
                      }
                    >
                      {isSpeaking ? '停止朗读' : '朗读检查（Read Aloud）'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ width: '100%' }}
                      disabled={!hasFinalContent || busy || Boolean(runningJob)}
                      onClick={async () => {
                        await flushAllDirty();
                        await onRunAi({
                          articleId: article.id,
                          action: 'final_slop_check',
                          model: defaultModel,
                        });
                      }}
                      title="AI 只出体检结论，不改写定稿"
                    >
                      {runningJob?.action === 'final_slop_check' ? (
                        <>
                          <span className="spinner" />
                          <span>自检中…</span>
                        </>
                      ) : (
                        '人味 / AI 味自检'
                      )}
                    </button>
                  </div>

                  {fileContent('04-audit.md').trim() && (
                    <div className="stage4-audit-box">
                      <div className="stage4-audit-header">
                        <span>自检结论</span>
                        <button
                          type="button"
                          className="stage3-clear-all-btn"
                          onClick={() => void onSaveStage(article.id, '04-audit.md', '')}
                        >
                          清空
                        </button>
                      </div>
                      <div className="stage4-audit-content">
                        {fileContent('04-audit.md').trim()}
                      </div>
                    </div>
                  )}

                  {lastFallbackPrompt && (
                    <div className="sidebar-fallback-box">
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        可通过对话执行或复制自检 Prompt：
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {canSendMessage && (
                          <button
                            type="button"
                            className="btn btn-info btn-sm"
                            onClick={() => onSendChatPrompt(lastFallbackPrompt)}
                          >
                            发送到对话
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onCopyText(lastFallbackPrompt, 'Stage 04 自检 Prompt')}
                        >
                          复制 Prompt
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={onClearFallbackPrompt}
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="sidebar-footer-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => void handleSwitchStage('05')}
                  >
                    进入 05 衍生 →
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => void handleSwitchStage('06')}
                  >
                    进入 06 发布 →
                  </button>
                </div>
              </div>
            )}

            {stage === '05' && !article.isLegacySingleFile && (
              <StageDerivativesSidebarControls
                derivativeFiles={derivativeFiles}
                selectedFile={selectedDerivativeFile}
                hasFinal={hasFinalContent}
                hasPolished={hasPolishedContent}
                hasDraft={hasDraftContent}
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
                    sourceFile: sourceStage,
                    instructions,
                    model,
                  });
                }}
                onGoStage6={() => void handleSwitchStage('06')}
                onSendChatPrompt={onSendChatPrompt}
                onCopyText={onCopyText}
                onClearFallbackPrompt={onClearFallbackPrompt}
              />
            )}

            {stage === '06' && !article.isLegacySingleFile && (
              <StageOutputsSidebarControls
                selectedPlatform={selectedPlatform}
                platformFiles={platformFiles}
                sourceOptions={stage6SourceOptions}
                activePlatformContent={activeCanvasContent}
                defaultModel={defaultModel}
                runningJob={runningJob}
                canSendMessage={canSendMessage}
                lastFallbackPrompt={lastFallbackPrompt}
                onSelectPlatform={(p) => {
                  void flushAllDirty();
                  setSelectedPlatform(p);
                }}
                onSyncMarkdownDirect={async (src) => {
                  await flushAllDirty();
                  await onSyncMarkdownOutput(article.id, src);
                }}
                onRunPlatformAi={async ({ platform, sourceFile, instructions, model }) => {
                  await flushAllDirty();
                  await onRunAi({
                    articleId: article.id,
                    action: 'generate_platform_output',
                    platform,
                    sourceFile,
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
          {stage === '01' && !article.isLegacySingleFile ? (
            <div className="stage1-split">
              <section className="stage1-editor-pane">
                <div className="stage1-pane-inner">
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
                  <MarkdownEditor
                    textareaRef={editorTextareaRef}
                    value={fileContent('01-topic.md')}
                    onChange={(next) => handleFileChange('01-topic.md', next)}
                    onSave={() => void flushFileSave('01-topic.md')}
                    placeholder="围绕标题简要展开：核心观点、写作动机或灵感记录..."
                  />
                </div>
              </section>

              <section className="stage1-artifact-pane">
                <Stage1ArtifactCanvas
                  artifact={activeStage1Artifact}
                  runningAction={stage1RunningAction}
                  onCopyMarkdown={onCopyText}
                  onDeleteArtifact={(file) => onDeleteStage1Artifact(article.id, file)}
                />
              </section>
            </div>
          ) : stage === '02' && !article.isLegacySingleFile ? (
            <div className={`stage2-split ${stage2RefOpen ? 'with-ref' : ''}`}>
              <button
                type="button"
                className={`btn btn-sm stage2-ref-fab ${stage2RefOpen ? 'hidden' : ''}`}
                tabIndex={stage2RefOpen ? -1 : 0}
                aria-hidden={stage2RefOpen}
                onClick={() => setStage2RefOpen(true)}
                title="展开 01 选题参考对照"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <line x1="15" y1="4" x2="15" y2="20" />
                </svg>
                <span>
                  选题参考{stage1Artifacts.length > 0 ? ` (${stage1Artifacts.length})` : ''}
                </span>
              </button>

              <section className="stage2-editor-pane">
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
                  <MarkdownEditor
                    textareaRef={editorTextareaRef}
                    value={fileContent('02-draft.md')}
                    onChange={(next) => handleFileChange('02-draft.md', next)}
                    onSave={() => void flushFileSave('02-draft.md')}
                    placeholder="开始写作你的人类完整初稿（02-draft.md）..."
                  />
                </div>
              </section>

              <aside
                className={`stage2-ref-pane ${stage2RefOpen ? 'open' : ''}`}
                aria-label="01 选题参考对照"
                aria-hidden={!stage2RefOpen}
              >
                <Stage2ReferencePane
                  key={article.id}
                  topicMarkdown={fileContent('01-topic.md')}
                  artifacts={stage1Artifacts}
                  onClose={() => setStage2RefOpen(false)}
                />
              </aside>
            </div>
          ) : (
            <div className="stage-section">
              {article.isLegacySingleFile && stage !== '02' ? (
                <div className="stage-column">
                  <div className="pure-empty-note">
                    该文章为根目录单文件，请点击左侧「一键升级为多阶段目录」以解锁此阶段。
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
                  {stage === '06' && (
                    <div className="stage6-badge-row">
                      <span className="stage3-version-pill">
                        06 · {activePlatformDef.label} ({activePlatformDef.desc})
                      </span>
                    </div>
                  )}

                  <input
                    className="pure-inline-title"
                    style={stage === '06' ? { paddingTop: 10 } : undefined}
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

                  {stage === '05' && !selectedDerivativeFile ? (
                    <div className="pure-empty-note">
                      请在左侧「05 衍生版本」点击「+ 新建」，创建英文版、摘要或其它衍生稿后直接在此写作。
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
                        stage === '02'
                          ? '开始写作你的人类完整初稿（02-draft.md）...'
                          : stage === '04'
                            ? '这里保存文章的最终定稿（04-final.md），可从左侧「03 审核」直接导入或手动精修...'
                            : stage === '05'
                              ? `开始编辑 ${selectedDerivativeFile}...`
                              : `这里显示「${activePlatformDef.label}」平台发布稿（${activePlatformDef.file}），点击左侧生成或直接微调...`
                      }
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
