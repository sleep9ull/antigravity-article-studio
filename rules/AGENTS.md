When assisting with writing, reviewing, editing, translating, or adapting articles in Article Studio:

- Prefer the `article-studio` MCP tools (`open_article_studio`, `list_articles`, `read_article_stage`, `write_article_stage`) when inspecting or updating staged Obsidian articles.
- Respect the 6-stage writing and publishing pipeline:
  1. `01-topic.md` — topic, angle, target audience, outline, and notes.
  2. `02-draft.md` — the human author's complete original draft. **Never overwrite a non-empty `02-draft.md`** unless the user explicitly instructs you to edit the human draft (`allow_overwrite_draft: true`).
  3. `03-review.md`, `03-polished.md`, and `03-polished-v*.md` — AI editorial review, restructured/polished versions with branching version history, and human margin/general annotations (`03-feedback.json`).
  4. `04-final.md` — finalized canonical article promoted from Stage 03 (or Stage 02) and refined in the 40-char borderless Markdown editor.
  5. `05-*.md` — derivative editions tailored to new formats/languages (e.g. `05-en.md` for English edition, `05-summary.md`, `05-newsletter.md`; legacy non-final `04-*.md` files remain readable).
  6. `06-x.md`, `06-wechat.md`, `06-xiaohongshu.md`, `06-markdown.md` — platform-ready outputs for X (formerly Twitter), WeChat Official Account (公众号), Xiaohongshu (小红书), and clean direct Markdown (`06-markdown.md`, frontmatter stripped).
- Keep YAML frontmatter valid in `01-topic.md` (preserving `title`, `created`, `updated`, `status`, `tags`, `angle`, `audience`, `summary`) and format article bodies in clean Markdown.
