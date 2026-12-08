import React, { useMemo } from 'react';
import { renderSafeMarkdownHtml } from '../utils/markdown';

export type EditorViewMode = 'edit' | 'split' | 'preview';

interface MarkdownEditorProps {
  value: string;
  mode: EditorViewMode;
  onChange: (next: string) => void;
  onSave: () => void;
  placeholder?: string;
  readOnly?: boolean;
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  mode,
  onChange,
  onSave,
  placeholder,
  readOnly = false,
}) => {
  const previewHtml = useMemo(
    () => (mode === 'edit' ? '' : renderSafeMarkdownHtml(value)),
    [mode, value],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
    }
  };

  return (
    <div className={`pure-editor-panes ${mode === 'split' ? 'split' : ''}`}>
      {mode !== 'preview' && (
        <textarea
          className="pure-editor-textarea"
          value={value}
          readOnly={readOnly}
          placeholder={placeholder || '使用 Markdown 直接写作... (Cmd/Ctrl + S 保存)'}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
        />
      )}
      {mode !== 'edit' && (
        <div
          className="pure-editor-preview md-preview"
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      )}
    </div>
  );
};
