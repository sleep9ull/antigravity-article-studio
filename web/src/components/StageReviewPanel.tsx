import React, { useMemo, useState } from 'react';
import type { AiActionType, AiJobRecord, AiModelAlias } from '../types';
import { computeLineDiff, type DiffSummary } from '../utils/diff';

export type Stage3Tab = 'polished' | 'review' | 'diff';

interface StageReviewSidebarControlsProps {
  subTab: Stage3Tab;
  hasDraft: boolean;
  hasPolished: boolean;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  diffChangesOnly: boolean;
  diffSummary: DiffSummary | null;
  onChangeSubTab: (tab: Stage3Tab) => void;
  onChangeDiffChangesOnly: (val: boolean) => void;
  onCopyDraftToPolished: () => void;
  onRunAi: (params: {
    action: Exclude<AiActionType, 'generate_derivative'>;
    model: AiModelAlias;
    instructions?: string;
  }) => Promise<void>;
  onSendChatPrompt: (prompt: string) => Promise<void>;
  onCopyText: (text: string, label: string) => Promise<void>;
  onClearFallbackPrompt: () => void;
}

export const StageReviewSidebarControls: React.FC<StageReviewSidebarControlsProps> = ({
  subTab,
  hasDraft,
  hasPolished,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  diffChangesOnly,
  diffSummary,
  onChangeSubTab,
  onChangeDiffChangesOnly,
  onCopyDraftToPolished,
  onRunAi,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const [action, setAction] = useState<Exclude<AiActionType, 'generate_derivative'>>('review_and_polish');
  const [model, setModel] = useState<AiModelAlias>(defaultModel);
  const [instructions, setInstructions] = useState('');

  return (
    <div className="sidebar-panel-stack">
      <div className="field-group">
        <div className="sidebar-section-title">03 文档切换</div>
        <div className="sidebar-pill-stack">
          <button
            type="button"
            className={`sidebar-pill-btn ${subTab === 'polished' ? 'active' : ''}`}
            onClick={() => onChangeSubTab('polished')}
          >
            润色稿 (03-polished.md)
          </button>
          <button
            type="button"
            className={`sidebar-pill-btn ${subTab === 'review' ? 'active' : ''}`}
            onClick={() => onChangeSubTab('review')}
          >
            审阅意见 (03-review.md)
          </button>
          <button
            type="button"
            className={`sidebar-pill-btn ${subTab === 'diff' ? 'active' : ''}`}
            onClick={() => onChangeSubTab('diff')}
          >
            Diff 对比（初稿 vs 润色）
          </button>
        </div>
      </div>

      {subTab === 'polished' && !hasPolished && hasDraft && (
        <button
          type="button"
          className="btn btn-sm"
          style={{ width: '100%' }}
          onClick={onCopyDraftToPolished}
        >
          从 02 初稿复制起点
        </button>
      )}

      {subTab === 'diff' && diffSummary && (
        <div className="sidebar-diff-box">
          <div style={{ display: 'flex', gap: 8, fontSize: 11.5, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-success)' }}>+{diffSummary.added} 行</span>
            <span style={{ color: 'var(--text-danger)' }}>-{diffSummary.removed} 行</span>
            <span style={{ color: 'var(--text-tertiary)' }}>{diffSummary.unchanged} 未变</span>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input
              type="checkbox"
              checked={diffChangesOnly}
              onChange={(e) => onChangeDiffChangesOnly(e.target.checked)}
            />
            仅显示变更行
          </label>
        </div>
      )}

      <div className="field-group">
        <div className="sidebar-section-title">AI 审阅与润色</div>
        <select
          className="select"
          value={action}
          onChange={(e) =>
            setAction(e.target.value as Exclude<AiActionType, 'generate_derivative'>)
          }
          aria-label="AI 审阅润色模式"
        >
          <option value="review_and_polish">审阅 + 重组 + 润色</option>
          <option value="review_only">仅深度审阅诊断</option>
          <option value="polish_light">轻度文字润色</option>
          <option value="custom_stage3">自定义处理指令</option>
        </select>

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

        <textarea
          className="textarea"
          rows={3}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="可选要求：例如「删掉冗余背景，加强开头钩子」"
        />

        <button
          type="button"
          className="btn btn-primary btn-sm"
          style={{ width: '100%' }}
          disabled={!hasDraft || Boolean(runningJob)}
          onClick={() => onRunAi({ action, model, instructions })}
        >
          {runningJob ? (
            <>
              <span className="spinner" />
              <span>AI 处理中…</span>
            </>
          ) : (
            '启动 AI 处理'
          )}
        </button>

        {!hasDraft && (
          <div style={{ fontSize: 11.5, color: 'var(--text-warning)' }}>
            请先在「02 人类初稿」写完内容后再启动 AI。
          </div>
        )}

        {runningJob && (
          <div style={{ fontSize: 11.5, color: 'var(--text-info)', display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="spinner" />
            <span>后台处理中（{runningJob.conversationId.slice(0, 8)}…）</span>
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
                onClick={() => onCopyText(lastFallbackPrompt, 'Stage 03 Prompt')}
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
  );
};

interface StageDiffCanvasProps {
  draftContent: string;
  polishedContent: string;
  diffChangesOnly: boolean;
}

export const StageDiffCanvas: React.FC<StageDiffCanvasProps> = ({
  draftContent,
  polishedContent,
  diffChangesOnly,
}) => {
  const diff = useMemo(
    () => computeLineDiff(draftContent, polishedContent),
    [draftContent, polishedContent],
  );

  const visibleDiffLines = useMemo(() => {
    if (!diffChangesOnly) return diff.lines;
    return diff.lines.filter((l) => l.kind !== 'same');
  }, [diff, diffChangesOnly]);

  return (
    <div className="pure-diff-canvas">
      <div className="pure-diff-caption">
        <span>02-draft.md → 03-polished.md</span>
        <span style={{ color: 'var(--text-success)' }}>+{diff.added}</span>
        <span style={{ color: 'var(--text-danger)' }}>-{diff.removed}</span>
        {diff.truncated && <span style={{ color: 'var(--text-warning)' }}>(已截断)</span>}
      </div>

      {visibleDiffLines.length === 0 ? (
        <div style={{ padding: '24px 0', color: 'var(--text-tertiary)', fontFamily: 'var(--font-ui)' }}>
          {polishedContent.trim()
            ? '03-polished.md 与 02-draft.md 内容完全一致。'
            : '尚无 03-polished.md 内容可供对比。'}
        </div>
      ) : (
        <div>
          {visibleDiffLines.map((line, idx) => (
            <div key={idx} className={`diff-line ${line.kind}`}>
              <span className="diff-ln">{line.oldLineNo ?? ''}</span>
              <span className="diff-ln">{line.newLineNo ?? ''}</span>
              <span className="diff-sigil">
                {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
              </span>
              <span>{line.text || ' '}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
