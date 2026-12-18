import React, { useEffect, useMemo, useState } from 'react';
import type {
  AiJobRecord,
  ArticleSummary,
  ObsidianVaultCandidate,
  OverviewSortKey,
  OverviewStageFilter,
  OverviewStats,
} from '../types';

interface OverviewViewProps {
  workspaceDir: string;
  workspaceExists: boolean;
  defaultWorkspaceDir: string;
  stats: OverviewStats;
  articles: ArticleSummary[];
  detectedVaults: ObsidianVaultCandidate[];
  activeJobs: AiJobRecord[];
  busy: boolean;
  onPickNativeWorkspace: () => Promise<void>;
  onSelectWorkspacePath: (dirPath: string, createIfMissing: boolean) => Promise<void>;
  onOpenArticle: (articleId: string, stage?: '01' | '02' | '03' | '04' | '05' | '06') => Promise<void>;
  onOpenInObsidian: (targetPath: string) => Promise<void>;
  onRevealInFinder: (targetPath: string) => Promise<void>;
  onCopyPath: (targetPath: string) => Promise<void>;
  onUpgradeLegacy: (articleId: string) => Promise<void>;
  onDeleteArticle: (articleId: string) => Promise<void>;
  onOpenNewArticle: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  topic: '01 选题',
  draft: '02 初稿',
  reviewing: '03 审核中',
  polished: '03 AI 审核稿',
  final: '04 定稿',
  published: '已发布',
};

function matchesStageFilter(article: ArticleSummary, filter: OverviewStageFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'published') return article.status === 'published';
  if (filter === 'outputs') return article.stages.outputsCount > 0;
  if (filter === 'derivatives') return article.stages.derivativesCount > 0;
  if (filter === 'final') return article.stages.final && article.status !== 'published';
  if (filter === 'polished') {
    return article.stages.polished && !article.stages.final && article.status !== 'published';
  }
  if (filter === 'draft') {
    return (
      article.stages.draft &&
      !article.stages.polished &&
      !article.stages.final &&
      article.status !== 'published'
    );
  }
  if (filter === 'topic') {
    return (
      !article.stages.draft &&
      !article.stages.polished &&
      !article.stages.final &&
      article.status !== 'published'
    );
  }
  return true;
}

function formatDateShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatRelativeTime(iso: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  const diffMin = Math.floor((Date.now() - ms) / 60_000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} 小时前`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays} 天前`;
  return formatDateShort(iso);
}

function getHeatmapLevel(count: number): string {
  if (count <= 0) return '0';
  if (count === 1) return '1';
  if (count === 2) return '2';
  return '3';
}

function preferredOpenPath(article: ArticleSummary): string {
  if (article.isLegacySingleFile && article.legacyFilePath) {
    return article.legacyFilePath;
  }
  if (article.stages.final) return `${article.folderPath}/04-final.md`;
  if (article.stages.polished) return `${article.folderPath}/03-polished.md`;
  if (article.stages.draft) return `${article.folderPath}/02-draft.md`;
  return `${article.folderPath}/01-topic.md`;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  workspaceDir,
  workspaceExists,
  defaultWorkspaceDir,
  stats,
  articles,
  detectedVaults,
  activeJobs,
  busy,
  onPickNativeWorkspace,
  onSelectWorkspacePath,
  onOpenArticle,
  onOpenInObsidian,
  onRevealInFinder,
  onCopyPath,
  onUpgradeLegacy,
  onDeleteArticle,
  onOpenNewArticle,
}) => {
  const [manualPath, setManualPath] = useState(workspaceDir || '');
  const [stageFilter, setStageFilter] = useState<OverviewStageFilter>('all');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<OverviewSortKey>('updated');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [activeMenu, setActiveMenu] = useState<{
    articleId: string;
    kind: 'open' | 'more';
  } | null>(null);

  useEffect(() => {
    if (!activeMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-action-menu-wrap="true"]')) {
        setActiveMenu(null);
        setConfirmDeleteId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActiveMenu(null);
        setConfirmDeleteId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeMenu]);

  const runningArticleIds = useMemo(() => {
    const set = new Set<string>();
    for (const j of activeJobs) {
      if (j.status === 'running') set.add(j.articleId);
    }
    return set;
  }, [activeJobs]);

  const filteredArticles = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = articles.filter((a) => {
      if (!matchesStageFilter(a, stageFilter)) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.folderName.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q)) ||
        a.angle.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      if (sortKey === 'words') return b.primaryWordCount - a.primaryWordCount;
      if (sortKey === 'created') return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (sortKey === 'title') return a.title.localeCompare(b.title, 'zh-Hans-CN');
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
    return list;
  }, [articles, stageFilter, query, sortKey]);

  if (!workspaceDir || !workspaceExists) {
    return (
      <div className="main-scroll">
        <div className="onboarding-card">
          <div>
            <h1 className="onboarding-title">欢迎使用 Article Studio</h1>
            <p className="onboarding-subtitle">
              文章默认保存在插件本地目录即可开箱写作，也可随时选择 Obsidian 文件夹作为文档库，覆盖「01 选题 → 02 初稿 → 03 AI 审核稿 → 04 定稿 → 05 衍生稿 → 06 平台发布」全流程。
            </p>
          </div>

          {workspaceDir && !workspaceExists && (
            <div className="banner banner-warning" style={{ borderRadius: 8, border: '1px solid var(--border-primary)' }}>
              <span>已配置的文件夹不存在：{workspaceDir}</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onSelectWorkspacePath(workspaceDir, true)}
              >
                立即创建该目录
              </button>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {defaultWorkspaceDir && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => onSelectWorkspacePath(defaultWorkspaceDir, true)}
              >
                使用插件默认本地目录
              </button>
            )}
            <button
              type="button"
              className={defaultWorkspaceDir ? 'btn' : 'btn btn-primary'}
              disabled={busy}
              onClick={onPickNativeWorkspace}
            >
              在 Finder 中选择文件夹…
            </button>
          </div>

          {detectedVaults.length > 0 && (
            <div className="field-group">
              <div className="field-label">已检测到的 Obsidian Vault（点击子目录直接启用）</div>
              <div className="vault-list">
                {detectedVaults.map((v) => (
                  <div key={v.id} className="vault-box">
                    <div className="vault-header">
                      <strong style={{ fontSize: 13 }}>{v.name}</strong>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => onSelectWorkspacePath(v.path, false)}
                      >
                        使用根目录
                      </button>
                    </div>
                    {v.subfolders.length > 0 && (
                      <div className="vault-chips">
                        {v.subfolders.map((sub) => (
                          <button
                            key={sub.path}
                            type="button"
                            className="folder-chip"
                            disabled={busy}
                            onClick={() => onSelectWorkspacePath(sub.path, false)}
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

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualPath.trim()) {
                void onSelectWorkspacePath(manualPath.trim(), true);
              }
            }}
            style={{ display: 'flex', gap: 8 }}
          >
            <input
              className="input"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="输入文件夹路径，例如 ~/Documents/Obsidian/Articles"
            />
            <button
              type="submit"
              className="btn"
              disabled={busy || !manualPath.trim()}
            >
              确认路径
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="main-scroll">
      <div className="container">
        {/* KPI Row */}
        <section className="kpi-grid" aria-label="写作统计概览">
          <div className="kpi-card">
            <span className="kpi-label">文章总数</span>
            <span className="kpi-value">{stats.totalArticles} 篇</span>
            <span className="kpi-sub">已发布 {stats.stageCounts.published} 篇</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">主稿总字数</span>
            <span className="kpi-value">{stats.totalWords.toLocaleString()}</span>
            <span className="kpi-sub">
              约 {stats.totalReadingMinutes} 分钟阅读 · 全阶段 {stats.totalAllStageWords.toLocaleString()} 字
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">近 30 天活跃产出</span>
            <span className="kpi-value">{stats.wordsLast30Days.toLocaleString()}</span>
            <span className="kpi-sub">近 30 天更新 {stats.articlesLast30Days} 篇文章</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-label">05 衍生 / 06 平台</span>
            <span className="kpi-value">
              {stats.totalDerivatives} / {stats.totalOutputs}
            </span>
            <span className="kpi-sub">
              {stats.stageCounts.derivatives} 篇有衍生 · {stats.stageCounts.outputs} 篇已出平台稿
            </span>
          </div>
        </section>

        {/* Activity Heatmap */}
        <section className="panel-card">
          <div className="panel-header">
            <span className="panel-title">近 12 周写作活跃度</span>
            <div className="heatmap-legend">
              <span>少</span>
              <span className="heatmap-cell" data-level="0" />
              <span className="heatmap-cell" data-level="1" />
              <span className="heatmap-cell" data-level="2" />
              <span className="heatmap-cell" data-level="3" />
              <span>多</span>
            </div>
          </div>
          <div className="heatmap-wrap">
            <div className="heatmap-grid" role="grid" aria-label="近 84 天写作活跃度热力图">
              {stats.activityByDate.map((d) => (
                <div
                  key={d.date}
                  className="heatmap-cell"
                  data-level={getHeatmapLevel(d.articlesUpdated)}
                  title={`${d.date}: ${d.articlesUpdated} 篇文章活动${d.wordCount ? ` · ${d.wordCount} 字` : ''}`}
                />
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div>工作流分布：</div>
              <div>
                01 选题 <strong>{stats.stageCounts.topic}</strong> · 02 初稿{' '}
                <strong>{stats.stageCounts.draft}</strong> · 03 AI 审核{' '}
                <strong>{stats.stageCounts.polished}</strong> · 04 定稿{' '}
                <strong>{stats.stageCounts.final}</strong> · 已发布{' '}
                <strong>{stats.stageCounts.published}</strong>
              </div>
            </div>
          </div>
        </section>

        {/* Filter & Search Bar */}
        <section className="filter-bar">
          <div className="filter-pills">
            {(
              [
                ['all', '全部', stats.totalArticles],
                ['topic', '01 选题', stats.stageCounts.topic],
                ['draft', '02 初稿', stats.stageCounts.draft],
                ['polished', '03 审核', stats.stageCounts.polished],
                ['final', '04 定稿', stats.stageCounts.final],
                ['derivatives', '05 衍生', stats.stageCounts.derivatives],
                ['outputs', '06 平台', stats.stageCounts.outputs],
                ['published', '已发布', stats.stageCounts.published],
              ] as Array<[OverviewStageFilter, string, number]>
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                className={`filter-pill ${stageFilter === key ? 'active' : ''}`}
                onClick={() => setStageFilter(key)}
              >
                <span>{label}</span>
                <span className="pill-count">{count}</span>
              </button>
            ))}
          </div>

          <div className="search-controls">
            <input
              className="input search-input"
              placeholder="搜索标题、标签、目录..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className="select sort-select"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as OverviewSortKey)}
              aria-label="排序方式"
            >
              <option value="updated">最近更新</option>
              <option value="created">创建时间</option>
              <option value="words">字数最多</option>
              <option value="title">标题排序</option>
            </select>
          </div>
        </section>

        {/* Article List */}
        {filteredArticles.length === 0 ? (
          <div className="panel-card" style={{ alignItems: 'center', padding: 32, textAlign: 'center' }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              {articles.length === 0 ? '该 Obsidian 文件夹中还没有文章' : '没有符合筛选条件的文章'}
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              {articles.length === 0
                ? '点击右上角「+ 新建文章」，开始你的第一篇四阶段写作。'
                : '试试清空搜索关键词或切换到「全部」标签。'}
            </div>
            {articles.length === 0 && (
              <button type="button" className="btn btn-primary" onClick={onOpenNewArticle}>
                + 新建第一篇文章
              </button>
            )}
          </div>
        ) : (
          <div className="article-list">
            {filteredArticles.map((art) => {
              const isAiRunning = runningArticleIds.has(art.id);
              const isConfirmingDelete = confirmDeleteId === art.id;
              const isOpenMenuOpen =
                activeMenu?.articleId === art.id && activeMenu.kind === 'open';
              const isMoreMenuOpen =
                activeMenu?.articleId === art.id && activeMenu.kind === 'more';
              const hasRowMenuOpen = isOpenMenuOpen || isMoreMenuOpen;
              const targetFilePath = preferredOpenPath(art);
              const copyTargetPath =
                art.isLegacySingleFile && art.legacyFilePath
                  ? art.legacyFilePath
                  : art.folderPath;
              return (
                <div key={art.id} className={`article-row ${hasRowMenuOpen ? 'menu-open' : ''}`}>
                  <div
                    className="article-main"
                    onClick={() =>
                      onOpenArticle(
                        art.id,
                        art.stages.final
                          ? '04'
                          : art.stages.polished
                            ? '03'
                            : art.stages.draft
                              ? '02'
                              : '01',
                      )
                    }
                  >
                    <div className="article-title-line">
                      <span className="article-title">{art.title}</span>
                      {art.isLegacySingleFile && (
                        <span className="legacy-badge" title="根目录原有 .md 文件，可一键升级为四阶段目录">
                          单文件
                        </span>
                      )}
                      {isAiRunning && (
                        <span className="tag-badge" style={{ background: 'var(--bg-info)', color: 'var(--text-info)' }}>
                          <span className="spinner" style={{ width: 10, height: 10, marginRight: 4 }} />
                          AI 处理中
                        </span>
                      )}
                      {art.tags.slice(0, 4).map((tag) => (
                        <span key={tag} className="tag-badge">
                          #{tag}
                        </span>
                      ))}
                    </div>
                    <div className="article-meta-line">
                      <span>{STATUS_LABELS[art.status] ?? art.status}</span>
                      <span>·</span>
                      <span>创建于 {formatDateShort(art.createdAt)}</span>
                      <span>·</span>
                      <span>更新于 {formatRelativeTime(art.updatedAt)}</span>
                      <span>·</span>
                      <span style={{ opacity: 0.8 }}>{art.folderName}</span>
                    </div>
                  </div>

                  <div className="stage-dots" title="点击对应阶段直接打开">
                    <button
                      type="button"
                      className={`stage-dot ${art.stages.topic ? 'done' : ''}`}
                      onClick={() => onOpenArticle(art.id, '01')}
                      title={`01 选题 (${art.wordCounts.topic} 字)`}
                    >
                      01
                    </button>
                    <button
                      type="button"
                      className={`stage-dot ${art.stages.draft ? 'done' : ''}`}
                      onClick={() => onOpenArticle(art.id, '02')}
                      title={`02 初稿 (${art.wordCounts.draft} 字)`}
                    >
                      02
                    </button>
                    <button
                      type="button"
                      className={`stage-dot ${art.stages.polished ? 'done' : art.stages.review ? 'active' : ''}`}
                      onClick={() => onOpenArticle(art.id, '03')}
                      title={`03 AI 审核稿 (${art.wordCounts.polished} 字)`}
                    >
                      03
                    </button>
                    <button
                      type="button"
                      className={`stage-dot ${art.stages.final ? 'done' : ''}`}
                      onClick={() => onOpenArticle(art.id, '04')}
                      title={`04 定稿 (${art.wordCounts.final} 字)`}
                    >
                      04
                    </button>
                    <button
                      type="button"
                      className={`stage-dot ${art.stages.derivativesCount > 0 ? 'done' : ''}`}
                      onClick={() => onOpenArticle(art.id, '05')}
                      title={`05 衍生稿 (${art.stages.derivativesCount} 篇)`}
                    >
                      05{art.stages.derivativesCount > 0 ? `(${art.stages.derivativesCount})` : ''}
                    </button>
                    <button
                      type="button"
                      className={`stage-dot ${art.stages.outputsCount > 0 ? 'done' : ''}`}
                      onClick={() => onOpenArticle(art.id, '06')}
                      title={`06 平台发布 (${art.stages.outputsCount}/4)`}
                    >
                      06{art.stages.outputsCount > 0 ? `(${art.stages.outputsCount})` : ''}
                    </button>
                  </div>

                  <div className="article-metrics">
                    <div className="metric-words">{art.primaryWordCount.toLocaleString()} 字</div>
                  </div>

                  <div className="article-actions">
                    <div className="action-menu-wrap" data-action-menu-wrap="true">
                      <button
                        type="button"
                        className="btn btn-sm action-menu-trigger"
                        aria-haspopup="menu"
                        aria-expanded={isOpenMenuOpen}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(null);
                          setActiveMenu((cur) =>
                            cur?.articleId === art.id && cur.kind === 'open'
                              ? null
                              : { articleId: art.id, kind: 'open' },
                          );
                        }}
                      >
                        打开
                        <span className="action-menu-caret" aria-hidden="true">
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M7 17L17 7" />
                            <path d="M9 7h8v8" />
                          </svg>
                        </span>
                      </button>
                      {isOpenMenuOpen && (
                        <div className="action-menu-popover" role="menu">
                          <button
                            type="button"
                            className="action-menu-item"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenu(null);
                              void onRevealInFinder(targetFilePath);
                            }}
                          >
                            在 Finder 中打开
                          </button>
                          <button
                            type="button"
                            className="action-menu-item"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenu(null);
                              void onOpenInObsidian(targetFilePath);
                            }}
                          >
                            使用 Obsidian 打开
                          </button>
                          <button
                            type="button"
                            className="action-menu-item"
                            role="menuitem"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveMenu(null);
                              void onCopyPath(copyTargetPath);
                            }}
                          >
                            复制路径
                          </button>
                        </div>
                      )}
                    </div>
                    {art.isLegacySingleFile && (
                      <button
                        type="button"
                        className="btn btn-info btn-sm"
                        disabled={busy}
                        onClick={() => onUpgradeLegacy(art.id)}
                        title="迁移到 YYYY-MM-DD-slug/ 四阶段目录"
                      >
                        升级
                      </button>
                    )}
                    <div className="action-menu-wrap" data-action-menu-wrap="true">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm action-more-trigger"
                        aria-haspopup="menu"
                        aria-expanded={isMoreMenuOpen}
                        aria-label="更多"
                        title="更多操作"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(null);
                          setActiveMenu((cur) =>
                            cur?.articleId === art.id && cur.kind === 'more'
                              ? null
                              : { articleId: art.id, kind: 'more' },
                          );
                        }}
                      >
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <circle cx="5" cy="12" r="1.7" />
                          <circle cx="12" cy="12" r="1.7" />
                          <circle cx="19" cy="12" r="1.7" />
                        </svg>
                      </button>
                      {isMoreMenuOpen && (
                        <div className="action-menu-popover" role="menu">
                          {isConfirmingDelete ? (
                            <div className="action-menu-confirm" onClick={(e) => e.stopPropagation()}>
                              <div className="action-menu-confirm-text">
                                确认移入 .trash 回收站？
                              </div>
                              <div className="action-menu-confirm-actions">
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  取消
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  disabled={busy}
                                  onClick={async () => {
                                    setConfirmDeleteId(null);
                                    setActiveMenu(null);
                                    await onDeleteArticle(art.id);
                                  }}
                                >
                                  确认移入
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="action-menu-item danger"
                              role="menuitem"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteId(art.id);
                              }}
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.9"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M3 6h18" />
                                <path d="M8 6V4h8v2" />
                                <path d="M19 6l-1 14H6L5 6" />
                                <path d="M10 11v6" />
                                <path d="M14 11v6" />
                              </svg>
                              <span>移入回收站</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
