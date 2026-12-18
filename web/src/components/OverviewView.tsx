import React, { useEffect, useMemo, useState } from 'react';
import type {
  AiJobRecord,
  ArticleSummary,
  DailyActivity,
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

const PIPELINE_STAGES: Array<{
  num: string;
  title: string;
  role: string;
  roleType: 'human' | 'collab';
  desc: string;
}> = [
  {
    num: '01',
    title: '选题',
    role: '人定命题 · AI 逼问',
    roleType: 'collab',
    desc: '只填标题与动机；可选用 AI 收敛单一论点或调研反例。',
  },
  {
    num: '02',
    title: '初稿',
    role: '人类独占',
    roleType: 'human',
    desc: '手写或语音口述完成初稿，受防覆写保护，不让 AI 代写。',
  },
  {
    num: '03',
    title: 'AI 审核稿',
    role: '先打批注 · 再重组',
    roleType: 'collab',
    desc: 'AI 先按 5 条红线挑刺打批注，你裁决后再反平滑分叉改稿。',
  },
  {
    num: '04',
    title: '定稿',
    role: '人类最终塑形',
    roleType: 'human',
    desc: '亲手打磨终稿温度与节奏，发稿前做朗读与人味自检。',
  },
  {
    num: '05',
    title: '衍生稿',
    role: 'AI 机械适配',
    roleType: 'collab',
    desc: '基于定稿改写英文版、摘要或 Newsletter，保留一手案例。',
  },
  {
    num: '06',
    title: '平台发布',
    role: 'AI 多端输出',
    roleType: 'collab',
    desc: '适配 X / 公众号 / 小红书或 Markdown 直出，拒绝模板腔。',
  },
];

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

function getHeatmapLevel(articlesUpdated: number, wordCount: number): string {
  if (articlesUpdated <= 0 && wordCount <= 0) return '0';
  if (wordCount >= 2500 || articlesUpdated >= 3) return '4';
  if (wordCount >= 1000 || articlesUpdated >= 2) return '3';
  if (wordCount >= 300) return '2';
  return '1';
}

function parseLocalIsoDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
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
  const [hoveredDay, setHoveredDay] = useState<DailyActivity | null>(null);
  const [pipelineOpen, setPipelineOpen] = useState(false);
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

  const calendarStats = useMemo(() => {
    const series = stats.activityByDate;
    const isDayActive = (d: DailyActivity) => d.articlesUpdated > 0 || d.wordCount > 0;
    let activeDays = 0;
    for (const day of series) {
      if (isDayActive(day)) activeDays += 1;
    }

    let currentStreak = 0;
    if (series.length > 0) {
      let idx = series.length - 1;
      if (!isDayActive(series[idx]) && series.length >= 2 && isDayActive(series[idx - 1])) {
        idx -= 1;
      }
      while (idx >= 0 && isDayActive(series[idx])) {
        currentStreak += 1;
        idx -= 1;
      }
    }

    const weeks: Array<Array<DailyActivity | null>> = [];
    const monthLabels: Array<{ col: number; label: string }> = [];

    if (series.length > 0) {
      const firstDate = parseLocalIsoDate(series[0].date);
      const mondayOffset = (firstDate.getDay() + 6) % 7;
      const padded: Array<DailyActivity | null> = [
        ...Array<null>(mondayOffset).fill(null),
        ...series,
      ];

      for (let i = 0; i < padded.length; i += 7) {
        const col = padded.slice(i, i + 7);
        while (col.length < 7) col.push(null);
        weeks.push(col);
      }

      let lastMonth = -1;
      let lastShownCol = -4;
      weeks.forEach((colCells, colIdx) => {
        const firstReal = colCells.find((c): c is DailyActivity => c !== null);
        if (!firstReal) return;
        const firstRealDate = parseLocalIsoDate(firstReal.date);
        const startMonth = firstRealDate.getMonth() + 1;

        if (colIdx === 0) {
          lastMonth = startMonth;
          if (firstRealDate.getDate() <= 15) {
            monthLabels.push({ col: 0, label: `${startMonth}月` });
            lastShownCol = 0;
          }
          return;
        }

        for (const cell of colCells) {
          if (!cell) continue;
          const m = parseLocalIsoDate(cell.date).getMonth() + 1;
          if (m !== lastMonth) {
            lastMonth = m;
            if (colIdx - lastShownCol >= 3) {
              monthLabels.push({ col: colIdx, label: `${m}月` });
              lastShownCol = colIdx;
            }
            break;
          }
        }
      });
    }

    return {
      weeks,
      monthLabels,
      activeDays,
      currentStreak,
    };
  }, [stats.activityByDate]);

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
        {/* Unified Editorial Momentum Dashboard */}
        <section className="momentum-dashboard" aria-label="写作日积累概览">
          <div className="momentum-summary">
            <div className="momentum-eyebrow">写作日积累</div>
            <div className="momentum-hero">
              <span className="momentum-hero-value">{stats.totalWords.toLocaleString()}</span>
              <span className="momentum-hero-unit">字</span>
            </div>
            <div className="momentum-hero-sub">
              共 {stats.totalArticles} 篇文章 · 近 30 天产出 {stats.wordsLast30Days.toLocaleString()} 字
            </div>

            <div className="momentum-mini-grid">
              <div className="momentum-mini-item">
                <span className="momentum-mini-label">活跃天数</span>
                <strong className="momentum-mini-value">{calendarStats.activeDays} 天</strong>
              </div>
              <div className="momentum-mini-item">
                <span className="momentum-mini-label">当前连续</span>
                <strong className="momentum-mini-value">{calendarStats.currentStreak} 天</strong>
              </div>
              <div className="momentum-mini-item">
                <span className="momentum-mini-label">衍生 / 平台</span>
                <strong className="momentum-mini-value">
                  {stats.totalDerivatives} / {stats.totalOutputs}
                </strong>
              </div>
            </div>
          </div>

          <div className="momentum-calendar-pane">
            <div className="momentum-calendar-header">
              <span className="momentum-hover-readout">
                {hoveredDay
                  ? `${hoveredDay.date} · ${
                      hoveredDay.articlesUpdated > 0
                        ? `${hoveredDay.articlesUpdated} 篇更新`
                        : '无更新'
                    }${hoveredDay.wordCount > 0 ? ` · ${hoveredDay.wordCount.toLocaleString()} 字` : ''}`
                  : `近 36 周 · ${calendarStats.activeDays} 天有写作记录`}
              </span>
              <div className="heatmap-legend">
                <span>少</span>
                <span className="heatmap-cell" data-level="0" />
                <span className="heatmap-cell" data-level="1" />
                <span className="heatmap-cell" data-level="2" />
                <span className="heatmap-cell" data-level="3" />
                <span className="heatmap-cell" data-level="4" />
                <span>多</span>
              </div>
            </div>

            <div className="momentum-calendar-scroll">
              <div
                className="heatmap-months"
                style={{
                  gridTemplateColumns: `22px repeat(${Math.max(calendarStats.weeks.length, 1)}, minmax(10px, 14px))`,
                }}
              >
                <span />
                {calendarStats.monthLabels.map((lbl) => (
                  <span
                    key={`${lbl.col}-${lbl.label}`}
                    className="heatmap-month-label"
                    style={{ gridColumn: lbl.col + 2 }}
                  >
                    {lbl.label}
                  </span>
                ))}
              </div>

              <div className="heatmap-body">
                <div className="heatmap-weekdays" aria-hidden="true">
                  <span>一</span>
                  <span />
                  <span>三</span>
                  <span />
                  <span>五</span>
                  <span />
                  <span />
                </div>

                <div
                  className="heatmap-weeks"
                  role="grid"
                  aria-label="近 36 周写作活跃度热力图"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(calendarStats.weeks.length, 1)}, minmax(10px, 14px))`,
                  }}
                >
                  {calendarStats.weeks.map((week, wIdx) => (
                    <div key={wIdx} className="heatmap-week-col">
                      {week.map((cell, dIdx) =>
                        cell ? (
                          <div
                            key={cell.date}
                            className="heatmap-cell"
                            data-level={getHeatmapLevel(cell.articlesUpdated, cell.wordCount)}
                            title={`${cell.date}: ${cell.articlesUpdated} 篇更新${cell.wordCount ? ` · ${cell.wordCount.toLocaleString()} 字` : ''}`}
                            onMouseEnter={() => setHoveredDay(cell)}
                            onMouseLeave={() =>
                              setHoveredDay((cur) => (cur?.date === cell.date ? null : cur))
                            }
                          />
                        ) : (
                          <div key={`empty-${wIdx}-${dIdx}`} className="heatmap-cell-empty" />
                        ),
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Collapsible 6-Stage Methodology Pipeline */}
        <section className="pipeline-card" aria-label="写作方法论流水线">
          <button
            type="button"
            className="pipeline-toggle"
            aria-expanded={pipelineOpen}
            onClick={() => setPipelineOpen((prev) => !prev)}
          >
            <div className="pipeline-toggle-left">
              <span className="pipeline-title">写作流水线</span>
              <span className="pipeline-mini-chain">
                01 选题 → 02 初稿 → 03 AI 审核 → 04 定稿 → 05 衍生 → 06 平台
              </span>
            </div>
            <div className="pipeline-toggle-right">
              <span className="pipeline-tagline">人定观点与终稿 · AI 诊断重组与分发</span>
              <span className="pipeline-toggle-label">{pipelineOpen ? '收起' : '展开'}</span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`pipeline-chevron ${pipelineOpen ? 'open' : ''}`}
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </div>
          </button>

          {pipelineOpen && (
            <div className="pipeline-body">
              <div className="pipeline-flow">
                {PIPELINE_STAGES.map((item) => (
                  <div key={item.num} className="pipeline-node">
                    <div className="pipeline-node-head">
                      <span className="pipeline-num">{item.num}</span>
                      <span className="pipeline-node-title">{item.title}</span>
                    </div>
                    <span className={`pipeline-role ${item.roleType}`}>{item.role}</span>
                    <div className="pipeline-node-desc">{item.desc}</div>
                  </div>
                ))}
              </div>
              <div className="pipeline-principle">
                核心原则：人类守住观点、真实经历与终稿质感；Agent 负责前期逼问调研、中期对抗式挑刺与反平滑重组、后期多平台适配。
              </div>
            </div>
          )}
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
              placeholder="搜索标题或标签..."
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
              {articles.length === 0 ? '当前文档库中还没有文章' : '没有符合筛选条件的文章'}
            </div>
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              {articles.length === 0
                ? '点击右上角「新建」，开始你的第一篇文章。'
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
                      <span>{art.primaryWordCount.toLocaleString()} 字</span>
                      <span>·</span>
                      <span>创建于 {formatDateShort(art.createdAt)}</span>
                      <span>·</span>
                      <span>更新于 {formatRelativeTime(art.updatedAt)}</span>
                    </div>
                  </div>

                  <div className="article-stage-group">
                    <span className="article-stage-label">
                      {STATUS_LABELS[art.status] ?? art.status}
                    </span>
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
