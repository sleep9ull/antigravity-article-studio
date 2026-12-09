import React from 'react';

interface TopBarProps {
  workspaceDir: string;
  canCreateArticle: boolean;
  loading: boolean;
  onOpenWorkspaceModal: () => void;
  onOpenNewArticle: () => void;
  onRefresh: () => void;
}

function shortenPath(fullPath: string): string {
  if (!fullPath) return '未选择 Obsidian 文件夹';
  const parts = fullPath.split('/').filter(Boolean);
  if (parts.length <= 3) return fullPath;
  return `…/${parts.slice(-2).join('/')}`;
}

export const TopBar: React.FC<TopBarProps> = ({
  workspaceDir,
  canCreateArticle,
  loading,
  onOpenWorkspaceModal,
  onOpenNewArticle,
  onRefresh,
}) => {
  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span>Article Studio</span>
        </div>
        <button
          type="button"
          className="workspace-pill"
          onClick={onOpenWorkspaceModal}
          title={workspaceDir || '点击选择 Obsidian 工作文件夹'}
        >
          <span>Obsidian:</span>
          <span className="workspace-pill-path">{shortenPath(workspaceDir)}</span>
        </button>
      </div>

      <div className="top-bar-actions">
        <button
          type="button"
          className="top-bar-icon-btn"
          onClick={onRefresh}
          disabled={loading}
          title="重新扫描 Obsidian 工作文件夹"
          aria-label="刷新"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={loading ? 'icon-spinning' : undefined}
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={onOpenNewArticle}
          disabled={!canCreateArticle}
        >
          新建
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={onOpenWorkspaceModal}
        >
          设置
        </button>
      </div>
    </header>
  );
};
