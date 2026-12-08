When assisting with writing, reviewing, editing, or translating articles in Article Studio:

- Prefer the `article-studio` MCP tools (`open_article_studio`, `list_articles`, `read_article_stage`, `write_article_stage`) when inspecting or updating staged Obsidian articles.
- Respect the 4-stage writing pipeline:
  1. `01-topic.md` — topic, angle, target audience, outline, and notes.
  2. `02-draft.md` — the human author's complete original draft. **Never overwrite a non-empty `02-draft.md`** unless the user explicitly instructs you to edit the human draft (`allow_overwrite_draft: true`).
  3. `03-review.md` & `03-polished.md` — AI editorial review (structure, logic, clarity, gaps) and AI-restructured/polished version preserving the author's voice.
  4. `04-*.md` — derivative editions tailored to specific outputs (e.g. `04-en.md` for English edition, `04-x-thread.md`, `04-newsletter.md`).
- Keep YAML frontmatter valid in `01-topic.md` (preserving `title`, `created`, `updated`, `status`, `tags`, `angle`, `audience`, `summary`) and format article bodies in clean Markdown.
