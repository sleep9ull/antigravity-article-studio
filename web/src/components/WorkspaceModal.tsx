import React, { useEffect, useState } from 'react';
import type { AiModelAlias, ObsidianVaultCandidate } from '../types';

interface WorkspaceModalProps {
  open: boolean;
  workspaceDir: string;
  defaultWorkspaceDir: string;
  isDefaultWorkspace: boolean;
  defaultModel: AiModelAlias;
  detectedVaults: ObsidianVaultCandidate[];
  busy: boolean;
  onClose: () => void;
  onPickNative: () => Promise<void>;
  onSelectPath: (dirPath: string, createIfMissing: boolean) => Promise<void>;
  onUpdateModel: (model: AiModelAlias) => Promise<void>;
}

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({
  open,
  workspaceDir,
  defaultWorkspaceDir,
  isDefaultWorkspace,
  defaultModel,
  detectedVaults,
  busy,
  onClose,
  onPickNative,
  onSelectPath,
  onUpdateModel,
}) => {
  const [manualPath, setManualPath] = useState(workspaceDir);
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const [model, setModel] = useState<AiModelAlias>(defaultModel);

  useEffect(() => {
    setManualPath(workspaceDir);
  }, [workspaceDir, open]);

  useEffect(() => {
    setModel(defaultModel);
  }, [defaultModel, open]);

  if (!open) return null;

  const handleApplyPath = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPath.trim()) return;
    await onSelectPath(manualPath.trim(), createIfMissing);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">文档库与 AI 设置</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="vault-box">
          <div className="vault-header">
            <span className="field-label">当前文档保存位置</span>
            <span className="tag-badge">
              {isDefaultWorkspace ? '插件默认本地目录' : '自定义 / Obsidian 目录'}
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
            {workspaceDir || defaultWorkspaceDir || '—'}
          </div>
          {!isDefaultWorkspace && defaultWorkspaceDir && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={async () => {
                  await onSelectPath(defaultWorkspaceDir, true);
                  onClose();
                }}
              >
                恢复使用插件默认目录
              </button>
            </div>
          )}
        </div>

        <div className="field-group">
          <div className="field-label">选择本地文件夹或 Obsidian 目录（可选）</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={async () => {
                await onPickNative();
                onClose();
              }}
            >
              在 Finder 中选择文件夹…
            </button>
            <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
              默认保存在插件本地目录，也可随时切换至 Obsidian Vault 文件夹
            </span>
          </div>
        </div>

        {detectedVaults.length > 0 && (
          <div className="field-group">
            <div className="field-label">已检测到的 Obsidian Vault（可选）</div>
            <div className="vault-list">
              {detectedVaults.map((vault) => (
                <div key={vault.id} className="vault-box">
                  <div className="vault-header">
                    <strong style={{ fontSize: 13 }}>
                      {vault.name} {vault.open ? '(当前打开)' : ''}
                    </strong>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        await onSelectPath(vault.path, false);
                        onClose();
                      }}
                    >
                      使用 Vault 根目录
                    </button>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', wordBreak: 'break-all' }}>
                    {vault.path}
                  </div>
                  {vault.subfolders.length > 0 && (
                    <div className="vault-chips">
                      {vault.subfolders.map((sub) => (
                        <button
                          key={sub.path}
                          type="button"
                          className="folder-chip"
                          disabled={busy}
                          onClick={async () => {
                            await onSelectPath(sub.path, false);
                            onClose();
                          }}
                        >
                          {sub.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleApplyPath} className="field-group" style={{ gap: 8 }}>
          <label className="field-label" htmlFor="ws-manual-path">
            或手动输入文件夹路径（支持 ~ 展开）
          </label>
          <input
            id="ws-manual-path"
            className="input"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            placeholder="~/Documents/Obsidian/Articles"
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={createIfMissing}
              onChange={(e) => setCreateIfMissing(e.target.checked)}
            />
            若目录不存在则自动创建
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              className="btn btn-sm"
              disabled={busy || !manualPath.trim()}
            >
              应用路径
            </button>
          </div>
        </form>

        <div className="field-group">
          <label className="field-label" htmlFor="ws-ai-model">
            默认 AI 模型
          </label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <select
              id="ws-ai-model"
              className="select"
              value={model}
              onChange={async (e) => {
                const next = e.target.value as AiModelAlias;
                setModel(next);
                await onUpdateModel(next);
              }}
            >
              <option value="pro">Pro（深度审阅、重组与高质量译写推荐）</option>
              <option value="flash">Flash（快速润色与轻量衍生）</option>
              <option value="flash_lite">Flash Lite（极速草拟）</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};
