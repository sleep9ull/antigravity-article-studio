import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  placeholder?: string;
  readOnly?: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}

const MIN_EDITOR_HEIGHT = 360;

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  onSave,
  placeholder,
  readOnly = false,
  textareaRef,
}) => {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  const assignRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      innerRef.current = node;
      if (textareaRef) {
        textareaRef.current = node;
      }
    },
    [textareaRef],
  );

  const resizeTextarea = useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    const scrollParent = el.closest('.stage-section') as HTMLElement | null;
    const prevScrollTop = scrollParent?.scrollTop ?? 0;
    el.style.height = '0px';
    el.style.height = `${Math.max(el.scrollHeight, MIN_EDITOR_HEIGHT)}px`;
    if (scrollParent) {
      scrollParent.scrollTop = prevScrollTop;
    }
  }, []);

  useLayoutEffect(() => {
    resizeTextarea();
  }, [value, resizeTextarea]);

  useEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth !== lastWidth) {
        lastWidth = el.clientWidth;
        resizeTextarea();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [resizeTextarea]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
    }
  };

  return (
    <textarea
      ref={assignRef}
      className="pure-editor-textarea"
      value={value}
      readOnly={readOnly}
      placeholder={placeholder || '使用 Markdown 直接写作... (Cmd/Ctrl + S 保存)'}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={handleKeyDown}
    />
  );
};
