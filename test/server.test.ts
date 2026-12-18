import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  countWords,
  parseFrontmatter,
  serializeFrontmatter,
  slugifyTitle,
} from '../server/markdown.js';
import {
  assertInsideWorkspace,
  buildOverviewStats,
  createArticle,
  createDerivativeFile,
  deleteArticle,
  deleteDerivativeFile,
  deleteStage1Artifact,
  getArticleDetail,
  prepareStage1Artifact,
  prepareStage3Revision,
  promoteStage3ToFinal,
  readStageFile,
  saveStage3Feedback,
  saveStageFile,
  scanWorkspace,
  syncMarkdownOutputDirect,
  upgradeLegacyArticle,
} from '../server/obsidian.js';

const tempRoots: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempRoots) {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('markdown frontmatter parse/serialize preserves unknown keys and counts CJK + English words', () => {
  const raw = `---
title: "Test: 写作测试"
status: draft
tags: [AI, Obsidian]
custom_obsidian_prop: keep-me
---

# 标题不算符号

你好世界 hello world!
这里有一段 [链接文本](https://example.com/very/long/url/should/not/count) 和 \`code\`。
`;

  const parsed = parseFrontmatter(raw);
  assert.equal(parsed.hasFrontmatter, true);
  assert.equal(parsed.data.title, 'Test: 写作测试');
  assert.deepEqual(parsed.data.tags, ['AI', 'Obsidian']);
  assert.equal(parsed.data.custom_obsidian_prop, 'keep-me');

  const roundTripped = serializeFrontmatter(parsed.data, parsed.body);
  const reparsed = parseFrontmatter(roundTripped);
  assert.equal(reparsed.data.custom_obsidian_prop, 'keep-me');
  assert.equal(reparsed.data.status, 'draft');

  const wc = countWords(raw);
  // CJK: 标题不算符号(6) + 你好世界(4) + 这里有一段(5) + 链接文本(4) + 和(1) = 20
  // Latin: hello(1) + world(1) + code(1) = 3
  assert.equal(wc.cjkChars, 20);
  assert.equal(wc.latinWords, 3);
  assert.equal(wc.total, 23);
  assert.equal(wc.readingMinutes, 1);

  assert.equal(slugifyTitle('为什么需要 Article Studio？'), '为什么需要-article-studio');
});

test('obsidian workspace CRUD, legacy upgrade, trash delete, and path traversal safety', () => {
  const workspace = makeTempDir('as-ws-');

  // Create article
  const created = createArticle(workspace, {
    title: '第一篇文章',
    tags: ['写作', 'AI'],
    angle: '结构优先于辞藻',
    audience: '技术创作者',
    topicNotes: '1. 背景\n2. 方法论',
  });
  assert.ok(created.article.id.endsWith('-第一篇文章'));
  assert.equal(created.article.stages.topic, true);
  assert.equal(created.article.stages.draft, false);

  // Save draft, review, polished
  saveStageFile(workspace, created.article.id, '02-draft.md', '这是人类写的完整初稿内容，包含核心思考。');
  saveStageFile(workspace, created.article.id, '03-review.md', '## 审阅建议\n建议加强开头对比。');
  const polishedDetail = saveStageFile(
    workspace,
    created.article.id,
    '03-polished.md',
    '## 重组后的开篇\n\n这是 AI 润色重组后的完整正文版本，保留了人类初稿的核心表达。',
  );
  assert.equal(polishedDetail.article.status, 'polished');
  assert.equal(polishedDetail.article.stages.draft, true);
  assert.equal(polishedDetail.article.stages.polished, true);

  // Create and delete derivative
  const { file: derivFile } = createDerivativeFile(
    workspace,
    created.article.id,
    'en',
    '# English Edition\n\nThis is the English adaptation.',
  );
  assert.equal(derivFile, '05-en.md');

  let refreshed = getArticleDetail(workspace, created.article.id);
  assert.deepEqual(refreshed.article.derivativeFiles, ['05-en.md']);

  deleteDerivativeFile(workspace, created.article.id, '05-en.md');
  refreshed = getArticleDetail(workspace, created.article.id);
  assert.deepEqual(refreshed.article.derivativeFiles, []);

  // Legacy single .md file detection & upgrade
  const legacyPath = join(workspace, 'legacy-note.md');
  writeFileSync(
    legacyPath,
    '---\ntitle: 旧版随笔\ntags: [随笔]\n---\n\n这是以前直接放在根目录的 Markdown 文章。',
    'utf8',
  );
  const scan1 = scanWorkspace(workspace);
  assert.equal(scan1.articles.length, 2);
  const legacyItem = scan1.articles.find((a) => a.isLegacySingleFile);
  assert.ok(legacyItem);
  assert.equal(legacyItem.title, '旧版随笔');

  const upgraded = upgradeLegacyArticle(workspace, legacyItem.id);
  assert.equal(upgraded.article.isLegacySingleFile, false);
  assert.equal(existsSync(legacyPath), false);
  const draftRead = readStageFile(workspace, upgraded.article.id, '02-draft.md');
  assert.ok(draftRead.content.includes('以前直接放在根目录'));

  // Overview stats
  const scan2 = scanWorkspace(workspace);
  const stats = buildOverviewStats(scan2.articles, scan2.activityMap);
  assert.equal(stats.totalArticles, 2);
  assert.ok(stats.totalWords > 20);
  assert.equal(stats.activityByDate.length, 252);

  // Delete article moves to .trash
  deleteArticle(workspace, upgraded.article.id);
  const scan3 = scanWorkspace(workspace);
  assert.equal(scan3.articles.length, 1);
  assert.equal(existsSync(join(workspace, '.trash')), true);

  // Path traversal guard
  assert.throws(() => assertInsideWorkspace(workspace, resolve(workspace, '..', 'etc', 'passwd')));
  assert.throws(() => readStageFile(workspace, '../escape', '02-draft.md'));
  assert.throws(() => readStageFile(workspace, created.article.id, '../secret.md'));
});

test('MCP stdio E2E: resource, entrypoints, tool calls, and 02-draft protection', async () => {
  const dataDir = makeTempDir('as-data-');
  const workspace = makeTempDir('as-mcp-ws-');
  mkdirSync(workspace, { recursive: true });

  const repoRoot = resolve(import.meta.dirname, '..', '..');
  const serverEntry = join(repoRoot, 'dist', 'server', 'index.js');
  const htmlEntry = join(repoRoot, 'web', 'dist', 'app.html');
  assert.equal(existsSync(serverEntry), true, 'dist/server/index.js must be built');
  assert.equal(existsSync(htmlEntry), true, 'web/dist/app.html must be built');

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry, `--data-dir=${dataDir}`, `--html=${htmlEntry}`],
  });

  const client = new Client({ name: 'article-studio-test', version: '0.1.0' });
  await client.connect(transport);

  try {
    // 1. Check UI resource
    const resourcesRes = await client.listResources();
    const uiRes = resourcesRes.resources.find((r) => r.uri === 'ui://article-studio/app.html');
    assert.ok(uiRes, 'UI resource ui://article-studio/app.html should be registered');
    assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

    const readRes = await client.readResource({ uri: 'ui://article-studio/app.html' });
    const htmlContent = readRes.contents[0];
    assert.ok('text' in htmlContent && htmlContent.text.includes('Article Studio'));

    // 2. Check open_article_studio tool metadata and empty-arg launch
    const toolsRes = await client.listTools();
    const openTool = toolsRes.tools.find((t) => t.name === 'open_article_studio');
    assert.ok(openTool, 'open_article_studio tool should exist');
    const agUi = (openTool._meta as Record<string, unknown> | undefined)?.[
      'com.google.antigravity/ui'
    ] as { entrypoints?: Array<{ type: string; title: string }> } | undefined;
    assert.ok(agUi?.entrypoints?.some((e) => e.type === 'global' && e.title === 'Article Studio'));
    assert.ok(agUi?.entrypoints?.some((e) => e.type === 'aux_pane' && e.title === 'Article Studio'));

    const emptyOpen = await client.callTool({ name: 'open_article_studio', arguments: {} });
    assert.notEqual(emptyOpen.isError, true);
    const defaultOverviewSc = emptyOpen.structuredContent as {
      workspaceDir: string;
      defaultWorkspaceDir: string;
      workspaceExists: boolean;
      isDefaultWorkspace: boolean;
    };
    const expectedDefaultWs = join(dataDir, 'articles');
    assert.equal(defaultOverviewSc.workspaceExists, true);
    assert.equal(defaultOverviewSc.isDefaultWorkspace, true);
    assert.equal(defaultOverviewSc.workspaceDir, expectedDefaultWs);
    assert.equal(defaultOverviewSc.defaultWorkspaceDir, expectedDefaultWs);
    assert.equal(existsSync(expectedDefaultWs), true);

    // 3. Configure custom workspace & create article
    const setWsRes = await client.callTool({
      name: 'app_set_workspace',
      arguments: { workspace_dir: workspace },
    });
    assert.notEqual(setWsRes.isError, true);
    const customWsSc = setWsRes.structuredContent as {
      workspaceDir: string;
      isDefaultWorkspace: boolean;
    };
    assert.equal(customWsSc.workspaceDir, workspace);
    assert.equal(customWsSc.isDefaultWorkspace, false);

    const createRes = await client.callTool({
      name: 'app_create_article',
      arguments: { title: 'MCP E2E Article', tags: ['test'] },
    });
    assert.notEqual(createRes.isError, true);
    const createdDetail = (createRes.structuredContent as { detail: { article: { id: string } } })
      .detail;
    const articleId = createdDetail.article.id;

    // 4. Write 02-draft.md when empty -> succeeds; overwrite without flag -> fails
    const writeDraft1 = await client.callTool({
      name: 'write_article_stage',
      arguments: {
        article_id: articleId,
        file: '02-draft.md',
        content: 'Human written draft words.',
      },
    });
    assert.notEqual(writeDraft1.isError, true);

    const overwriteBlocked = await client.callTool({
      name: 'write_article_stage',
      arguments: {
        article_id: articleId,
        file: '02-draft.md',
        content: 'Attempted AI overwrite',
      },
    });
    assert.equal(overwriteBlocked.isError, true);

    // 5. Write 03-polished.md and 05-en.md, verify overview
    const writePolished = await client.callTool({
      name: 'write_article_stage',
      arguments: {
        article_id: articleId,
        file: '03-polished.md',
        content: 'Polished version with richer structure and clarity.',
      },
    });
    assert.notEqual(writePolished.isError, true);

    const writeDeriv = await client.callTool({
      name: 'write_article_stage',
      arguments: {
        article_id: articleId,
        file: '05-en.md',
        content: 'English derivative edition.',
      },
    });
    assert.notEqual(writeDeriv.isError, true);

    const finalOverview = await client.callTool({ name: 'open_article_studio', arguments: {} });
    const sc = finalOverview.structuredContent as {
      stats: { totalArticles: number; totalDerivatives: number; totalWords: number };
    };
    assert.equal(sc.stats.totalArticles, 1);
    assert.equal(sc.stats.totalDerivatives, 1);
    assert.equal(sc.stats.totalWords, 7);

    // 6. Stage 03 feedback + branching revision via MCP tools
    const saveFbRes = await client.callTool({
      name: 'app_save_stage3_state',
      arguments: {
        article_id: articleId,
        active_version: 1,
        version: 1,
        general_feedback: 'Tighten the intro.',
        annotations: [
          {
            id: 'a1',
            version: 1,
            quote: 'richer structure',
            prefix: 'with ',
            suffix: ' and clarity.',
            blockIndex: 0,
            comment: 'Use a sharper phrase here.',
            createdAt: '2026-12-08T00:00:00.000Z',
            updatedAt: '2026-12-08T00:00:00.000Z',
          },
        ],
      },
    });
    assert.notEqual(saveFbRes.isError, true);

    const revRes = await client.callTool({
      name: 'app_run_stage3_revision',
      arguments: {
        article_id: articleId,
        source_version: 1,
        general_feedback: 'Tighten the intro.',
        annotations: [
          {
            id: 'a1',
            version: 1,
            quote: 'richer structure',
            prefix: 'with ',
            suffix: ' and clarity.',
            blockIndex: 0,
            comment: 'Use a sharper phrase here.',
            createdAt: '2026-12-08T00:00:00.000Z',
            updatedAt: '2026-12-08T00:00:00.000Z',
          },
        ],
      },
    });
    assert.notEqual(revRes.isError, true);
    const revSc = revRes.structuredContent as {
      targetVersion: number;
      targetFile: string;
      prompt: string;
    };
    assert.equal(revSc.targetVersion, 2);
    assert.equal(revSc.targetFile, '03-polished-v2.md');
    assert.ok(revSc.prompt.includes('Tighten the intro.'));
    assert.ok(revSc.prompt.includes('Use a sharper phrase here.'));

    const writeV2Res = await client.callTool({
      name: 'write_article_stage',
      arguments: {
        article_id: articleId,
        file: '03-polished-v2.md',
        content: 'Polished v2 with sharper framing and clarity.',
      },
    });
    assert.notEqual(writeV2Res.isError, true);

    const getRes = await client.callTool({
      name: 'app_get_article',
      arguments: { article_id: articleId },
    });
    const detailSc = (
      getRes.structuredContent as {
        detail: {
          stage3?: {
            activeVersion: number;
            versions: Array<{ version: number; parentVersion: number | null }>;
          };
        };
      }
    ).detail;
    assert.equal(detailSc.stage3?.activeVersion, 2);
    assert.equal(detailSc.stage3?.versions.length, 2);
    assert.equal(detailSc.stage3?.versions[1].parentVersion, 1);

    // 7. Stage 04 promote -> 04-final.md, Stage 06 Markdown direct sync & platform output prompts
    const promoteRes = await client.callTool({
      name: 'app_promote_to_final',
      arguments: { article_id: articleId, source_version: 2 },
    });
    assert.notEqual(promoteRes.isError, true);
    const promoteDetail = (
      promoteRes.structuredContent as {
        detail: {
          article: { stages: { final: boolean } };
          files: Array<{ file: string; content: string }>;
        };
      }
    ).detail;
    assert.equal(promoteDetail.article.stages.final, true);
    assert.ok(
      promoteDetail.files
        .find((f) => f.file === '04-final.md')
        ?.content.includes('Polished v2'),
    );

    const syncMdRes = await client.callTool({
      name: 'app_sync_markdown_output',
      arguments: { article_id: articleId, source_file: '04-final.md' },
    });
    assert.notEqual(syncMdRes.isError, true);
    const syncDetail = (
      syncMdRes.structuredContent as {
        detail: {
          article: { stages: { outputsCount: number }; platformFiles: string[] };
          files: Array<{ file: string; content: string }>;
        };
      }
    ).detail;
    assert.equal(syncDetail.article.stages.outputsCount, 1);
    assert.ok(syncDetail.article.platformFiles.includes('06-markdown.md'));
    const mdOut = syncDetail.files.find((f) => f.file === '06-markdown.md')?.content ?? '';
    assert.ok(mdOut.includes('Polished v2'));
    assert.ok(!mdOut.startsWith('---'));

    const platformChecks: Array<[string, string]> = [
      ['x', '06-x.md'],
      ['wechat', '06-wechat.md'],
      ['xiaohongshu', '06-xiaohongshu.md'],
      ['markdown', '06-markdown.md'],
    ];
    for (const [platform, expectedFile] of platformChecks) {
      const outRes = await client.callTool({
        name: 'app_run_ai_action',
        arguments: {
          article_id: articleId,
          action: 'generate_platform_output',
          platform,
          source_file: '04-final.md',
        },
      });
      assert.notEqual(outRes.isError, true);
      const outSc = outRes.structuredContent as { prompt?: string };
      assert.ok(outSc.prompt?.includes(expectedFile));
      assert.ok(outSc.prompt?.includes('04-final.md'));
    }

    // 7b. Adversarial Stage 03 diagnosis, multi-mode revisions, Stage 01 helpers, and 04-audit.md isolation
    const saveHumanV2 = await client.callTool({
      name: 'app_save_stage3_state',
      arguments: {
        article_id: articleId,
        active_version: 2,
        version: 2,
        annotations: [
          {
            id: 'h_v2_1',
            version: 2,
            quote: 'Polished v2',
            prefix: '',
            suffix: ' with sharper',
            blockIndex: 0,
            comment: 'Keep my opening hook.',
            author: 'human',
            createdAt: '2026-12-18T00:00:00.000Z',
            updatedAt: '2026-12-18T00:00:00.000Z',
          },
        ],
      },
    });
    assert.notEqual(saveHumanV2.isError, true);

    const diagWriteRes = await client.callTool({
      name: 'write_stage3_diagnosis',
      arguments: {
        article_id: articleId,
        version: 2,
        general_feedback: 'Cut abstract filler in paragraph 2.',
        annotations: [
          {
            quote: 'sharper framing',
            comment: 'Replace abstract phrasing with concrete benchmark metric.',
            category: 'specificity',
          },
        ],
      },
    });
    assert.notEqual(diagWriteRes.isError, true);
    const diagSc = diagWriteRes.structuredContent as {
      addedCount: number;
      detail: {
        stage3?: {
          annotationsByVersion: Record<
            string,
            Array<{
              quote: string;
              prefix: string;
              suffix: string;
              author?: string;
              category?: string;
            }>
          >;
          generalFeedbackByVersion: Record<string, string>;
        };
      };
    };
    assert.equal(diagSc.addedCount, 1);
    const v2Annos = diagSc.detail.stage3?.annotationsByVersion['2'] ?? [];
    assert.equal(v2Annos.length, 2);
    assert.equal(v2Annos[0].author, 'human');
    assert.equal(v2Annos[1].author, 'ai');
    assert.equal(v2Annos[1].category, 'specificity');
    assert.equal(v2Annos[1].prefix, 'Polished v2 with ');
    assert.equal(v2Annos[1].suffix, ' and clarity.');
    assert.equal(
      diagSc.detail.stage3?.generalFeedbackByVersion['2'],
      'Cut abstract filler in paragraph 2.',
    );

    const diagDispatchRes = await client.callTool({
      name: 'app_run_stage3_diagnosis',
      arguments: { article_id: articleId, source_version: 2 },
    });
    assert.notEqual(diagDispatchRes.isError, true);
    const diagDispatchSc = diagDispatchRes.structuredContent as {
      prompt?: string;
      sourceFile?: string;
    };
    assert.equal(diagDispatchSc.sourceFile, '03-polished-v2.md');
    assert.ok(diagDispatchSc.prompt?.includes('write_stage3_diagnosis'));
    assert.ok(diagDispatchSc.prompt?.includes('fluff'));

    const modeChecks: Array<[string, string]> = [
      ['reorganize', '严格禁止 AI 平滑'],
      ['targeted', '仅按批注精修'],
      ['cleanup_dictation', '清理语音口述稿'],
    ];
    for (const [mode, marker] of modeChecks) {
      const mRes = await client.callTool({
        name: 'app_run_stage3_revision',
        arguments: { article_id: articleId, source_version: 2, mode },
      });
      assert.notEqual(mRes.isError, true);
      const mSc = mRes.structuredContent as { prompt?: string };
      assert.ok(mSc.prompt?.includes(marker));
    }

    const helperActions = [
      ['topic_sharpen_claim', '论点逼问'],
      ['topic_research_evidence', '反例与一手弹药'],
      ['final_slop_check', '04-audit.md'],
    ] as const;
    for (const [action, expectedMarker] of helperActions) {
      const hRes = await client.callTool({
        name: 'app_run_ai_action',
        arguments: { article_id: articleId, action },
      });
      assert.notEqual(hRes.isError, true);
      const hSc = hRes.structuredContent as { prompt?: string };
      assert.ok(hSc.prompt?.includes(expectedMarker));
    }

    const writeAuditRes = await client.callTool({
      name: 'write_article_stage',
      arguments: {
        article_id: articleId,
        file: '04-audit.md',
        content: '1. 开篇直接切入冲突。\n2. 建议第 2 段补充具体数据。',
      },
    });
    assert.notEqual(writeAuditRes.isError, true);
    const auditDetail = (
      writeAuditRes.structuredContent as {
        detail: { article: { derivativeFiles: string[] } };
      }
    ).detail;
    assert.ok(!auditDetail.article.derivativeFiles.includes('04-audit.md'));

    // 8. Reset workspace back to built-in plugin default directory
    const resetWsRes = await client.callTool({
      name: 'app_set_workspace',
      arguments: { workspace_dir: '' },
    });
    assert.notEqual(resetWsRes.isError, true);
    const resetWsSc = resetWsRes.structuredContent as {
      workspaceDir: string;
      workspaceExists: boolean;
      isDefaultWorkspace: boolean;
    };
    assert.equal(resetWsSc.workspaceExists, true);
    assert.equal(resetWsSc.isDefaultWorkspace, true);
    assert.equal(resetWsSc.workspaceDir, expectedDefaultWs);
  } finally {
    await client.close();
  }
});

test('Stage 03 versioning: v1 bootstrap, annotations persistence, and branching v2/v3 from v1', () => {
  const workspace = makeTempDir('as-stage3-');
  const created = createArticle(workspace, { title: '版本分支测试' });
  const id = created.article.id;

  saveStageFile(workspace, id, '02-draft.md', '这是原始人类初稿。');
  const v1Text = '# 第一版\n\n第一段内容比较冗长，第二段需要保留。';
  const afterV1 = saveStageFile(workspace, id, '03-polished.md', v1Text);

  assert.equal(afterV1.stage3?.activeVersion, 1);
  assert.equal(afterV1.stage3?.versions.length, 1);
  assert.equal(afterV1.stage3?.versions[0].parentVersion, null);
  assert.equal(afterV1.stage3?.versions[0].file, '03-polished.md');

  const anno1 = {
    id: 'anno-1',
    version: 1,
    quote: '第一段内容比较冗长',
    prefix: '',
    suffix: '，第二段需要保留。',
    blockIndex: 1,
    comment: '这里精简成一句话。',
    createdAt: '2026-12-08T10:00:00.000Z',
    updatedAt: '2026-12-08T10:00:00.000Z',
  };

  const withFb = saveStage3Feedback(workspace, id, {
    activeVersion: 1,
    version: 1,
    annotations: [anno1],
    generalFeedback: '整体语气再克制一些',
  });
  assert.equal(withFb.stage3?.annotationsByVersion['1']?.length, 1);
  assert.equal(withFb.stage3?.generalFeedbackByVersion['1'], '整体语气再克制一些');

  // Generate v2 from v1
  const prepV2 = prepareStage3Revision(workspace, id, {
    sourceVersion: 1,
    generalFeedback: '整体语气再克制一些',
    annotations: [anno1],
  });
  assert.equal(prepV2.sourceFile, '03-polished-v1.md');
  assert.equal(prepV2.targetVersion, 2);
  assert.equal(prepV2.targetFile, '03-polished-v2.md');
  assert.equal(readStageFile(workspace, id, '03-polished-v1.md').content, v1Text);

  const afterV2 = saveStageFile(
    workspace,
    id,
    '03-polished-v2.md',
    '# 第二版\n\n精简后的一句话，第二段保留。',
  );
  assert.equal(afterV2.stage3?.activeVersion, 2);
  assert.equal(afterV2.stage3?.versions.length, 2);
  assert.equal(afterV2.stage3?.versions[1].parentVersion, 1);
  // 03-polished.md mirrors latest revision
  assert.ok(readStageFile(workspace, id, '03-polished.md').content.includes('# 第二版'));

  // Branch v3 from v1 again (not from v2)
  const prepV3 = prepareStage3Revision(workspace, id, {
    sourceVersion: 1,
    generalFeedback: '保留原结构，仅改标题和结尾',
    annotations: [anno1],
  });
  assert.equal(prepV3.sourceFile, '03-polished-v1.md');
  assert.equal(prepV3.targetVersion, 3);
  assert.equal(prepV3.targetFile, '03-polished-v3.md');

  const afterV3 = saveStageFile(
    workspace,
    id,
    '03-polished-v3.md',
    '# 第三版（源自第一版）\n\n第一段内容保留，优化结尾。',
  );
  assert.equal(afterV3.stage3?.activeVersion, 3);
  assert.equal(afterV3.stage3?.versions.length, 3);
  assert.deepEqual(
    afterV3.stage3?.versions.map((v) => ({
      version: v.version,
      parentVersion: v.parentVersion,
    })),
    [
      { version: 1, parentVersion: null },
      { version: 2, parentVersion: 1 },
      { version: 3, parentVersion: 1 },
    ],
  );
  // v1 annotations and v2 file remain completely intact
  assert.equal(afterV3.stage3?.annotationsByVersion['1']?.length, 1);
  assert.ok(readStageFile(workspace, id, '03-polished-v2.md').content.includes('# 第二版'));
});

test('Stage 04-06: promoteStage3ToFinal, legacy 04-* vs 05-* derivatives, and syncMarkdownOutputDirect', () => {
  const workspace = makeTempDir('as-stage456-');
  const created = createArticle(workspace, { title: '六阶段工作流测试' });
  const id = created.article.id;

  saveStageFile(workspace, id, '02-draft.md', '初稿内容。');
  saveStageFile(workspace, id, '03-polished.md', '# 第一版\n\n第一版正文。');
  prepareStage3Revision(workspace, id, {
    sourceVersion: 1,
    generalFeedback: '精简开篇',
    annotations: [],
  });
  saveStageFile(workspace, id, '03-polished-v2.md', '# 第二版定稿候选\n\n第二版正文更聚焦。');

  const promoted = promoteStage3ToFinal(workspace, id, 2);
  assert.equal(promoted.article.stages.final, true);
  assert.equal(promoted.article.status, 'final');
  assert.ok(readStageFile(workspace, id, '04-final.md').content.includes('第二版正文更聚焦'));

  // Legacy 04-custom.md and new 05-summary.md both count as Stage 05 derivatives; 04-final.md does not
  saveStageFile(workspace, id, '04-custom.md', '# 历史兼容衍生稿\n\n旧命名目录文件。');
  const { file: sumFile } = createDerivativeFile(workspace, id, 'summary', '# 核心摘要\n\n新命名衍生稿。');
  assert.equal(sumFile, '05-summary.md');

  const refreshed = getArticleDetail(workspace, id);
  assert.equal(refreshed.article.stages.derivativesCount, 2);
  assert.ok(refreshed.article.derivativeFiles.includes('04-custom.md'));
  assert.ok(refreshed.article.derivativeFiles.includes('05-summary.md'));
  assert.ok(!refreshed.article.derivativeFiles.includes('04-final.md'));

  // Direct sync from 04-final.md (even if frontmatter is present in source) -> clean 06-markdown.md
  saveStageFile(
    workspace,
    id,
    '04-final.md',
    '---\ntitle: 测试头\n---\n\n# 最终定稿\n\n发布级纯正文。',
  );
  const synced = syncMarkdownOutputDirect(workspace, id, '04-final.md');
  assert.equal(synced.article.stages.outputsCount, 1);
  assert.deepEqual(synced.article.platformFiles, ['06-markdown.md']);

  const mdContent = readStageFile(workspace, id, '06-markdown.md').content;
  assert.equal(mdContent.trim(), '# 最终定稿\n\n发布级纯正文。');
  assert.ok(!mdContent.startsWith('---'));

  const scan = scanWorkspace(workspace);
  const stats = buildOverviewStats(scan.articles, scan.activityMap);
  assert.equal(stats.stageCounts.final, 1);
  assert.equal(stats.stageCounts.derivatives, 1);
  assert.equal(stats.stageCounts.outputs, 1);
  assert.equal(stats.totalDerivatives, 2);
  assert.equal(stats.totalOutputs, 1);
});

test('Stage 01 artifacts: multiple runs preserve history, snapshots, and clean word counts', () => {
  const workspace = makeTempDir('as-stage1-artifacts-');
  const created = createArticle(workspace, {
    title: 'Logic Is All You Need',
    topicNotes: '初版核心观点：AI 时代基本逻辑判断能力越来越重要。',
  });
  const id = created.article.id;
  const originalTopicWords = getArticleDetail(workspace, id).article.wordCounts.topic;
  assert.ok(originalTopicWords > 0);

  // Run 1: sharpen claim based on v1 topic notes
  const prep1 = prepareStage1Artifact(workspace, id, {
    kind: 'claim',
    model: 'pro',
  });
  assert.equal(prep1.file, '01-artifact-01-claim.md');
  assert.equal(prep1.seq, 1);
  // Generating an empty placeholder must not show empty ghost artifact yet
  assert.equal(prep1.detail.stage1Artifacts?.length, 0);

  saveStageFile(
    workspace,
    id,
    prep1.file,
    '## 论点逼问（Claim & Gap）\n\n### 核心主张\n- 第一轮提炼出的可反驳命题。\n',
  );

  // User tweets/tweaks 01-topic.md and runs Run 2 (evidence) + Run 3 (claim)
  saveStageFile(
    workspace,
    id,
    '01-topic.md',
    readStageFile(workspace, id, '01-topic.md')
      .content.replace('初版核心观点：AI 时代基本逻辑判断能力越来越重要。', '微调后观点：推理模型越强，人类对隐含前提与边界条件的判断力反而越稀缺。'),
  );
  const tweakedTopicWords = getArticleDetail(workspace, id).article.wordCounts.topic;

  const prep2 = prepareStage1Artifact(workspace, id, {
    kind: 'evidence',
    model: 'flash',
  });
  assert.equal(prep2.file, '01-artifact-02-evidence.md');
  assert.equal(prep2.seq, 2);

  saveStageFile(
    workspace,
    id,
    prep2.file,
    '## 反例与一手弹药\n\n- 最强反方：模型自检难道不够吗？\n',
  );

  const detail = getArticleDetail(workspace, id);
  // Sorted newest first: #2 then #1
  assert.equal(detail.stage1Artifacts?.length, 2);
  assert.equal(detail.stage1Artifacts?.[0].seq, 2);
  assert.equal(detail.stage1Artifacts?.[0].kind, 'evidence');
  assert.equal(detail.stage1Artifacts?.[0].model, 'flash');
  assert.ok(detail.stage1Artifacts?.[0].sourceTopicSnapshot.includes('微调后观点'));

  assert.equal(detail.stage1Artifacts?.[1].seq, 1);
  assert.equal(detail.stage1Artifacts?.[1].kind, 'claim');
  assert.equal(detail.stage1Artifacts?.[1].model, 'pro');
  assert.ok(detail.stage1Artifacts?.[1].sourceTopicSnapshot.includes('初版核心观点'));

  // 01-topic.md and wordCounts.topic stay untouched and do not include artifacts or Stage 05 files
  assert.equal(detail.article.wordCounts.topic, tweakedTopicWords);
  assert.equal(detail.article.derivativeFiles.length, 0);

  // Delete #1 moves it to .trash and leaves #2 intact
  const afterDelete = deleteStage1Artifact(workspace, id, '01-artifact-01-claim.md');
  assert.equal(afterDelete.stage1Artifacts?.length, 1);
  assert.equal(afterDelete.stage1Artifacts?.[0].file, '01-artifact-02-evidence.md');

  // Run 3: unified feedback artifact
  const prep3 = prepareStage1Artifact(workspace, id, {
    kind: 'feedback',
    model: 'pro',
  });
  assert.equal(prep3.file, '01-artifact-03-feedback.md');
  assert.equal(prep3.seq, 3);
  assert.equal(prep3.title, '选题反馈');
  saveStageFile(
    workspace,
    id,
    prep3.file,
    '## 选题反馈\n\n### 1. 核心主张（Claim）\n- 人类逻辑判断是 AI 时代的前置门槛。\n',
  );
  const afterFeedback = getArticleDetail(workspace, id);
  assert.equal(afterFeedback.stage1Artifacts?.length, 2);
  assert.equal(afterFeedback.stage1Artifacts?.[0].kind, 'feedback');
  assert.equal(afterFeedback.stage1Artifacts?.[0].title, '选题反馈');
});
