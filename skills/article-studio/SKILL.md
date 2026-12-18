---
name: article-studio
description: >-
  Obsidian-backed Markdown writing workbench for Antigravity: manage the 6-stage
  editorial & publishing workflow (01 topic -> 02 draft -> 03 AI review/versions
  -> 04 final -> 05 derivatives -> 06 platform outputs: X / WeChat / Xiaohongshu /
  Markdown direct) and open the Article Studio dashboard.
---

# Article Studio

Article Studio works out of the box using the plugin's local storage directory (`<PLUGIN_DATA>/articles`) and can optionally be pointed at any local or Obsidian Vault folder, organizing each article in a 6-stage Markdown structure:

```text
<workspace>/   # defaults to <PLUGIN_DATA>/articles, or a user-selected Obsidian folder
└── YYYY-MM-DD-<slug>/
    ├── 01-topic.md         # YAML frontmatter + topic, angle, audience, outline
    ├── 02-draft.md         # Human-written complete draft (protected)
    ├── 03-review.md        # AI editorial review & restructuring notes
    ├── 03-polished.md      # Active Stage 03 polished draft (synced from active vN)
    ├── 03-polished-v*.md   # Branching AI revision history (v1, v2, v3...)
    ├── 03-feedback.json    # Stage 03 version lineage, margin annotations, general notes
    ├── 04-final.md         # Canonical finalized manuscript
    ├── 05-*.md             # Derivative editions (05-en.md, 05-summary.md, 05-newsletter.md)
    ├── 06-x.md             # Platform output: X post / thread
    ├── 06-wechat.md        # Platform output: WeChat Official Account (公众号)
    ├── 06-xiaohongshu.md   # Platform output: Xiaohongshu (小红书)
    └── 06-markdown.md      # Platform output: Clean Markdown direct export (no frontmatter)
```

Standalone root `.md` files in the workspace folder are also indexed as legacy single-file articles (`02-draft.md` slot) and can be upgraded into staged folders at any time. Legacy non-final `04-*.md` derivatives remain readable under Stage 05.

## Available MCP Tools

- `open_article_studio({ article_id?, stage?, view? })`: Open the Article Studio UI (`stage` in `'01'..'06'`).
- `list_articles({ stage?, query? })`: List articles with word counts, timestamps, and 6-stage progress (`'01'..'06'`).
- `read_article_stage({ article_id, file })`: Read a stage file (`01-topic.md`, `02-draft.md`, `03-review.md`, `03-polished.md`, `03-polished-v*.md`, `04-final.md`, `05-*.md`, `06-x.md`, `06-wechat.md`, `06-xiaohongshu.md`, `06-markdown.md`).
- `write_article_stage({ article_id, file, content, allow_overwrite_draft? })`: Write Markdown back to a stage file. Always keep `02-draft.md` intact by default (`allow_overwrite_draft` defaults to `false`).

## Editorial Workflow Guidelines

### Stage 03: AI Review, Annotations & Branching Revisions
1. Read `01-topic.md` (intent, audience, angle) and `02-draft.md` (human draft).
2. Generate `03-polished-v1.md` (mirrored to `03-polished.md`) and `03-review.md` while preserving the author's original voice, insights, and concrete examples.
3. For annotation-driven revisions, apply the author's `通用意见` and inline passage annotations cleanly to create the next version (`v2`, `v3`, ...) with accurate parent lineage. Do not modify `02-draft.md`.

### Stage 04: Final Manuscript (`04-final.md`)
1. Promote the chosen Stage 03 version (or Stage 02 draft) into `04-final.md` as the single source of truth for downstream outputs.

### Stage 05: Derivative Editions (`05-*.md`)
1. Default to `04-final.md` (falling back to `03-polished.md`, then `02-draft.md`) plus `01-topic.md` for context.
2. Produce an idiomatic, publication-ready adaptation (`05-en.md`, `05-summary.md`, `05-newsletter.md`, or custom `05-<slug>.md`).

### Stage 06: Media Platform Outputs (`06-*.md`)
1. Adapt from `04-final.md` (fallback `03-polished.md` -> `02-draft.md`) for each target channel:
   - `06-x.md`: Hook + concise English/Chinese thread or single post for X.
   - `06-wechat.md`: Structured long-form post tailored to 公众号 readers (suggested titles, lead summary, clean scannable sections).
   - `06-xiaohongshu.md`: Punchy title, emoji/list rhythm, and hashtags tailored to 小红书.
   - `06-markdown.md`: Clean direct Markdown export with YAML frontmatter stripped.
