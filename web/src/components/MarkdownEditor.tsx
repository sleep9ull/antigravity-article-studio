import React, { useMemo, useRef, useState } from 'react';
import { countMarkdownWords, renderSafeMarkdownHtml } from '../utils/markdown';

export type EditorViewMode = 'edit' | 'split' | 'preview';

interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  placeholder?: string;
  readOnly?: boolean;
  referenceLabel?: string;
  referenceContent?: string;
  extraToolbarRight?: React.ReactNode;
  onModeChange?: (mode: EditorViewMode) => void;
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  onSave,
  placeholder,
  readOnly = false,
  referenceLabel,
  referenceContent,
  extraToolbarRight,
  onModeChange,
}) => {
  const [mode, setMode] = useState<EditorViewMode>('edit');
  const [showReference, setShowReference] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const wc = useMemo(() => countMarkdownWords(value), [value]);
  const previewHtml = useMemo(
    () => (mode === 'edit' ? '' : renderSafeMarkdownHtml(value)),
    [mode, value],
  );
  const refHtml = useMemo(
    () => (showReference && referenceContent ? renderSafeMarkdownHtml(referenceContent) : ''),
    [showReference, referenceContent],
  );

  const wrapSelection = (before: string, after = '', fallback = '文本') => {
    const el = textareaRef.current;
    if (!el || readOnly) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const prefixLine = (prefix: string) => {
    const el = textareaRef.current;
    if (!el || readOnly) return;
    const start = el.selectionStart ?? 0;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const next = value.slice(0, lineStart) + prefix + value.slice(lineStart);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0 }}>
      {showReference && referenceContent !== undefined && (
        <div className="ref-drawer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong style={{ fontSize: 12 }}>{referenceLabel || '参考内容'}</strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowReference(false)}
            >
              收起
            </button>
          </div>
          <div
            className="md-preview"
            style={{ fontSize: 13 }}
            dangerouslySetInnerHTML={{ __html: refHtml }}
          />
        </div>
      )}

      <div className="editor-container">
        <div className="editor-toolbar">
          <div className="toolbar-group">
            {!readOnly && (
              <>
                <button type="button" className="tool-btn" onClick={() => prefixLine('# ')} title="一级标题">
                  H1
                </button>
                <button type="button" className="tool-btn" onClick={() => prefixLine('## ')} title="二级标题">
                  H2
                </button>
                <button type="button" className="tool-btn" onClick={() => prefixLine('### ')} title="三级标题">
                  H3
                </button>
                <button type="button" className="tool-btn" onClick={() => wrapSelection('**', '**', '加粗文本')} title="加粗">
                  B
                </button>
                <button type="button" className="tool-btn" onClick={() => wrapSelection('*', '*', '斜体文本')} title="斜体">
                  I
                </button>
                <button type="button" className="tool-btn" onClick={() => prefixLine('> ')} title="引用">
                  Quote
                </button>
                <button type="button" className="tool-btn" onClick={() => prefixLine('- ')} title="无序列表">
                  List
                </button>
                <button type="button" className="tool-btn" onClick={() => wrapSelection('`', '`', 'code')} title="行内代码">
                  Code
                </button>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={() => wrapSelection('[', '](https://)', '链接描述')}
                  title="链接"
                >
                  Link
                </button>
              </>
            )}
            {referenceContent !== undefined && (
              <button
                type="button"
                className={`tool-btn ${showReference ? 'active' : ''}`}
                onClick={() => setShowReference((prev) => !prev)}
              >
                {showReference ? '隐藏参考' : `参考: ${referenceLabel || '选题'}`}
              </button>
            )}
          </div>

          <div className="toolbar-group">
            <span style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginRight: 6 }}>
              {wc.total.toLocaleString()} 字{wc.readingMinutes > 0 ? ` · ${wc.readingMinutes} 分钟` : ''}
            </span>
            {extraToolbarRight}
            <div className="subtabs">
              {(
                [
                  ['edit', '编辑'],
                  ['split', '分栏'],
                  ['preview', '预览'],
                ] as Array<[EditorViewMode, string]>
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  className={`subtab ${mode === m ? 'active' : ''}`}
                  onClick={() => {
                    setMode(m);
                    onModeChange?.(m);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`editor-panes ${mode === 'split' ? 'split' : ''}`}>
          {mode !== 'preview' && (
            <textarea
              ref={textareaRef}
              className="editor-textarea"
              value={value}
              readOnly={readOnly}
              placeholder={placeholder || '使用 Markdown 写作... (Cmd/Ctrl + S 立即保存)'}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          )}
          {mode !== 'edit' && (
            <div
              className="editor-preview md-preview"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
