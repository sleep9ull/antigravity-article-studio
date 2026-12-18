import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  AiJobRecord,
  AiModelAlias,
  Stage3Annotation,
  Stage3AnnotationCategory,
  Stage3RevisionMode,
  Stage3State,
  Stage3VersionMeta,
} from '../types';
import { type PendingHighlight, renderAnnotatedMarkdownHtml } from '../utils/markdown';

const CATEGORY_LABELS: Record<Stage3AnnotationCategory, string> = {
  fluff: '去废话',
  structure: '重组',
  logic: '补因果',
  specificity: '补一手细节',
  slop: '反AI味',
};

export interface DraftSelectionAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  blockIndex: number;
  topOffset: number;
}

interface StageReviewSidebarControlsProps {
  stage3: Stage3State;
  hasDraft: boolean;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  activeAnnotationId: string | null;
  onSelectVersion: (version: number) => void;
  onJumpToAnnotation: (id: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onClearAllAnnotations: () => void;
  onRunDiagnosis: (model: AiModelAlias) => Promise<void>;
  onStartRevision: (model: AiModelAlias, mode: Stage3RevisionMode) => Promise<void>;
  onPromoteToFinal: (sourceVersion: number) => Promise<void>;
  onSendChatPrompt: (prompt: string) => Promise<void>;
  onCopyText: (text: string, label: string) => Promise<void>;
  onClearFallbackPrompt: () => void;
}

function formatLineageLabel(v: Stage3VersionMeta): string {
  if (v.parentVersion === null) return '来自 02 初稿';
  return `来自 第 ${v.parentVersion} 版`;
}

export const StageReviewSidebarControls: React.FC<StageReviewSidebarControlsProps> = ({
  stage3,
  hasDraft,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  activeAnnotationId,
  onSelectVersion,
  onJumpToAnnotation,
  onDeleteAnnotation,
  onClearAllAnnotations,
  onRunDiagnosis,
  onStartRevision,
  onPromoteToFinal,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const [model, setModel] = useState<AiModelAlias>(defaultModel);
  const [revisionMode, setRevisionMode] = useState<Stage3RevisionMode>('reorganize');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const activeAnnotations = useMemo(
    () => stage3.annotationsByVersion[String(stage3.activeVersion)] ?? [],
    [stage3.annotationsByVersion, stage3.activeVersion],
  );

  useEffect(() => {
    setConfirmClearAll(false);
  }, [stage3.activeVersion, activeAnnotations.length]);

  const nextVersionNumber = useMemo(() => {
    const maxVer = stage3.versions.reduce((max, v) => Math.max(max, v.version), 0);
    return maxVer + 1;
  }, [stage3.versions]);

  const sourceLabel =
    stage3.activeVersion === 0 ? '02 初稿' : `第 ${stage3.activeVersion} 版`;

  return (
    <div className="sidebar-stage-container">
      <div className="sidebar-stage-scroll">
        {/* Version History */}
        <div className="field-group">
        <div className="sidebar-section-title">版本历史</div>
        {stage3.versions.length === 0 ? (
          <div className="stage3-version-list">
            <button
              type="button"
              className="stage3-version-item active"
              onClick={() => onSelectVersion(0)}
            >
              <div className="stage3-version-top">
                <strong>02 初稿基线</strong>
                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>基准</span>
              </div>
              <div className="stage3-version-lineage">尚未生成第 1 版润色稿</div>
            </button>
          </div>
        ) : (
          <div className="stage3-version-list">
            {stage3.versions.map((v) => {
              const isActive = stage3.activeVersion === v.version;
              const annoCount = (stage3.annotationsByVersion[String(v.version)] ?? []).length;
              return (
                <button
                  key={v.version}
                  type="button"
                  className={`stage3-version-item ${isActive ? 'active' : ''}`}
                  onClick={() => onSelectVersion(v.version)}
                >
                  <div className="stage3-version-top">
                    <strong>第 {v.version} 版</strong>
                    <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                      {v.wordCount.toLocaleString()} 字
                    </span>
                  </div>
                  <div className="stage3-version-lineage">
                    <span>{formatLineageLabel(v)}</span>
                    {annoCount > 0 && <span>· {annoCount} 条批注</span>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Annotations list for current version */}
      <div className="field-group">
        <div className="stage3-anno-section-header">
          <div className="sidebar-section-title">
            当前版本批注 {activeAnnotations.length > 0 ? `(${activeAnnotations.length})` : ''}
          </div>
          {confirmClearAll && activeAnnotations.length > 0 ? (
            <div className="stage3-clear-confirm-group">
              <button
                type="button"
                className="stage3-clear-all-btn danger"
                onClick={() => {
                  setConfirmClearAll(false);
                  onClearAllAnnotations();
                }}
              >
                确认清空
              </button>
              <button
                type="button"
                className="stage3-clear-all-btn"
                onClick={() => setConfirmClearAll(false)}
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="stage3-clear-all-btn"
              disabled={activeAnnotations.length === 0}
              onClick={() => setConfirmClearAll(true)}
              title="清空当前版本的所有批注标记"
            >
              清空所有标记
            </button>
          )}
        </div>
        {activeAnnotations.length === 0 ? (
          <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', lineHeight: 1.55 }}>
            在右侧预览区划选任意文字即可添加批注。
          </div>
        ) : (
          <div className="stage3-sidebar-anno-list">
            {activeAnnotations.map((anno, idx) => (
              <div
                key={anno.id}
                className={`stage3-sidebar-anno ${activeAnnotationId === anno.id ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="stage3-sidebar-anno-btn"
                  onClick={() => onJumpToAnnotation(anno.id)}
                >
                  <div className="stage3-sidebar-anno-head">
                    <span className="anno-index-badge">#{idx + 1}</span>
                    {anno.author === 'ai' && (
                      <span className="anno-ai-tag">
                        AI{anno.category ? ` · ${CATEGORY_LABELS[anno.category]}` : ''}
                      </span>
                    )}
                    <span className="stage3-sidebar-anno-quote">「{anno.quote}」</span>
                  </div>
                  <div className="stage3-sidebar-anno-comment">{anno.comment}</div>
                </button>
                <button
                  type="button"
                  className="stage3-sidebar-anno-del"
                  title="删除该批注"
                  onClick={() => onDeleteAnnotation(anno.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Two-beat Adversarial Diagnosis + Revision Settings */}
      <div className="field-group">
        <div className="sidebar-section-title">AI 审校设置</div>
        <select
          className="select"
          value={model}
          onChange={(e) => setModel(e.target.value as AiModelAlias)}
          aria-label="AI 模型"
        >
          <option value="pro">模型: Pro</option>
          <option value="flash">模型: Flash</option>
          <option value="flash_lite">模型: Flash Lite</option>
        </select>

        <select
          className="select"
          value={revisionMode}
          onChange={(e) => setRevisionMode(e.target.value as Stage3RevisionMode)}
          aria-label="修改模式"
        >
          <option value="reorganize">模式: 结构重组（反平滑）</option>
          <option value="targeted">模式: 仅按批注精修</option>
          <option value="cleanup_dictation">模式: 清理口述稿</option>
        </select>

        <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
          基于 {sourceLabel} → 生成 第 {nextVersionNumber} 版
        </div>

        {runningJob && (
          <div style={{ fontSize: 11.5, color: 'var(--text-info)', display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="spinner" />
            <span>正在生成 {runningJob.targetFile || `第 ${nextVersionNumber} 版`}…</span>
          </div>
        )}

        {lastFallbackPrompt && (
          <div className="sidebar-fallback-box">
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              可通过对话执行或复制修改指令：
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
                onClick={() => onCopyText(lastFallbackPrompt, 'Stage 03 修改 Prompt')}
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
      </div>

      <div className="sidebar-footer-actions">
        <button
          type="button"
          className="btn btn-sm"
          style={{ width: '100%' }}
          disabled={(!hasDraft && stage3.versions.length === 0) || Boolean(runningJob)}
          onClick={() => void onRunDiagnosis(model)}
          title="第 1 拍：AI 先诊断问题并在右侧生成批注，不改动正文"
        >
          {runningJob?.action === 'stage3_diagnose' ? (
            <>
              <span className="spinner" />
              <span>AI 诊断中…</span>
            </>
          ) : (
            'AI 诊断（生成批注）'
          )}
        </button>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          style={{ width: '100%' }}
          disabled={(!hasDraft && stage3.versions.length === 0) || Boolean(runningJob)}
          onClick={() => void onStartRevision(model, revisionMode)}
        >
          {runningJob && runningJob.action !== 'stage3_diagnose' ? (
            <>
              <span className="spinner" />
              <span>AI 修改中…</span>
            </>
          ) : (
            '开始修改'
          )}
        </button>

        <button
          type="button"
          className="btn btn-sm"
          style={{ width: '100%' }}
          disabled={(!hasDraft && stage3.versions.length === 0) || Boolean(runningJob)}
          onClick={() => void onPromoteToFinal(stage3.activeVersion)}
          title="将当前版本内容设为 04 定稿"
        >
          设为 04 定稿 →
        </button>
      </div>
    </div>
  );
};

interface Stage3PreviewCanvasProps {
  articleTitle: string;
  markdown: string;
  activeVersionMeta: Stage3VersionMeta | null;
  activeVersionNumber: number;
  annotations: Stage3Annotation[];
  generalFeedback: string;
  activeAnnotationId: string | null;
  jumpRequestTick: number;
  onChangeGeneralFeedback: (next: string) => void;
  onBlurGeneralFeedback: () => void;
  onAddAnnotation: (draft: DraftSelectionAnchor, comment: string) => void;
  onUpdateAnnotationComment: (id: string, comment: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onSelectAnnotation: (id: string | null) => void;
}

export const Stage3PreviewCanvas: React.FC<Stage3PreviewCanvasProps> = ({
  articleTitle,
  markdown,
  activeVersionMeta,
  activeVersionNumber,
  annotations,
  generalFeedback,
  activeAnnotationId,
  jumpRequestTick,
  onChangeGeneralFeedback,
  onBlurGeneralFeedback,
  onAddAnnotation,
  onUpdateAnnotationComment,
  onDeleteAnnotation,
  onSelectAnnotation,
}) => {
  const layoutRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const generalBoxRef = useRef<HTMLDivElement | null>(null);
  const feedbackRef = useRef<HTMLTextAreaElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [draftSelection, setDraftSelection] = useState<DraftSelectionAnchor | null>(null);
  const [draftComment, setDraftComment] = useState('');
  const [cardTops, setCardTops] = useState<Record<string, number>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  // Reset composer when switching versions
  useEffect(() => {
    setDraftSelection(null);
    setDraftComment('');
    setEditingId(null);
  }, [activeVersionNumber]);

  // Auto-grow general feedback textarea
  useLayoutEffect(() => {
    const el = feedbackRef.current;
    if (!el) return;
    const scrollParent = el.closest('.stage-section') as HTMLElement | null;
    const prevTop = scrollParent?.scrollTop ?? 0;
    el.style.height = '0px';
    el.style.height = `${Math.max(el.scrollHeight, 44)}px`;
    if (scrollParent) scrollParent.scrollTop = prevTop;
  }, [generalFeedback, activeVersionNumber]);

  const pendingHighlight: PendingHighlight | null = useMemo(() => {
    if (!draftSelection) return null;
    return {
      id: '__pending_draft__',
      quote: draftSelection.quote,
      prefix: draftSelection.prefix,
      suffix: draftSelection.suffix,
    };
  }, [draftSelection]);

  const annotatedHtml = useMemo(
    () => renderAnnotatedMarkdownHtml(markdown, annotations, pendingHighlight),
    [markdown, annotations, pendingHighlight],
  );

  // Highlight active <mark> in DOM without rewriting HTML string
  useEffect(() => {
    const previewEl = previewRef.current;
    if (!previewEl) return;
    const marks = previewEl.querySelectorAll('mark.as-anno-mark');
    marks.forEach((m) => {
      const id = m.getAttribute('data-anno-id');
      if (id && id === activeAnnotationId) {
        m.classList.add('active');
      } else {
        m.classList.remove('active');
      }
    });
  }, [activeAnnotationId, annotatedHtml]);

  // Scroll smoothly to requested annotation from sidebar
  useEffect(() => {
    if (!activeAnnotationId || jumpRequestTick === 0) return;
    const previewEl = previewRef.current;
    if (!previewEl) return;
    const target = previewEl.querySelector(
      `mark.as-anno-mark[data-anno-id="${CSS.escape(activeAnnotationId)}"]`,
    );
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeAnnotationId, jumpRequestTick]);

  // Position margin cards beside their highlighted <mark> elements with collision avoidance
  const recomputePositions = useCallback(() => {
    const layoutEl = layoutRef.current;
    const previewEl = previewRef.current;
    if (!layoutEl || !previewEl) return;

    const layoutRect = layoutEl.getBoundingClientRect();
    const rawTargets: Array<{ id: string; top: number; heightHint: number }> = [];

    if (draftSelection) {
      rawTargets.push({
        id: '__draft__',
        top: draftSelection.topOffset,
        heightHint: 165,
      });
    }

    for (const anno of annotations) {
      const mark = previewEl.querySelector(
        `mark.as-anno-mark[data-anno-id="${CSS.escape(anno.id)}"]`,
      );
      if (mark instanceof HTMLElement) {
        const rect = mark.getBoundingClientRect();
        rawTargets.push({
          id: anno.id,
          top: Math.max(0, rect.top - layoutRect.top),
          heightHint: 98,
        });
      } else {
        rawTargets.push({ id: anno.id, top: 80, heightHint: 98 });
      }
    }

    rawTargets.sort((a, b) => a.top - b.top);
    const nextTops: Record<string, number> = {};
    const generalBoxEl = generalBoxRef.current;
    let minNextTop = generalBoxEl
      ? generalBoxEl.offsetTop + generalBoxEl.offsetHeight + 16
      : 0;
    for (const item of rawTargets) {
      const placed = Math.max(item.top, minNextTop);
      nextTops[item.id] = placed;
      minNextTop = placed + item.heightHint;
    }
    setCardTops(nextTops);
  }, [annotations, draftSelection]);

  useLayoutEffect(() => {
    recomputePositions();
  }, [recomputePositions, annotatedHtml, generalFeedback]);

  useEffect(() => {
    const layoutEl = layoutRef.current;
    if (!layoutEl || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => recomputePositions());
    observer.observe(layoutEl);
    return () => observer.disconnect();
  }, [recomputePositions]);

  const handlePreviewMouseUp = () => {
    const previewEl = previewRef.current;
    const layoutEl = layoutRef.current;
    if (!previewEl || !layoutEl) return;

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    if (!previewEl.contains(range.commonAncestorContainer)) return;

    const quote = range.toString().trim();
    if (!quote) return;

    const preRange = document.createRange();
    preRange.selectNodeContents(previewEl);
    preRange.setEnd(range.startContainer, range.startOffset);
    const prefix = preRange.toString().slice(-32);

    const postRange = document.createRange();
    postRange.selectNodeContents(previewEl);
    postRange.setStart(range.endContainer, range.endOffset);
    const suffix = postRange.toString().slice(0, 32);

    const blocks = Array.from(previewEl.children);
    let blockIndex = 0;
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].contains(range.startContainer)) {
        blockIndex = i;
        break;
      }
    }

    const selRect = range.getBoundingClientRect();
    const layoutRect = layoutEl.getBoundingClientRect();
    const topOffset = Math.max(12, selRect.top - layoutRect.top);

    setDraftSelection({
      quote,
      prefix,
      suffix,
      blockIndex,
      topOffset,
    });
    setDraftComment('');
    onSelectAnnotation(null);
  };

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const mark = target?.closest('mark.as-anno-mark');
    if (mark) {
      const id = mark.getAttribute('data-anno-id');
      if (id && id !== '__pending_draft__') {
        onSelectAnnotation(id);
      }
    }
  };

  const handleCommitDraft = () => {
    if (!draftSelection || !draftComment.trim()) return;
    onAddAnnotation(draftSelection, draftComment.trim());
    setDraftSelection(null);
    setDraftComment('');
    window.getSelection()?.removeAllRanges();
  };

  const versionBadgeText =
    activeVersionNumber === 0
      ? '02 初稿基线 · 预览批注模式'
      : `第 ${activeVersionNumber} 版 · ${
          activeVersionMeta?.parentVersion == null
            ? '来自 02 初稿'
            : `来自 第 ${activeVersionMeta.parentVersion} 版`
        }`;

  return (
    <div ref={layoutRef} className="stage3-layout">
      {/* Center 40-char Read-Only Editorial Column */}
      <div className="stage3-preview-col">
        <div className="stage3-header-block">
          <div className="stage3-version-pill">{versionBadgeText}</div>
          <h1 className="stage3-readonly-title">{articleTitle || '未命名文章'}</h1>
        </div>

        <div
          ref={previewRef}
          className="stage3-preview-body md-preview"
          onMouseUp={handlePreviewMouseUp}
          onClick={handlePreviewClick}
          dangerouslySetInnerHTML={{ __html: annotatedHtml }}
        />
      </div>

      {/* Right Annotation Margin Column */}
      <aside className="stage3-margin-col" aria-label="右侧批注区">
        <div ref={generalBoxRef} className="stage3-general-box">
          <div className="stage3-general-label">通用意见区</div>
          <textarea
            ref={feedbackRef}
            className="stage3-general-textarea"
            value={generalFeedback}
            onChange={(e) => onChangeGeneralFeedback(e.target.value)}
            onBlur={onBlurGeneralFeedback}
            placeholder="填写针对当前版本的整体修改意见（例如：调整结构节奏、精简开头、强化某部分论据）..."
          />
        </div>

        {draftSelection && (
          <div
            className="stage3-margin-card composer"
            style={{ top: cardTops['__draft__'] ?? draftSelection.topOffset }}
          >
            <div className="stage3-margin-quote">「{draftSelection.quote}」</div>
            <textarea
              ref={composerInputRef}
              className="textarea"
              rows={3}
              value={draftComment}
              onChange={(e) => setDraftComment(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitDraft();
                } else if (e.key === 'Escape') {
                  setDraftSelection(null);
                  setDraftComment('');
                }
              }}
              placeholder="点击输入对选中文字的批注... (Cmd+Enter 添加)"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setDraftSelection(null);
                  setDraftComment('');
                }}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!draftComment.trim()}
                onClick={handleCommitDraft}
              >
                添加批注
              </button>
            </div>
          </div>
        )}

        {annotations.map((anno, idx) => {
          const top = cardTops[anno.id] ?? idx * 110;
          const isActive = activeAnnotationId === anno.id;
          const isEditing = editingId === anno.id;
          return (
            <div
              key={anno.id}
              className={`stage3-margin-card ${isActive ? 'active' : ''}`}
              style={{ top }}
              onClick={() => onSelectAnnotation(anno.id)}
            >
              <div className="stage3-margin-card-head">
                <span className="anno-index-badge">#{idx + 1}</span>
                {anno.author === 'ai' && (
                  <span className="anno-ai-tag">
                    AI{anno.category ? ` · ${CATEGORY_LABELS[anno.category]}` : ''}
                  </span>
                )}
                <span className="stage3-margin-quote-inline">「{anno.quote}」</span>
                <button
                  type="button"
                  className="stage3-sidebar-anno-del"
                  title="删除批注"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAnnotation(anno.id);
                  }}
                >
                  ×
                </button>
              </div>

              {isEditing ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                  <textarea
                    autoFocus
                    className="textarea"
                    rows={2}
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        if (editingText.trim()) {
                          onUpdateAnnotationComment(anno.id, editingText.trim());
                        }
                        setEditingId(null);
                      } else if (e.key === 'Escape') {
                        setEditingId(null);
                      }
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setEditingId(null)}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        if (editingText.trim()) {
                          onUpdateAnnotationComment(anno.id, editingText.trim());
                        }
                        setEditingId(null);
                      }}
                    >
                      保存
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className="stage3-margin-comment"
                  title="点击编辑批注"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectAnnotation(anno.id);
                    setEditingId(anno.id);
                    setEditingText(anno.comment);
                  }}
                >
                  {anno.comment}
                </div>
              )}
            </div>
          );
        })}

        {!draftSelection && annotations.length === 0 && (
          <div className="stage3-margin-hint">
            划选左侧任意段落文字，即可在此添加局部修改批注。
          </div>
        )}
      </aside>
    </div>
  );
};
