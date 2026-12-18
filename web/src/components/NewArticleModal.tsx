import React, { useState } from 'react';

interface NewArticleModalProps {
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onCreate: (input: {
    title: string;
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
  const [topicNotes, setTopicNotes] = useState('');

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onCreate({
      title: title.trim(),
      topicNotes: topicNotes.trim(),
    });
    setTitle('');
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
            <label className="field-label" htmlFor="new-art-notes">
              核心观点 / 写作动机
            </label>
            <textarea
              id="new-art-notes"
              className="textarea"
              rows={6}
              value={topicNotes}
              onChange={(e) => setTopicNotes(e.target.value)}
              placeholder="围绕标题简要展开：核心观点、写作动机、想讲清楚的问题或灵感…"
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
