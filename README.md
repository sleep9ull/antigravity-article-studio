# Article Studio

**Article Studio** is an Antigravity MCP App plugin that provides a distraction-free, Markdown-first 6-stage editorial and multi-platform publishing workbench. Out of the box, articles are saved inside the plugin's local data directory (`<PLUGIN_DATA>/articles`), and you can optionally point it to any Obsidian Vault folder (or custom local directory) in **设置**.

```text
01 选题 (01-topic.md)
   └─▶ 02 初稿 (02-draft.md, human-written, protected from overwrite)
          └─▶ 03 AI 审核稿 (03-polished-v*.md + margin annotations + branching versions)
                 └─▶ 04 定稿 (04-final.md)
                        ├─▶ 05 衍生稿 (05-en.md, 05-summary.md, 05-newsletter.md, 05-*.md)
                        └─▶ 06 平台发布 (06-x.md, 06-wechat.md, 06-xiaohongshu.md, 06-markdown.md)
```

## Features

- **Distraction-Free 40-Char Markdown Canvas**: Centered ~40 Chinese character width (`646px`), Obsidian-style inline document title at the top of the canvas, borderless auto-growing editor, hidden scrollbars, and stage controls neatly docked in the left sidebar.
- **Stage 03 Annotation & Branching Version Workbench**: Read-only preview in the center, highlight text to attach right-margin annotations, write top-right general instructions (`通用意见区`), jump directly from left-sidebar annotation items, and iterate across branching versions (`v1` -> `v2` or branch `v1` -> `v3` while tracking provenance).
- **Stage 04 Final & Stage 05 Derivatives**: Promote any Stage 03 version (or Stage 02 draft) to `04-final.md`, then generate English editions (`05-en.md`), executive summaries (`05-summary.md`), newsletters (`05-newsletter.md`), or custom `05-*.md` files (with backward compatibility for legacy `04-*.md` derivatives).
- **Stage 06 Multi-Platform Outputs**: Generate tailored drafts for **X (`06-x.md`)**, **公众号 (`06-wechat.md`)**, **小红书 (`06-xiaohongshu.md`)**, or sync clean **Markdown 直出 (`06-markdown.md`)** without YAML frontmatter in one click.
- **Editorial Overview & Obsidian Integration**: Track article counts, CJK + English word counts, reading time, 30-day output, 12-week writing heatmap, 6-stage progress dots, local Obsidian vault discovery (`obsidian.json`), and safe `.trash/` soft deletion.

## Obsidian Folder Structure

Each article lives in its own dated directory inside your chosen Obsidian folder:

```text
<obsidian-workspace>/
└── 2026-12-08-your-article-title/
    ├── 01-topic.md         # YAML frontmatter (title, status, tags, angle, audience) + outline
    ├── 02-draft.md         # Complete human draft (protected)
    ├── 03-review.md        # AI editorial feedback & restructuring notes
    ├── 03-polished.md      # Active Stage 03 AI revision (mirrored from active vN)
    ├── 03-polished-v*.md   # Branching AI revision history (v1, v2, v3...)
    ├── 03-feedback.json    # Stage 03 version lineage, margin annotations, and general notes
    ├── 04-final.md         # Canonical finalized manuscript
    ├── 05-en.md            # Derivative editions (05-*.md)
    ├── 06-x.md             # Platform output: X
    ├── 06-wechat.md        # Platform output: 公众号
    ├── 06-xiaohongshu.md   # Platform output: 小红书
    └── 06-markdown.md      # Platform output: Markdown 直出
```

Deletions move files safely into `<obsidian-workspace>/.trash/` rather than permanently deleting them.

## Installation

### One-line install

```bash
curl -fsSL https://raw.githubusercontent.com/sleep9ull/antigravity-article-studio/main/install.sh | bash
```

### Local development

```bash
git clone https://github.com/sleep9ull/antigravity-article-studio.git
cd antigravity-article-studio
npm run setup
npm run link:plugin
```

Available scripts:

- `npm run typecheck` — Typecheck server and web packages
- `npm run build` — Compile server (`dist/`) and single-file MCP App UI (`web/dist/app.html`)
- `npm test` — Run unit and MCP stdio E2E tests
- `npm run link:plugin` — Symlink the repository to `~/.gemini/config/plugins/article-studio`

## License

MIT
