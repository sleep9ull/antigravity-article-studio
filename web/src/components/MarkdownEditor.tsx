import React, { useCallback } from 'react';

interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  placeholder?: string;
  readOnly?: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  onSave,
  placeholder,
  readOnly = false,
  textareaRef,
}) => {
  const resolvedPlaceholder = placeholder || '使用 Markdown 直接写作... (Cmd/Ctrl + S 保存)';

  const assignRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      if (textareaRef) {
        textareaRef.current = node;
      }
    },
    [textareaRef],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
    }
  };

  return (
    <div className="pure-editor-grow-wrap">
      <div className="pure-editor-mirror" aria-hidden="true">
        {`${value || resolvedPlaceholder}\n`}
      </div>
      <textarea
        ref={assignRef}
        className="pure-editor-textarea"
        value={value}
        readOnly={readOnly}
        placeholder={resolvedPlaceholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  );
};
