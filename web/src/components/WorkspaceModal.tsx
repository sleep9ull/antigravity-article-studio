import React, { useEffect, useState } from 'react';
import type { AiModelAlias, ObsidianVaultCandidate } from '../types';

type SettingsTab = 'storage' | 'model';
type StorageMode = 'default' | 'obsidian' | 'custom';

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

const MODEL_OPTIONS: Array<{ alias: AiModelAlias; label: string; desc: string }> = [
  {
    alias: 'pro',
    label: 'Pro',
    desc: '深度审阅、结构重组与高质量改写推荐',
  },
  {
    alias: 'flash',
    label: 'Flash',
    desc: '速度与质量均衡，适合日常润色与多平台改写',
  },
  {
    alias: 'flash_lite',
    label: 'Flash Lite',
    desc: '极速草拟与轻量摘要',
  },
];

function stripTrailingSlashes(p: string): string {
  return p.replace(/\/+$/, '');
}

function detectStorageMode(
  workspaceDir: string,
  isDefaultWorkspace: boolean,
  detectedVaults: ObsidianVaultCandidate[],
): StorageMode {
  if (isDefaultWorkspace) return 'default';
  const normalizedWs = stripTrailingSlashes(workspaceDir.trim());
  if (
    normalizedWs &&
    detectedVaults.some((v) => {
      const vp = stripTrailingSlashes(v.path.trim());
      return Boolean(vp) && (normalizedWs === vp || normalizedWs.startsWith(`${vp}/`));
    })
  ) {
    return 'obsidian';
  }
  return 'custom';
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
  const activeMode = detectStorageMode(workspaceDir, isDefaultWorkspace, detectedVaults);

  const [activeTab, setActiveTab] = useState<SettingsTab>('storage');
  const [storageMode, setStorageMode] = useState<StorageMode>(activeMode);
  const [manualPath, setManualPath] = useState(isDefaultWorkspace ? '' : workspaceDir);
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const [model, setModel] = useState<AiModelAlias>(defaultModel);

  useEffect(() => {
    if (!open) return;
    setActiveTab('storage');
    setModel(defaultModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setStorageMode(detectStorageMode(workspaceDir, isDefaultWorkspace, detectedVaults));
    setManualPath(isDefaultWorkspace ? '' : workspaceDir);
  }, [open, workspaceDir, isDefaultWorkspace, detectedVaults]);

  useEffect(() => {
    setModel(defaultModel);
  }, [defaultModel]);

  if (!open) return null;

  const handleApplyPath = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPath.trim()) return;
    await onSelectPath(manualPath.trim(), createIfMissing);
    onClose();
  };

  const normalizedCurrentWs = stripTrailingSlashes(workspaceDir.trim());

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">设置</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="设置分类">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'storage'}
            className={`settings-tab ${activeTab === 'storage' ? 'active' : ''}`}
            onClick={() => setActiveTab('storage')}
          >
            文档存放位置
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'model'}
            className={`settings-tab ${activeTab === 'model' ? 'active' : ''}`}
            onClick={() => setActiveTab('model')}
          >
            模型设置
          </button>
        </div>

        {activeTab === 'storage' ? (
          <div className="settings-option-list" role="radiogroup" aria-label="文档存放位置选项">
            {/* 1. 默认插件目录 */}
            <div className={`settings-option-card ${storageMode === 'default' ? 'selected' : ''}`}>
              <button
                type="button"
                role="radio"
                aria-checked={storageMode === 'default'}
                className="settings-option-header"
                onClick={() => setStorageMode('default')}
              >
                <span className="settings-radio-dot" aria-hidden="true" />
                <span className="settings-option-head-text">
                  <span className="settings-option-title-row">
                    <span className="settings-option-title">1. 默认插件目录</span>
                    {activeMode === 'default' && (
                      <span className="settings-active-pill">当前使用</span>
                    )}
                  </span>
                  <span className="settings-option-desc">
                    保存在 Article Studio 插件本地目录，无需配置外部软件，开箱即用。
                  </span>
                </span>
              </button>

              {storageMode === 'default' && (
                <div className="settings-option-body">
                  <div className="settings-path-box">
                    {defaultWorkspaceDir || workspaceDir || '—'}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center' }}>
                    {!isDefaultWorkspace && defaultWorkspaceDir ? (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={async () => {
                          await onSelectPath(defaultWorkspaceDir, true);
                          onClose();
                        }}
                      >
                        切换到默认插件目录
                      </button>
                    ) : (
                      <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                        当前已使用该目录
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Obsidian 目录 */}
            <div className={`settings-option-card ${storageMode === 'obsidian' ? 'selected' : ''}`}>
              <button
                type="button"
                role="radio"
                aria-checked={storageMode === 'obsidian'}
                className="settings-option-header"
                onClick={() => setStorageMode('obsidian')}
              >
                <span className="settings-radio-dot" aria-hidden="true" />
                <span className="settings-option-head-text">
                  <span className="settings-option-title-row">
                    <span className="settings-option-title">2. Obsidian 目录</span>
                    {activeMode === 'obsidian' && (
                      <span className="settings-active-pill">当前使用</span>
                    )}
                  </span>
                  <span className="settings-option-desc">
                    将文章直接保存在本地 Obsidian Vault 或其写作子目录中。
                  </span>
                </span>
              </button>

              {storageMode === 'obsidian' && (
                <div className="settings-option-body">
                  {activeMode === 'obsidian' && workspaceDir && (
                    <div className="settings-path-box">{workspaceDir}</div>
                  )}

                  {detectedVaults.length > 0 ? (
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
                          <div
                            style={{
                              fontSize: 11.5,
                              color: 'var(--text-tertiary)',
                              wordBreak: 'break-all',
                            }}
                          >
                            {vault.path}
                          </div>
                          {vault.subfolders.length > 0 && (
                            <div className="vault-chips">
                              {vault.subfolders.map((sub) => {
                                const isCurrentChip =
                                  stripTrailingSlashes(sub.path) === normalizedCurrentWs;
                                return (
                                  <button
                                    key={sub.path}
                                    type="button"
                                    className={`folder-chip ${isCurrentChip ? 'active' : ''}`}
                                    disabled={busy}
                                    onClick={async () => {
                                      await onSelectPath(sub.path, false);
                                      onClose();
                                    }}
                                  >
                                    {sub.name}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>
                      未自动检测到 Obsidian Vault，可在下方通过 Finder 手动选择 Vault 目录。
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        await onPickNative();
                        onClose();
                      }}
                    >
                      在 Finder 中选择 Obsidian 目录…
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 3. 用户指定目录 */}
            <div className={`settings-option-card ${storageMode === 'custom' ? 'selected' : ''}`}>
              <button
                type="button"
                role="radio"
                aria-checked={storageMode === 'custom'}
                className="settings-option-header"
                onClick={() => setStorageMode('custom')}
              >
                <span className="settings-radio-dot" aria-hidden="true" />
                <span className="settings-option-head-text">
                  <span className="settings-option-title-row">
                    <span className="settings-option-title">3. 用户指定目录</span>
                    {activeMode === 'custom' && (
                      <span className="settings-active-pill">当前使用</span>
                    )}
                  </span>
                  <span className="settings-option-desc">
                    手动选择或输入本机任意文件夹作为文章存放路径。
                  </span>
                </span>
              </button>

              {storageMode === 'custom' && (
                <div className="settings-option-body">
                  {activeMode === 'custom' && workspaceDir && (
                    <div className="settings-path-box">{workspaceDir}</div>
                  )}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        await onPickNative();
                        onClose();
                      }}
                    >
                      在 Finder 中选择文件夹…
                    </button>
                  </div>
                  <form onSubmit={handleApplyPath} className="field-group" style={{ gap: 8 }}>
                    <label className="field-label" htmlFor="ws-manual-path">
                      手动输入文件夹路径（支持 ~ 展开）
                    </label>
                    <input
                      id="ws-manual-path"
                      className="input"
                      value={manualPath}
                      onChange={(e) => setManualPath(e.target.value)}
                      placeholder="~/Documents/Articles"
                    />
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={createIfMissing}
                          onChange={(e) => setCreateIfMissing(e.target.checked)}
                        />
                        若目录不存在则自动创建
                      </label>
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        disabled={busy || !manualPath.trim()}
                      >
                        应用路径
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="field-group" style={{ gap: 10 }}>
            <div>
              <div className="field-label" style={{ fontSize: 13 }}>
                默认 AI 模型
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 2 }}>
                用于 03 AI 审核改稿、05 衍生稿与 06 平台发布内容的默认模型。
              </div>
            </div>

            <div className="settings-option-list" role="radiogroup" aria-label="默认 AI 模型">
              {MODEL_OPTIONS.map((opt) => {
                const isSelected = model === opt.alias;
                return (
                  <div
                    key={opt.alias}
                    className={`settings-option-card ${isSelected ? 'selected' : ''}`}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className="settings-option-header"
                      disabled={busy}
                      onClick={async () => {
                        setModel(opt.alias);
                        await onUpdateModel(opt.alias);
                      }}
                    >
                      <span className="settings-radio-dot" aria-hidden="true" />
                      <span className="settings-option-head-text">
                        <span className="settings-option-title-row">
                          <span className="settings-option-title">{opt.label}</span>
                          {isSelected && <span className="settings-active-pill">当前使用</span>}
                        </span>
                        <span className="settings-option-desc">{opt.desc}</span>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
