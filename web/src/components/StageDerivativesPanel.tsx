import React, { useEffect, useMemo, useState } from 'react';
import type { AiJobRecord, AiModelAlias, StageFilePayload } from '../types';
import { type EditorViewMode, MarkdownEditor } from './MarkdownEditor';

interface StageDerivativesPanelProps {
  derivativeFiles: StageFilePayload[];
  hasPolished: boolean;
  hasDraft: boolean;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  draftsMap: Record<string, string>;
  onChangeFileContent: (file: string, next: string) => void;
  onSaveFile: (file: string) => void;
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
  onOpenInObsidian: (filePath: string) => Promise<void>;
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

export const StageDerivativesPanel: React.FC<StageDerivativesPanelProps> = ({
  derivativeFiles,
  hasPolished,
  hasDraft,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  draftsMap,
  onChangeFileContent,
  onSaveFile,
  onCreateDerivative,
  onDeleteDerivative,
  onRunAiDerivative,
  onOpenInObsidian,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const [selectedFile, setSelectedFile] = useState<string>(derivativeFiles[0]?.file ?? '');
  const [editorMode, setEditorMode] = useState<EditorViewMode>('edit');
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
    if (derivativeFiles.length === 0) {
      setSelectedFile('');
      return;
    }
    if (!derivativeFiles.some((f) => f.file === selectedFile)) {
      setSelectedFile(derivativeFiles[0].file);
    }
  }, [derivativeFiles, selectedFile]);

  useEffect(() => {
    setConfirmDelete(false);
  }, [selectedFile]);

  const activeFile = useMemo(
    () => derivativeFiles.find((f) => f.file === selectedFile) ?? null,
    [derivativeFiles, selectedFile],
  );

  const activeContent = activeFile ? (draftsMap[activeFile.file] ?? activeFile.content) : '';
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
      setSelectedFile(createdFile);
    }
    setShowCreateModal(false);
  };

  const isWide = Boolean(activeFile && editorMode === 'split');

  return (
    <div className="stage-section">
      <div className={`stage-column ${isWide ? 'wide' : ''}`}>
      <div className="deriv-tabs-row">
        {derivativeFiles.map((f) => (
          <button
            key={f.file}
            type="button"
            className={`deriv-pill ${selectedFile === f.file ? 'active' : ''}`}
            onClick={() => setSelectedFile(f.file)}
          >
            <span>{f.label}</span>
            <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>{f.wordCount}字</span>
          </button>
        ))}

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setShowCreateModal(true)}
        >
          + 新建衍生稿
        </button>
      </div>

      {!activeFile ? (
        <div
          className="panel-card"
          style={{ alignItems: 'center', justifyContent: 'center', flex: 1, textAlign: 'center', gap: 12 }}
        >
          <div style={{ fontSize: 15, fontWeight: 600 }}>尚未创建第 04 阶段衍生稿</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', maxWidth: 460 }}>
            基于「03 润色稿」或「02 初稿」，快速生成地道英文版（04-en.md）、X Thread 或其它定制化传播版本。
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setPreset('en');
                setShowCreateModal(true);
              }}
            >
              + 生成英文版 (04-en.md)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPreset('x-thread');
                setShowCreateModal(true);
              }}
            >
              + 新建 X Thread
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPreset('custom');
                setShowCreateModal(true);
              }}
            >
              + 自定义衍生稿
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ai-control-bar">
            <div className="ai-bar-row">
              <select
                className="select"
                style={{ width: 150 }}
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
                placeholder="针对该衍生稿的具体要求：例如「面向海外独立开发者，保持克制技术专栏口吻」"
              />

              <button
                type="button"
                className="btn btn-primary"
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
                  'AI 生成 / 更新'
                )}
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onCopyText(activeContent, activeFile.file)}
                disabled={!activeContent.trim()}
              >
                复制 Markdown
              </button>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenInObsidian(activeFile.path)}
              >
                Obsidian
              </button>

              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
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
                  onClick={() => setConfirmDelete(true)}
                >
                  删除
                </button>
              )}
            </div>

            {runningJob && (
              <div style={{ fontSize: 12, color: 'var(--text-info)', display: 'flex', gap: 8, alignItems: 'center' }}>
                <span className="spinner" />
                <span>
                  正在由 Antigravity Agent 生成 {activeFile.file}（会话 {runningJob.conversationId.slice(0, 8)}…）…
                </span>
              </div>
            )}

            {lastFallbackPrompt && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  padding: 8,
                  borderRadius: 7,
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-primary)',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  可通过对话执行或复制衍生稿生成指令：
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
          </div>

          <MarkdownEditor
            value={activeContent}
            onChange={(next) => onChangeFileContent(activeFile.file, next)}
            onSave={() => onSaveFile(activeFile.file)}
            onModeChange={setEditorMode}
            placeholder={`编辑 ${activeFile.file} 的 Markdown 内容...`}
          />
        </>
      )}
      </div>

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
