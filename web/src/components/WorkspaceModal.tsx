import React, { useEffect, useState } from 'react';
import type { AiModelAlias, ObsidianVaultCandidate } from '../types';

type SettingsTab = 'storage' | 'model';
type StorageMode = 'default' | 'custom';

interface WorkspaceModalProps {
  open: boolean;
  workspaceDir: string;
  defaultWorkspaceDir: string;
  isDefaultWorkspace: boolean;
  defaultModel: AiModelAlias;
  detectedVaults: ObsidianVaultCandidate[];
  busy: boolean;
  onClose: () => void;
  onPickNativePath: () => Promise<{ path: string; isObsidian: boolean } | null>;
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

function matchesDetectedVault(
  dirPath: string,
  detectedVaults: ObsidianVaultCandidate[],
): boolean {
  const normalized = stripTrailingSlashes(dirPath.trim());
  if (!normalized) return false;
  return detectedVaults.some((v) => {
    const vp = stripTrailingSlashes(v.path.trim());
    return Boolean(vp) && (normalized === vp || normalized.startsWith(`${vp}/`));
  });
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
  onPickNativePath,
  onSelectPath,
  onUpdateModel,
}) => {
  const activeMode: StorageMode = isDefaultWorkspace ? 'default' : 'custom';

  const [activeTab, setActiveTab] = useState<SettingsTab>('storage');
  const [storageMode, setStorageMode] = useState<StorageMode>(activeMode);
  const [pendingCustomPath, setPendingCustomPath] = useState<string>(() =>
    isDefaultWorkspace ? '' : workspaceDir,
  );
  const [pendingCustomObsidian, setPendingCustomObsidian] = useState<boolean | null>(null);
  const [model, setModel] = useState<AiModelAlias>(defaultModel);

  useEffect(() => {
    if (!open) return;
    setActiveTab('storage');
    setModel(defaultModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setStorageMode(isDefaultWorkspace ? 'default' : 'custom');
    setPendingCustomPath(isDefaultWorkspace ? '' : workspaceDir);
    setPendingCustomObsidian(null);
  }, [open, workspaceDir, isDefaultWorkspace]);

  useEffect(() => {
    setModel(defaultModel);
  }, [defaultModel]);

  if (!open) return null;

  const trimmedCustomPath = pendingCustomPath.trim();
  const displayPathForObsidianCheck =
    trimmedCustomPath || (!isDefaultWorkspace ? workspaceDir.trim() : '');
  const isCustomObsidian =
    Boolean(displayPathForObsidianCheck) &&
    (pendingCustomObsidian !== null
      ? pendingCustomObsidian
      : matchesDetectedVault(displayPathForObsidianCheck, detectedVaults));
  const canApplyCustom =
    Boolean(trimmedCustomPath) &&
    (isDefaultWorkspace ||
      stripTrailingSlashes(trimmedCustomPath) !== stripTrailingSlashes(workspaceDir.trim()));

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

            {/* 2. 自定义本地目录 */}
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
                    <span className="settings-option-title">2. 自定义本地目录</span>
                    {activeMode === 'custom' && (
                      <span className="settings-active-pill">当前使用</span>
                    )}
                  </span>
                  <span className="settings-option-desc">
                    选择本机任意文件夹作为文章存放路径（支持 Obsidian Vault）。
                  </span>
                </span>
              </button>

              {storageMode === 'custom' && (
                <div className="settings-option-body">
                  {trimmedCustomPath ? (
                    <div className="settings-path-box settings-path-box-row">
                      <span className="settings-path-text">{trimmedCustomPath}</span>
                      {isCustomObsidian && (
                        <span className="settings-obsidian-tag">Obsidian</span>
                      )}
                    </div>
                  ) : (
                    <div className="settings-path-box">
                      <span style={{ color: 'var(--text-tertiary)' }}>
                        尚未选择文件夹，请点击下方按钮在 Finder 中选择
                      </span>
                    </div>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={async () => {
                        const picked = await onPickNativePath();
                        if (picked) {
                          setPendingCustomPath(picked.path);
                          setPendingCustomObsidian(picked.isObsidian);
                        }
                      }}
                    >
                      在 Finder 中选择文件夹…
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy || !canApplyCustom}
                      onClick={async () => {
                        await onSelectPath(trimmedCustomPath, false);
                        onClose();
                      }}
                    >
                      按当前路径作为工作区
                    </button>
                  </div>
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
                用于 03 审核改稿、05 衍生与 06 发布内容的默认模型。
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
