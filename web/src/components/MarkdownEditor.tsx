import React, { useEffect, useMemo, useRef } from 'react';
import { Extension } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { joinFrontmatter, splitFrontmatter } from '../utils/markdown';

interface MarkdownEditorProps {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
  placeholder?: string;
  readOnly?: boolean;
  focusRef?: React.RefObject<(() => void) | null>;
}

function normalizeComparable(md: string): string {
  return md.replace(/\r\n/g, '\n').trimEnd();
}

function looksLikeMarkdown(text: string): boolean {
  return (
    /^#{1,6}\s+\S/m.test(text) ||
    /\*\*[^*\n]+\*\*/.test(text) ||
    /(^|[\s(])`[^`\n]+`/.test(text) ||
    /^```/m.test(text) ||
    /^\s*>\s+\S/m.test(text) ||
    /^\s*(?:[-*+]|\d+\.)\s+\S/m.test(text) ||
    /\[[^\]]+\]\([^)]+\)/.test(text) ||
    /^---+\s*$/m.test(text)
  );
}

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  value,
  onChange,
  onSave,
  placeholder,
  readOnly = false,
  focusRef,
}) => {
  const resolvedPlaceholder =
    placeholder || '输入 Markdown 立即排版（如 ## 标题、- 列表、> 引用、**加粗**）... (Cmd/Ctrl + S 保存)';

  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const placeholderRef = useRef(resolvedPlaceholder);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  const initialSplitRef = useRef(splitFrontmatter(value));
  const frontmatterRef = useRef(initialSplitRef.current.frontmatter);
  const lastEmittedBodyRef = useRef(normalizeComparable(initialSplitRef.current.body));
  const isSyncingFromPropRef = useRef(false);

  const extensions = useMemo(() => {
    const pasteMarkdownExtension = Extension.create({
      name: 'pasteMarkdown',
      addProseMirrorPlugins() {
        const currentEditor = this.editor;
        return [
          new Plugin({
            key: new PluginKey('pasteMarkdown'),
            props: {
              handlePaste(_view, event) {
                if (!currentEditor.isEditable) return false;
                const html = event.clipboardData?.getData('text/html');
                const text = event.clipboardData?.getData('text/plain');
                if (!text || (html && html.trim().length > 0)) return false;
                if (!looksLikeMarkdown(text) || !currentEditor.markdown) return false;
                const parsed = currentEditor.markdown.parse(text);
                currentEditor.commands.insertContent(parsed);
                return true;
              },
            },
          }),
        ];
      },
    });

    return [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3, 4],
        },
        link: {
          openOnClick: false,
        },
      }),
      Markdown.configure({
        markedOptions: {
          gfm: true,
          breaks: true,
        },
      }),
      Placeholder.configure({
        placeholder: () => placeholderRef.current,
        showOnlyCurrent: true,
      }),
      pasteMarkdownExtension,
    ];
  }, []);

  const editor = useEditor({
    extensions,
    content: initialSplitRef.current.body,
    contentType: 'markdown',
    editable: !readOnly,
    editorProps: {
      attributes: {
        class: 'pure-md-editor',
        spellcheck: 'false',
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          onSaveRef.current();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      if (isSyncingFromPropRef.current) return;
      const rawMd = activeEditor.getMarkdown();
      const nextBody = rawMd.replace(/^\r?\n+/, '').trimEnd();
      lastEmittedBodyRef.current = normalizeComparable(nextBody);
      onChangeRef.current(joinFrontmatter(frontmatterRef.current, nextBody));
    },
  });

  useEffect(() => {
    if (!editor) return;
    const { frontmatter, body } = splitFrontmatter(value);
    frontmatterRef.current = frontmatter;
    const normalizedIncoming = normalizeComparable(body);
    if (normalizedIncoming === lastEmittedBodyRef.current) return;

    isSyncingFromPropRef.current = true;
    try {
      editor.commands.setContent(body, {
        contentType: 'markdown',
        emitUpdate: false,
      });
      lastEmittedBodyRef.current = normalizedIncoming;
    } finally {
      isSyncingFromPropRef.current = false;
    }
  }, [editor, value]);

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    placeholderRef.current = resolvedPlaceholder;
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr);
  }, [editor, resolvedPlaceholder]);

  useEffect(() => {
    if (!focusRef) return;
    focusRef.current = () => {
      editor?.commands.focus('start');
    };
    return () => {
      focusRef.current = null;
    };
  }, [editor, focusRef]);

  return (
    <div className="pure-md-editor-wrap">
      <EditorContent editor={editor} />
    </div>
  );
};
