# Article Studio

**Article Studio** is an Antigravity MCP App plugin that turns a chosen Obsidian folder into a structured, Markdown-first editorial writing workbench.

It appears in Antigravity's left sidebar (Plugins area) and the side panel (`+` menu), supporting a complete 4-stage writing workflow:

```text
01 选题与大纲 (01-topic.md)
   └─▶ 02 人类完整初稿 (02-draft.md, protected from accidental AI overwrite)
          └─▶ 03 AI 审阅 / 重组 / 润色 (03-review.md + 03-polished.md + Diff)
                 └─▶ 04 多版本衍生稿 (04-en.md, 04-x-thread.md, 04-*.md)
```

## Features

- **Editorial Overview Dashboard**: Total articles, primary & all-stage word counts (CJK + English), estimated reading time, 30-day output, 12-week writing activity heatmap, stage funnel filters, and instant search/sorting.
- **Obsidian Vault Integration**: Auto-detects local Obsidian vaults (`obsidian.json`) and subfolders, supports native macOS folder selection, and opens files directly in Obsidian (`obsidian://open`).
- **Legacy Single-File Compatibility**: Existing `.md` files in your Obsidian folder are indexed immediately and can be upgraded into 4-stage article directories with one click.
- **Markdown Workbench**: Edit, Split, and Live Preview modes with formatting toolbar, `Cmd/Ctrl + S` saving, 1.5s autosave, and collapsible reference drawers.
- **AI Review, Restructure & Polish (Stage 03)**: Triggers Antigravity Agent jobs with presets (`审阅 + 重组 + 润色`, `仅深度审阅`, `轻度润色`, or custom prompt), auto-reloads results, and provides a line-by-line Diff comparison between your original draft (`02-draft.md`) and `03-polished.md`.
- **Derivative Editions (Stage 04)**: Generate English editions (`04-en.md`), X Threads (`04-x-thread.md`), newsletters, or custom `04-*.md` outputs from either `03-polished.md` or `02-draft.md`.

## Obsidian Folder Structure

Each article lives in its own dated directory inside your chosen Obsidian folder:

```text
<obsidian-workspace>/
└── 2026-12-08-your-article-title/
    ├── 01-topic.md      # YAML frontmatter (title, status, tags, angle, audience) + outline
    ├── 02-draft.md      # Complete human draft (protected)
    ├── 03-review.md     # AI editorial feedback & restructuring notes
    ├── 03-polished.md   # AI restructured & polished Markdown
    └── 04-en.md         # Derivative editions (04-*.md)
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
