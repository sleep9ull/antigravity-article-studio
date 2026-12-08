import React, { useState } from 'react';

interface NewArticleModalProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onCreate: (input: {
    title: string;
    tags: string[];
    angle: string;
    audience: string;
    topicNotes: string;
  }) => Promise<void>;
}

export const NewArticleModal: React.FC<NewArticleModalProps> = ({
  open,
  busy,
  onClose,
  onCreate,
}) => {
  const [title, setTitle] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [angle, setAngle] = useState('');
  const [audience, setAudience] = useState('');
  const [topicNotes, setTopicNotes] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const tags = tagsText
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    await onCreate({
      title: title.trim(),
      tags,
      angle: angle.trim(),
      audience: audience.trim(),
      topicNotes: topicNotes.trim(),
    });
    setTitle('');
    setTagsText('');
    setAngle('');
    setAudience('');
    setTopicNotes('');
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">01 新建选题文章</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            取消
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field-group">
            <label className="field-label" htmlFor="new-art-title">
              文章标题 *
            </label>
            <input
              id="new-art-title"
              className="input"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：为什么我们在 2026 年重新构建写作工作流"
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="new-art-tags">
              标签（逗号分隔）
            </label>
            <input
              id="new-art-tags"
              className="input"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="例如：AI, 写作, 工具链"
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="new-art-angle">
              核心切入点 / 观点
            </label>
            <input
              id="new-art-angle"
              className="input"
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
              placeholder="你想打破什么误区，或者传递什么核心判断？"
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="new-art-audience">
              目标读者
            </label>
            <input
              id="new-art-audience"
              className="input"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="例如：独立开发者、技术写作者"
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="new-art-notes">
              初步大纲 / 灵感笔记（Markdown）
            </label>
            <textarea
              id="new-art-notes"
              className="textarea"
              rows={5}
              value={topicNotes}
              onChange={(e) => setTopicNotes(e.target.value)}
              placeholder={'1. 问题背景\n2. 关键洞察\n3. 实操路径'}
            />
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !title.trim()}
            >
              {busy ? <span className="spinner" /> : '创建文章目录'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
