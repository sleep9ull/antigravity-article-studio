import React, { useMemo, useState } from 'react';
import type { AiActionType, AiJobRecord, AiModelAlias } from '../types';
import { computeLineDiff } from '../utils/diff';
import { type EditorViewMode, MarkdownEditor } from './MarkdownEditor';

interface StageReviewPanelProps {
  draftContent: string;
  reviewContent: string;
  polishedContent: string;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  onChangeReview: (next: string) => void;
  onChangePolished: (next: string) => void;
  onSaveFile: (file: '03-review.md' | '03-polished.md') => void;
  onRunAi: (params: {
    action: Exclude<AiActionType, 'generate_derivative'>;
    model: AiModelAlias;
    instructions?: string;
  }) => Promise<void>;
  onSendChatPrompt: (prompt: string) => Promise<void>;
  onCopyText: (text: string, label: string) => Promise<void>;
  onClearFallbackPrompt: () => void;
}

type Stage3Tab = 'polished' | 'review' | 'diff';

export const StageReviewPanel: React.FC<StageReviewPanelProps> = ({
  draftContent,
  reviewContent,
  polishedContent,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  onChangeReview,
  onChangePolished,
  onSaveFile,
  onRunAi,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const [subTab, setSubTab] = useState<Stage3Tab>('polished');
  const [editorMode, setEditorMode] = useState<EditorViewMode>('edit');
  const [action, setAction] = useState<Exclude<AiActionType, 'generate_derivative'>>('review_and_polish');
  const [model, setModel] = useState<AiModelAlias>(defaultModel);
  const [instructions, setInstructions] = useState('');
  const [diffChangesOnly, setDiffChangesOnly] = useState(false);

  const diff = useMemo(
    () => (subTab === 'diff' ? computeLineDiff(draftContent, polishedContent) : null),
    [subTab, draftContent, polishedContent],
  );

  const visibleDiffLines = useMemo(() => {
    if (!diff) return [];
    if (!diffChangesOnly) return diff.lines;
    return diff.lines.filter((l) => l.kind !== 'same');
  }, [diff, diffChangesOnly]);

  const hasDraft = draftContent.trim().length > 0;
  const isWide = subTab === 'diff' || editorMode === 'split';

  return (
    <div className="stage-section">
      <div className={`stage-column ${isWide ? 'wide' : ''}`}>
      <div className="ai-control-bar">
        <div className="ai-bar-row">
          <select
            className="select"
            style={{ width: 170 }}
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
            style={{ width: 110 }}
            value={model}
            onChange={(e) => setModel(e.target.value as AiModelAlias)}
            aria-label="AI 模型"
          >
            <option value="pro">Pro</option>
            <option value="flash">Flash</option>
            <option value="flash_lite">Flash Lite</option>
          </select>

          <input
            className="input"
            style={{ flex: 1, minWidth: 160 }}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="可选补充要求：例如「删掉冗余背景，加强开头钩子，保留口语感」"
          />

          <button
            type="button"
            className="btn btn-primary"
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
        </div>

        {!hasDraft && (
          <div style={{ fontSize: 12, color: 'var(--text-warning)' }}>
            提示：请先在「02 人类初稿」中完成初稿内容，再启动 AI 审阅与润色。
          </div>
        )}

        {runningJob && (
          <div style={{ fontSize: 12, color: 'var(--text-info)', display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="spinner" />
            <span>
              正在由 Antigravity Agent 后台处理（会话 {runningJob.conversationId.slice(0, 8)}…）
              {runningJob.summary ? ` · ${runningJob.summary}` : ' · 完成后将自动刷新润色结果'}
            </span>
          </div>
        )}

        {lastFallbackPrompt && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: 8,
              borderRadius: 7,
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-primary)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                未能直接创建后台对话，可直接复制到对话窗口或发送到当前对话：
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                {canSendMessage && (
                  <button
                    type="button"
                    className="btn btn-info btn-sm"
                    onClick={() => onSendChatPrompt(lastFallbackPrompt)}
                  >
                    发送到当前对话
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
          </div>
        )}
      </div>

      <div className="subtab-bar">
        <div className="subtabs">
          <button
            type="button"
            className={`subtab ${subTab === 'polished' ? 'active' : ''}`}
            onClick={() => setSubTab('polished')}
          >
            润色稿 (03-polished.md)
          </button>
          <button
            type="button"
            className={`subtab ${subTab === 'review' ? 'active' : ''}`}
            onClick={() => setSubTab('review')}
          >
            审阅意见 (03-review.md)
          </button>
          <button
            type="button"
            className={`subtab ${subTab === 'diff' ? 'active' : ''}`}
            onClick={() => setSubTab('diff')}
          >
            Diff 对比 (初稿 vs 润色)
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {subTab === 'polished' && !polishedContent.trim() && hasDraft && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onChangePolished(draftContent)}
            >
              从 02 初稿复制起点
            </button>
          )}
          {subTab === 'polished' && polishedContent.trim() && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onCopyText(polishedContent, '03 润色稿 Markdown')}
            >
              复制润色稿
            </button>
          )}
        </div>
      </div>

      {subTab === 'polished' && (
        <MarkdownEditor
          value={polishedContent}
          onChange={onChangePolished}
          onSave={() => onSaveFile('03-polished.md')}
          onModeChange={setEditorMode}
          placeholder="AI 重组润色后的 Markdown 正文会保存在这里，你也可以直接微调编辑..."
          referenceLabel="02 人类初稿"
          referenceContent={draftContent}
        />
      )}

      {subTab === 'review' && (
        <MarkdownEditor
          value={reviewContent}
          onChange={onChangeReview}
          onSave={() => onSaveFile('03-review.md')}
          onModeChange={setEditorMode}
          placeholder="AI 输出的结构诊断、重组思路与修改建议会保存在这里..."
          referenceLabel="02 人类初稿"
          referenceContent={draftContent}
        />
      )}

      {subTab === 'diff' && diff && (
        <div className="diff-container">
          <div className="diff-header">
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 12.5 }}>
              <strong>02-draft.md → 03-polished.md</strong>
              <span style={{ color: 'var(--text-success)' }}>+{diff.added} 行</span>
              <span style={{ color: 'var(--text-danger)' }}>-{diff.removed} 行</span>
              <span style={{ color: 'var(--text-tertiary)' }}>{diff.unchanged} 行未变</span>
              {diff.truncated && (
                <span style={{ color: 'var(--text-warning)' }}>(超大文档已截断展示)</span>
              )}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <input
                type="checkbox"
                checked={diffChangesOnly}
                onChange={(e) => setDiffChangesOnly(e.target.checked)}
              />
              仅显示变更行
            </label>
          </div>
          {visibleDiffLines.length === 0 ? (
            <div style={{ padding: 24, color: 'var(--text-tertiary)', textAlign: 'center', fontFamily: 'var(--font-ui)' }}>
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
      )}
      </div>
    </div>
  );
};
