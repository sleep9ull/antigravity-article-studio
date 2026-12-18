import React from 'react';

interface TopBarProps {
  canCreateArticle: boolean;
  loading: boolean;
  onOpenPipelineModal: () => void;
  onOpenWorkspaceModal: () => void;
  onOpenNewArticle: () => void;
  onRefresh: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  canCreateArticle,
  loading,
  onOpenPipelineModal,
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
      </div>

      <div className="top-bar-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm top-bar-pipeline-btn"
          onClick={onOpenPipelineModal}
          title="查看 6 阶段写作流水线"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          <span>写作流水线</span>
        </button>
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
