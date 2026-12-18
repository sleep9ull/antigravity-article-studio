import React, { useEffect, useMemo, useState } from 'react';
import type { Stage1Artifact } from '../types';
import { renderSafeMarkdownHtml, stripFrontmatter } from '../utils/markdown';

interface Stage2ReferencePaneProps {
  topicMarkdown: string;
  artifacts: Stage1Artifact[];
  onClose: () => void;
}

function formatArtifactShortTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
}

function kindShortLabel(artifact: Stage1Artifact): string {
  if (artifact.kind === 'feedback') return '选题反馈';
  if (artifact.kind === 'claim') return '论点逼问';
  return '反例与弹药';
}

export const Stage2ReferencePane: React.FC<Stage2ReferencePaneProps> = ({
  topicMarkdown,
  artifacts,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'feedback' | 'topic'>(() =>
    artifacts.length > 0 ? 'feedback' : 'topic',
  );
  const [selectedArtifactId, setSelectedArtifactId] = useState<string>(
    () => artifacts[0]?.id ?? '',
  );

  useEffect(() => {
    if (artifacts.length === 0) {
      setSelectedArtifactId('');
    } else if (!artifacts.some((a) => a.id === selectedArtifactId)) {
      setSelectedArtifactId(artifacts[0].id);
    }
  }, [artifacts, selectedArtifactId]);

  const activeArtifact = useMemo(
    () => artifacts.find((a) => a.id === selectedArtifactId) ?? artifacts[0] ?? null,
    [artifacts, selectedArtifactId],
  );

  const topicBody = useMemo(() => stripFrontmatter(topicMarkdown).trim(), [topicMarkdown]);

  const renderedHtml = useMemo(() => {
    if (activeTab === 'feedback') {
      return activeArtifact ? renderSafeMarkdownHtml(activeArtifact.content) : '';
    }
    return topicBody ? renderSafeMarkdownHtml(topicBody) : '';
  }, [activeArtifact, activeTab, topicBody]);

  return (
    <div className="stage2-ref-inner">
      <div className="stage2-ref-header">
        <div className="stage2-ref-tabs" role="tablist" aria-label="01 选题参考内容">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'feedback'}
            className={`stage2-ref-tab ${activeTab === 'feedback' ? 'active' : ''}`}
            onClick={() => setActiveTab('feedback')}
          >
            <span>选题反馈</span>
            {artifacts.length > 0 && (
              <span className="stage2-ref-count">{artifacts.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'topic'}
            className={`stage2-ref-tab ${activeTab === 'topic' ? 'active' : ''}`}
            onClick={() => setActiveTab('topic')}
          >
            01 选题原稿
          </button>
        </div>

        <button
          type="button"
          className="toast-close"
          onClick={onClose}
          title="收起参考栏"
          aria-label="收起参考栏"
        >
          ×
        </button>
      </div>

      <div className="stage2-ref-scroll">
        {activeTab === 'feedback' ? (
          activeArtifact ? (
            <>
              {artifacts.length > 1 && (
                <select
                  className="select stage2-ref-select"
                  value={activeArtifact.id}
                  onChange={(e) => setSelectedArtifactId(e.target.value)}
                  aria-label="选择选题反馈版本"
                >
                  {artifacts.map((item) => {
                    const t = formatArtifactShortTime(item.createdAt || item.updatedAt);
                    return (
                      <option key={item.id} value={item.id}>
                        #{item.seq} · {kindShortLabel(item)}
                        {t ? ` (${t})` : ''}
                      </option>
                    );
                  })}
                </select>
              )}
              <div
                className="md-preview stage2-ref-body"
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            </>
          ) : (
            <div className="stage2-ref-empty">
              01 阶段尚未生成选题反馈，可切换至「01 选题原稿」查看核心观点，或返回 01 阶段生成。
            </div>
          )
        ) : topicBody ? (
          <div
            className="md-preview stage2-ref-body"
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        ) : (
          <div className="stage2-ref-empty">01 选题原稿暂无正文内容。</div>
        )}
      </div>
    </div>
  );
};
