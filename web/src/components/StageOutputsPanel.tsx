import React, { useMemo, useState } from 'react';
import type { AiJobRecord, AiModelAlias, PlatformId, StageFilePayload } from '../types';

export const PLATFORM_DEFS: Array<{
  id: PlatformId;
  file: string;
  label: string;
  desc: string;
}> = [
  { id: 'x', file: '06-x.md', label: 'X', desc: '长推文串 (Thread)' },
  { id: 'wechat', file: '06-wechat.md', label: '公众号', desc: '移动端长图文排版' },
  { id: 'xiaohongshu', file: '06-xiaohongshu.md', label: '小红书', desc: '爆款标题 + 笔记卡片' },
  { id: 'markdown', file: '06-markdown.md', label: 'Markdown 直出', desc: '纯标准 GFM 成稿' },
];

interface StageOutputsSidebarControlsProps {
  selectedPlatform: PlatformId;
  platformFiles: StageFilePayload[];
  sourceOptions: Array<{ file: string; label: string; wordCount: number }>;
  activePlatformContent: string;
  defaultModel: AiModelAlias;
  runningJob: AiJobRecord | null;
  canSendMessage: boolean;
  lastFallbackPrompt: string | null;
  onSelectPlatform: (platform: PlatformId) => void;
  onSyncMarkdownDirect: (sourceFile: string) => Promise<void>;
  onRunPlatformAi: (params: {
    platform: PlatformId;
    sourceFile: string;
    instructions: string;
    model: AiModelAlias;
  }) => Promise<void>;
  onSendChatPrompt: (prompt: string) => Promise<void>;
  onCopyText: (text: string, label: string) => Promise<void>;
  onClearFallbackPrompt: () => void;
}

export const StageOutputsSidebarControls: React.FC<StageOutputsSidebarControlsProps> = ({
  selectedPlatform,
  platformFiles,
  sourceOptions,
  activePlatformContent,
  defaultModel,
  runningJob,
  canSendMessage,
  lastFallbackPrompt,
  onSelectPlatform,
  onSyncMarkdownDirect,
  onRunPlatformAi,
  onSendChatPrompt,
  onCopyText,
  onClearFallbackPrompt,
}) => {
  const [sourceFile, setSourceFile] = useState<string>(sourceOptions[0]?.file ?? '04-final.md');
  const [model, setModel] = useState<AiModelAlias>(defaultModel);
  const [instructions, setInstructions] = useState('');

  const resolvedSource = useMemo(() => {
    if (sourceOptions.some((o) => o.file === sourceFile)) return sourceFile;
    return sourceOptions[0]?.file ?? '';
  }, [sourceFile, sourceOptions]);

  const activeDef = PLATFORM_DEFS.find((p) => p.id === selectedPlatform) ?? PLATFORM_DEFS[0];
  const hasSource = sourceOptions.length > 0;

  return (
    <div className="sidebar-stage-container">
      <div className="sidebar-stage-scroll">
        <div className="field-group">
        <div className="sidebar-section-title">06 媒体平台</div>
        <div className="sidebar-pill-stack">
          {PLATFORM_DEFS.map((plat) => {
            const payload = platformFiles.find((f) => f.file === plat.file);
            const wc = payload?.wordCount ?? 0;
            const hasContent = Boolean(payload?.content.trim());
            const isActive = selectedPlatform === plat.id;
            return (
              <button
                key={plat.id}
                type="button"
                className={`sidebar-pill-btn ${isActive ? 'active' : ''}`}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                onClick={() => onSelectPlatform(plat.id)}
              >
                <span style={{ fontWeight: isActive ? 600 : 500 }}>{plat.label}</span>
                <span style={{ fontSize: 11, color: hasContent ? 'var(--text-success)' : 'var(--text-tertiary)' }}>
                  {hasContent ? `${wc} 字` : '未生成'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="field-group">
        <div className="sidebar-section-title">生成配置</div>
        <select
          className="select"
          value={resolvedSource}
          onChange={(e) => setSourceFile(e.target.value)}
          disabled={!hasSource}
          aria-label="输出参考源稿"
        >
          {!hasSource ? (
            <option value="">暂无可用源稿</option>
          ) : (
            sourceOptions.map((opt) => (
              <option key={opt.file} value={opt.file}>
                源：{opt.label} ({opt.wordCount}字)
              </option>
            ))
          )}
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
          rows={2}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder={`针对「${activeDef.label}」的可选要求...`}
        />

        {runningJob && (
          <div style={{ fontSize: 11.5, color: 'var(--text-info)', display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="spinner" />
            <span>正在生成 {activeDef.file}…</span>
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
                onClick={() => onCopyText(lastFallbackPrompt, `${activeDef.label} Prompt`)}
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
        {selectedPlatform === 'markdown' && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ width: '100%' }}
            disabled={!hasSource || Boolean(runningJob)}
            onClick={() => void onSyncMarkdownDirect(resolvedSource)}
          >
            从源稿直接同步直出
          </button>
        )}

        <button
          type="button"
          className={`btn ${selectedPlatform === 'markdown' ? '' : 'btn-primary'} btn-sm`}
          style={{ width: '100%' }}
          disabled={!hasSource || Boolean(runningJob)}
          onClick={() =>
            void onRunPlatformAi({
              platform: selectedPlatform,
              sourceFile: resolvedSource,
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
          ) : selectedPlatform === 'markdown' ? (
            'AI 规范排版直出'
          ) : (
            `AI 生成 ${activeDef.label}`
          )}
        </button>

        <button
          type="button"
          className="btn btn-sm"
          style={{ width: '100%' }}
          disabled={!activePlatformContent.trim()}
          onClick={() => void onCopyText(activePlatformContent, `${activeDef.label} 内容`)}
        >
          复制{activeDef.label}内容
        </button>
      </div>
    </div>
  );
};
