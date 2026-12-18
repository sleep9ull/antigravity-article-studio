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
- `read_article_stage({ article_id, file })`: Read a stage file (`01-topic.md`, `02-draft.md`, `03-review.md`, `03-polished.md`, `03-polished-v*.md`, `04-final.md`, `04-audit.md`, `05-*.md`, `06-x.md`, `06-wechat.md`, `06-xiaohongshu.md`, `06-markdown.md`).
- `write_article_stage({ article_id, file, content, allow_overwrite_draft? })`: Write Markdown back to a stage file. Always keep `02-draft.md` intact by default (`allow_overwrite_draft` defaults to `false`).
- `write_stage3_diagnosis({ article_id, version, annotations, general_feedback?, replace_existing? })`: Attach categorized adversarial editorial diagnosis annotations (`fluff` | `structure` | `logic` | `specificity` | `slop`) to a Stage 03 version (or `0` for `02-draft.md`) while preserving human notes.

## Editorial Workflow Guidelines

### Stage 01: Claim Sharpening & Counter-Example Research (Optional)
1. Preserve the author's YAML frontmatter and original notes verbatim.
2. When asked, append either `## 论点逼问（Claim & Gap）` (a falsifiable claim + reader gap + sharp questions) or `## 反例与一手弹药` (steelman counter-argument + counter-examples) without generating outline templates.

### Stage 03: Two-Beat Adversarial Review & Branching Revisions
1. **Beat 1 (`write_stage3_diagnosis`)**: Read `01-topic.md` and the active source version (`02-draft.md` or `03-polished-v*.md`), leave article prose untouched, and post surgical margin annotations along the 5 red lines (`fluff`, `structure`, `logic`, `specificity`, `slop`).
2. **Beat 2 (`v1`, `v2`, `v3` branching)**: Respect the requested mode:
   - `reorganize` (anti-smoothing): bold structural reordering and fluff cuts while preserving the author's sharp voice, personal anecdotes, and edges.
   - `targeted`: modify only annotated passages and `通用意见`, keeping unannotated prose intact.
   - `cleanup_dictation`: remove spoken fillers and fix punctuation/paragraphs while preserving 100% of spoken syntax and voice.

### Stage 04: Final Manuscript (`04-final.md`) & Pre-Publish Audit (`04-audit.md`)
1. Promote the chosen Stage 03 version (or Stage 02 draft) into `04-final.md` for final human shaping.
2. Pre-publish slop checks write concise 4-point findings to `04-audit.md` without modifying `04-final.md`.

### Stage 05: Derivative Editions (`05-*.md`)
1. Default to `04-final.md` (falling back to `03-polished.md`, then `02-draft.md`) plus `01-topic.md` for context.
2. Produce an idiomatic, publication-ready adaptation (`05-en.md`, `05-summary.md`, `05-newsletter.md`, or custom `05-<slug>.md`).

### Stage 06: Media Platform Outputs (`06-*.md`)
1. Adapt from `04-final.md` (fallback `03-polished.md` -> `02-draft.md`) for each target channel:
   - `06-x.md`: Hook + concise English/Chinese thread or single post for X.
   - `06-wechat.md`: Structured long-form post tailored to 公众号 readers (suggested titles, lead summary, clean scannable sections).
   - `06-xiaohongshu.md`: Punchy title, emoji/list rhythm, and hashtags tailored to 小红书.
   - `06-markdown.md`: Clean direct Markdown export with YAML frontmatter stripped.
