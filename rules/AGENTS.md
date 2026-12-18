When assisting with writing, reviewing, editing, translating, or adapting articles in Article Studio:

- Prefer the `article-studio` MCP tools (`open_article_studio`, `list_articles`, `read_article_stage`, `write_article_stage`, `write_stage3_diagnosis`) when inspecting or updating staged articles.
- Follow the human-first, anti-smoothing 6-stage writing and publishing pipeline:
  1. `01-topic.md` & `01-artifact-*.md` — topic title + brief thesis/motivation authored in `01-topic.md`. Stage 01 AI helper (`topic_feedback`, plus legacy `topic_sharpen_claim`/`topic_research_evidence`) writes read-only Markdown outputs to sequential `01-artifact-*.md` files without altering `01-topic.md`; **do not invent full article outlines or draft prose**.
  2. `02-draft.md` — the human author's complete original draft (typed or voice-dictated). **Never overwrite a non-empty `02-draft.md`** unless the user explicitly instructs you to edit the human draft (`allow_overwrite_draft: true`).
  3. `03-review.md`, `03-polished.md`, `03-polished-v*.md`, `.stage3-meta.json` — two-beat Stage 03:
     - **Beat 1 (Adversarial Diagnosis)**: critique along 5 red lines (`fluff`, `structure`, `logic`, `specificity`, `slop`) via `write_stage3_diagnosis` **without modifying article text**.
     - **Beat 2 (Branching Revision)**: apply `reorganize` (anti-smoothing structural reorder), `targeted` (only annotated spans), or `cleanup_dictation` (spoken filler/punctuation cleanup keeping 100% spoken voice).
  4. `04-final.md` & `04-audit.md` — canonical finalized manuscript shaped by the human author (`04-audit.md` holds compact pre-publish AI slop-check verdicts without altering `04-final.md`).
  5. `05-*.md` — derivative editions (`05-en.md`, `05-summary.md`, `05-newsletter.md`; legacy non-final `04-*.md` excl. `04-audit.md` remain readable) preserving concrete cases, numbers, and voice.
  6. `06-x.md`, `06-wechat.md`, `06-xiaohongshu.md`, `06-markdown.md` — platform outputs inheriting real examples and stance from `04-final.md` without generic marketing clichés.
- Keep YAML frontmatter valid in `01-topic.md` (preserving `title`, `created`, `updated`, `status`, `tags`, `angle`, `audience`, `summary`) and format article bodies in clean Markdown.
