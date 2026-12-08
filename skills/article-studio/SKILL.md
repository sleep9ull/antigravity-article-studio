---
name: article-studio
description: >-
  Obsidian-backed Markdown writing workbench for Antigravity: manage the 4-stage
  editorial workflow (01 topic -> 02 human draft -> 03 AI review/restructure/polish
  -> 04 English & derivative editions) and open the Article Studio dashboard.
---

# Article Studio

Article Studio organizes writing inside a user-selected Obsidian folder using a clean 4-stage Markdown structure per article:

```text
<obsidian-workspace>/
└── YYYY-MM-DD-<slug>/
    ├── 01-topic.md      # YAML frontmatter + topic, angle, audience, outline
    ├── 02-draft.md      # Human-written complete draft (protected)
    ├── 03-review.md     # AI editorial review & restructuring plan
    ├── 03-polished.md   # AI restructured & polished Markdown
    └── 04-*.md          # Derivative editions (e.g. 04-en.md, 04-x-thread.md)
```

Standalone root `.md` files in the workspace folder are also indexed as legacy single-file articles (`02-draft.md` slot) and can be upgraded into staged folders at any time.

## Available MCP Tools

- `open_article_studio({ article_id?, stage?, view? })`: Open the Article Studio UI (Overview or a specific article's stage in the Workbench).
- `list_articles({ stage?, query? })`: List articles with word counts, timestamps, and stage progress.
- `read_article_stage({ article_id, file })`: Read the Markdown content of a specific stage file (`01-topic.md`, `02-draft.md`, `03-review.md`, `03-polished.md`, or `04-*.md`).
- `write_article_stage({ article_id, file, content, allow_overwrite_draft? })`: Write Markdown back to a stage file. Always keep `02-draft.md` intact by default (`allow_overwrite_draft` defaults to `false`).

## Editorial Workflow Guidelines

### Stage 03: AI Review, Restructure & Polish
1. Read `01-topic.md` (intent, audience, angle) and `02-draft.md` (human draft).
2. Write structured feedback in `03-review.md`:
   - Core thesis & structure evaluation
   - Logical flow & pacing reorganization suggestions
   - Concrete section-by-section improvements & missing evidence/examples
3. Write the restructured, polished Markdown in `03-polished.md`:
   - Preserve the author's original voice, insights, and concrete examples
   - Improve structure, headings, transitions, rhythm, and clarity
   - Do not modify `02-draft.md`.

### Stage 04: Derivative Editions (e.g., English Edition `04-en.md`)
1. Read `03-polished.md` (or fall back to `02-draft.md` if `03-polished.md` is empty) and `01-topic.md` for context.
2. Produce an idiomatic, publication-ready adaptation rather than a literal word-for-word translation:
   - Adapt headings, rhythm, metaphors, and cultural references for the target audience
   - Keep Markdown formatting clean and accurate
3. Save to the requested `04-*.md` file (for example, `04-en.md`).
