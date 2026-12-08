import React, { useEffect, useState } from 'react';
import type { AiJobRecord, AiModelAlias, StageFilePayload } from '../types';

interface StageDerivativesSidebarControlsProps {
  derivativeFiles: StageFilePayload[];
  selectedFile: string;
  hasPolished: boolean;
  hasDraft: boolean;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  onSelectFile: (file: string) => void;
  onCreateDerivative: (params: {
    slug: string;
    runAiImmediately: boolean;
    sourceStage: '03-polished.md' | '02-draft.md';
    instructions: string;
    model: AiModelAlias;
  }) => Promise<string | null>;
  onDeleteDerivative: (file: string) => Promise<void>;
  onRunAiDerivative: (params: {
    targetFile: string;
    sourceStage: '03-polished.md' | '02-draft.md';
    instructions: string;
    model: AiModelAlias;
  }) => Promise<void>;
  onSendChatPrompt: (prompt: string) => Promise<void>;
  onCopyText: (text: string, label: string) => Promise<void>;
  onClearFallbackPrompt: () => void;
}

const PRESET_SLUGS = [
  { slug: 'en', label: '英文完整稿 (04-en.md)', hint: '地道自然的英文出版版本' },
  { slug: 'x-thread', label: 'X / Twitter Thread (04-x-thread.md)', hint: '拆分为有 Hook 的推文串' },
  { slug: 'newsletter', label: '公众号 / Newsletter (04-newsletter.md)', hint: '适配移动端速读排版与导语' },
  { slug: 'custom', label: '自定义衍生稿', hint: '自定义文件名 04-<slug>.md' },
];

export const StageDerivativesSidebarControls: React.FC<StageDerivativesSidebarControlsProps> = ({
  derivativeFiles,
  selectedFile,
  hasPolished,
  hasDraft,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  onSelectFile,
  onCreateDerivative,
  onDeleteDerivative,
  onRunAiDerivative,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [preset, setPreset] = useState('en');
  const [customSlug, setCustomSlug] = useState('');
  const [sourceStage, setSourceStage] = useState<'03-polished.md' | '02-draft.md'>(
    hasPolished ? '03-polished.md' : '02-draft.md',
  );
  const [instructions, setInstructions] = useState('');
  const [model, setModel] = useState<AiModelAlias>(defaultModel);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
  }, [selectedFile]);

  const activeFile = derivativeFiles.find((f) => f.file === selectedFile) ?? null;
  const hasSource = hasPolished || hasDraft;

  const handleCreateSubmit = async (runAiImmediately: boolean) => {
    const slug = preset === 'custom' ? customSlug.trim() || 'edition' : preset;
    const createdFile = await onCreateDerivative({
      slug,
      runAiImmediately,
      sourceStage,
      instructions,
      model,
    });
    if (createdFile) {
      onSelectFile(createdFile);
    }
    setShowCreateModal(false);
  };

  return (
    <div className="sidebar-panel-stack">
      <div className="field-group">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="sidebar-section-title">04 衍生版本</span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowCreateModal(true)}
          >
            + 新建
          </button>
        </div>

        {derivativeFiles.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-tertiary)', padding: '2px 0' }}>
            暂无衍生稿，点击「+ 新建」创建英文稿或其它版本。
          </div>
        ) : (
          <div className="sidebar-pill-stack">
            {derivativeFiles.map((f) => (
              <button
                key={f.file}
                type="button"
                className={`sidebar-pill-btn ${selectedFile === f.file ? 'active' : ''}`}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                onClick={() => onSelectFile(f.file)}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {f.label}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{f.wordCount}字</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {activeFile && (
        <div className="field-group">
          <div className="sidebar-section-title">AI 生成与更新</div>
          <select
            className="select"
            value={sourceStage}
            onChange={(e) =>
              setSourceStage(e.target.value as '03-polished.md' | '02-draft.md')
            }
            aria-label="参考源稿"
          >
            <option value="03-polished.md" disabled={!hasPolished}>
              基于 03 润色稿 {!hasPolished ? '(暂无)' : ''}
            </option>
            <option value="02-draft.md" disabled={!hasDraft}>
              基于 02 初稿 {!hasDraft ? '(暂无)' : ''}
            </option>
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
            placeholder="具体改写要求：例如「面向英文技术专栏读者，保持克制与节奏感」"
          />

          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            disabled={!hasSource || Boolean(runningJob)}
            onClick={() =>
              onRunAiDerivative({
                targetFile: activeFile.file,
                sourceStage,
                instructions,
                model,
              })
            }
          >
            {runningJob ? (
              <>
                <span className="spinner" />
                <span>生成中…</span>
              </>
            ) : (
              `AI 生成 / 更新 ${activeFile.file}`
            )}
          </button>

          {runningJob && (
            <div style={{ fontSize: 11.5, color: 'var(--text-info)', display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="spinner" />
              <span>正在生成 {activeFile.file}…</span>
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
                  onClick={() => onCopyText(lastFallbackPrompt, 'Stage 04 Prompt')}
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

          <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
            {confirmDelete ? (
              <>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    setConfirmDelete(false);
                    await onDeleteDerivative(activeFile.file);
                  }}
                >
                  确认移入回收站
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ width: '100%', color: 'var(--text-danger)' }}
                onClick={() => setConfirmDelete(true)}
              >
                删除当前衍生稿 ({activeFile.file})
              </button>
            )}
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">04 新建衍生稿</h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowCreateModal(false)}
              >
                取消
              </button>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="deriv-preset">
                衍生版本类型
              </label>
              <select
                id="deriv-preset"
                className="select"
                value={preset}
                onChange={(e) => setPreset(e.target.value)}
              >
                {PRESET_SLUGS.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.label} — {p.hint}
                  </option>
                ))}
              </select>
            </div>

            {preset === 'custom' && (
              <div className="field-group">
                <label className="field-label" htmlFor="deriv-custom-slug">
                  自定义文件名标识（将生成 04-&lt;slug&gt;.md）
                </label>
                <input
                  id="deriv-custom-slug"
                  className="input"
                  value={customSlug}
                  onChange={(e) => setCustomSlug(e.target.value)}
                  placeholder="例如：jp, podcast-script, linkedin"
                />
              </div>
            )}

            <div className="field-group">
              <label className="field-label" htmlFor="deriv-source">
                参考源稿
              </label>
              <select
                id="deriv-source"
                className="select"
                value={sourceStage}
                onChange={(e) =>
                  setSourceStage(e.target.value as '03-polished.md' | '02-draft.md')
                }
              >
                <option value="03-polished.md" disabled={!hasPolished}>
                  03-polished.md (AI 润色稿) {!hasPolished ? '- 暂无内容' : ''}
                </option>
                <option value="02-draft.md" disabled={!hasDraft}>
                  02-draft.md (人类初稿) {!hasDraft ? '- 暂无内容' : ''}
                </option>
              </select>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="deriv-instructions">
                具体写作/改写要求（可选）
              </label>
              <textarea
                id="deriv-instructions"
                className="textarea"
                rows={4}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="例如：保持技术术语准确，使用简洁有力的英语专栏风格；保留关键代码示例。"
              />
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn"
                onClick={() => void handleCreateSubmit(false)}
              >
                仅创建空白文件
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!hasSource}
                onClick={() => void handleCreateSubmit(true)}
              >
                创建并启动 AI 生成
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
