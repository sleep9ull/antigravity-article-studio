import React, { useEffect, useMemo, useState } from 'react';
import type { Stage1Artifact } from '../types';
import { renderSafeMarkdownHtml } from '../utils/markdown';

interface Stage1ArtifactCanvasProps {
  artifact: Stage1Artifact | null;
  runningAction?: 'topic_feedback' | 'topic_sharpen_claim' | 'topic_research_evidence' | null;
  onCopyMarkdown: (text: string, label: string) => Promise<void>;
  onDeleteArtifact: (file: string) => Promise<void>;
}

function formatArtifactTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function formatModelLabel(model: string): string {
  if (!model) return '';
  if (model === 'pro') return 'Pro';
  if (model === 'flash') return 'Flash';
  if (model === 'flash_lite') return 'Flash Lite';
  return model;
}

export const Stage1ArtifactCanvas: React.FC<Stage1ArtifactCanvasProps> = ({
  artifact,
  runningAction = null,
  onCopyMarkdown,
  onDeleteArtifact,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [snapshotExpanded, setSnapshotExpanded] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setSnapshotExpanded(false);
  }, [artifact?.id]);

  const renderedHtml = useMemo(
    () => (artifact ? renderSafeMarkdownHtml(artifact.content) : ''),
    [artifact],
  );

  if (!artifact) {
    return (
      <div className="stage1-artifact-inner">
        <div className="stage1-artifact-empty">
          {runningAction ? (
            <div className="stage1-artifact-empty-running">
              <span className="spinner" />
              <span>
                {runningAction === 'topic_feedback'
                  ? 'Agent 正在分析你的选题并生成完整反馈…'
                  : runningAction === 'topic_sharpen_claim'
                    ? 'Agent 正在提炼单一命题与认知缺口…'
                    : 'Agent 正在调研反方观点与一手线索…'}
              </span>
            </div>
          ) : (
            <>
              <div className="stage1-artifact-empty-title">Agent 选题反馈</div>
              <p className="stage1-artifact-empty-desc">
                在左侧撰写并微调核心观点，点击左侧栏「生成选题反馈」，Agent 将从核心主张、认知缺口、反方质疑与一手追问生成完整只读反馈；每轮产物都会自动保留。
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const trimmedSnapshot = artifact.sourceTopicSnapshot.trim();
  const needsExpand =
    trimmedSnapshot.length > 140 || trimmedSnapshot.split(/\r?\n/).length > 2;
  const formattedTime = formatArtifactTime(artifact.createdAt || artifact.updatedAt);
  const modelLabel = formatModelLabel(artifact.model);

  return (
    <div className="stage1-artifact-inner">
      <div className="stage1-artifact-header">
        {runningAction && (
          <div className="stage1-artifact-running-bar">
            <span className="spinner" />
            <span>正在生成新一轮材料，完成后自动切换…</span>
          </div>
        )}

        <div className="stage1-artifact-topbar">
          <div className="stage1-artifact-meta">
            <span className="stage3-version-pill">
              #{artifact.seq} · {artifact.title}
            </span>
            <span className="stage1-artifact-readonly-tag">只读</span>
            {formattedTime && <span>{formattedTime}</span>}
            {modelLabel && <span>· {modelLabel}</span>}
            <span>· {artifact.wordCount.toLocaleString()} 字</span>
          </div>

          <div className="stage1-artifact-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void onCopyMarkdown(artifact.content, artifact.title)}
            >
              复制
            </button>
            {confirmDelete ? (
              <div className="stage3-clear-confirm-group">
                <button
                  type="button"
                  className="stage3-clear-all-btn danger"
                  onClick={() => {
                    setConfirmDelete(false);
                    void onDeleteArtifact(artifact.file);
                  }}
                >
                  确认删除
                </button>
                <button
                  type="button"
                  className="stage3-clear-all-btn"
                  onClick={() => setConfirmDelete(false)}
                >
                  取消
                </button>
              </div>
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
        </div>

        {trimmedSnapshot && (
          <div className="stage1-artifact-source">
            <div className="stage1-artifact-source-head">
              <span>本次生成所基于的「核心观点 / 写作动机」</span>
              {needsExpand && (
                <button
                  type="button"
                  className="stage1-source-toggle"
                  onClick={() => setSnapshotExpanded((prev) => !prev)}
                >
                  {snapshotExpanded ? '收起' : '展开'}
                </button>
              )}
            </div>
            <div
              className={`stage1-artifact-source-text ${
                !snapshotExpanded && needsExpand ? 'clamped' : ''
              }`}
            >
              {trimmedSnapshot}
            </div>
          </div>
        )}
      </div>

      <div
        className="md-preview stage1-artifact-body"
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    </div>
  );
};
