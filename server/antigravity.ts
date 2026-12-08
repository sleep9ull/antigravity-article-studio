import { isRecord } from './storage.js';
import type { AiActionType, ArticleDetail, LsEnv, PlatformId, Stage3Annotation } from './types.js';

export interface DispatchResult {
  dispatched: boolean;
  conversationId?: string;
  runState?: string;
  summary?: string;
  prompt: string;
  fallbackReason?: string;
}

export interface PollResult {
  conversationId: string;
  runState: string;
  summary: string;
  updateTime: string;
  done: boolean;
  error?: string;
}

function getFileContent(detail: ArticleDetail, fileName: string): string {
  const found = detail.files.find((f) => f.file === fileName);
  return found?.content ?? '';
}

function getFilePath(detail: ArticleDetail, fileName: string): string {
  const found = detail.files.find((f) => f.file === fileName);
  return found?.path ?? `${detail.article.folderPath}/${fileName}`;
}

export function buildStage3Prompt(
  detail: ArticleDetail,
  action: Exclude<AiActionType, 'generate_derivative'>,
  instructions?: string,
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const draftPath = getFilePath(detail, '02-draft.md');
  const reviewPath = getFilePath(detail, '03-review.md');
  const polishedPath = getFilePath(detail, '03-polished.md');

  const extra = instructions?.trim() ? `\n### 额外要求\n${instructions.trim()}\n` : '';

  let taskInstructions = '';
  if (action === 'review_only') {
    taskInstructions = `请只执行【深度审阅与结构诊断】，将详细审阅意见写入 \`03-review.md\`，不要覆盖或生成 \`03-polished.md\`。
审阅意见应包含：
1. 核心论点与读者价值评估（是否聚焦、开篇是否抓住注意力）
2. 结构重组建议（给出更清晰的章节顺序与过渡方案）
3. 逐段诊断：冗余、跳跃、论证薄弱处与具体修改建议
4. 标题备选（3～5 个风格不同的备选标题）`;
  } else if (action === 'polish_light') {
    taskInstructions = `请执行【轻度润色】，保留原作结构与个人声音，修正语病、优化节奏与 Markdown 排版：
1. 在 \`03-review.md\` 简要列出本次修改要点与理由。
2. 将轻度润色后的完整 Markdown 写入 \`03-polished.md\`，不改变原核心论点与结构框架。`;
  } else if (action === 'custom_stage3') {
    taskInstructions = `请根据下方【额外要求】处理文章，将审阅说明写入 \`03-review.md\`，并将修改后的完整 Markdown 写入 \`03-polished.md\`。`;
  } else {
    taskInstructions = `请执行完整的【AI 审阅 + 重组 + 润色】：
1. 先输出深度审阅与结构重组方案到 \`03-review.md\`（核心论点评估、结构重组原因、关键修改清单、备选标题）。
2. 再输出重组与润色后的完整出版级 Markdown 正文到 \`03-polished.md\`：
   - 保留作者原始洞见、案例与个人表达质感，不做空洞模板化改写；
   - 优化段落顺序、小标题层级、转折衔接与节奏张力；
   - 确保 Markdown 格式干净准确。`;
  }

  return `你正在协助用户在 Article Studio 中处理文章《${article.title}》（article_id: \`${article.id}\`）。

### 文章文件位置
- 01 选题大纲：\`${topicPath}\`
- 02 人类初稿（只读，严禁修改）：\`${draftPath}\`
- 03 审阅意见（输出）：\`${reviewPath}\`
- 03 重组润色稿（输出）：\`${polishedPath}\`

### 任务要求
${taskInstructions}
${extra}
### 执行约束（务必遵守）
1. 请先使用 \`article-studio\` MCP 工具 \`read_article_stage\`（或直接读取上述路径）读取 \`01-topic.md\` 和 \`02-draft.md\`（若已有 \`03-polished.md\` 也请参考）。
2. **绝对不要修改或覆盖 \`02-draft.md\`**（人类初稿必须保持原样）。
3. 完成后请使用 \`write_article_stage\`（或直接写入上述文件）保存结果到对应的 \`03-review.md\` / \`03-polished.md\`，并在回复中简要总结修改要点。`;
}

export function buildStage3RevisionPrompt(
  detail: ArticleDetail,
  params: {
    sourceVersion: number;
    sourceFile: string;
    targetVersion: number;
    targetFile: string;
    generalFeedback: string;
    annotations: Stage3Annotation[];
  },
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const sourcePath = getFilePath(detail, params.sourceFile);
  const targetPath = `${article.folderPath}/${params.targetFile}`;
  const sourceLabel =
    params.sourceVersion === 0 ? '02 人类初稿' : `第 ${params.sourceVersion} 版 (${params.sourceFile})`;

  const feedbackBlock = params.generalFeedback.trim()
    ? `### 通用修改意见\n${params.generalFeedback.trim()}\n\n`
    : '';

  const annotationsBlock =
    params.annotations.length > 0
      ? `### 局部批注（共 ${params.annotations.length} 条）\n${params.annotations
          .map((a, idx) => {
            const ctxParts = [
              a.prefix ? `前文「…${a.prefix.slice(-24)}」` : '',
              `引用原文：「${a.quote}」`,
              a.suffix ? `后文「${a.suffix.slice(0, 24)}…」` : '',
            ]
              .filter(Boolean)
              .join(' | ');
            return `${idx + 1}. ${ctxParts}\n   - 修改批注：${a.comment}`;
          })
          .join('\n')}\n\n`
      : '';

  const fallbackTask =
    !feedbackBlock && !annotationsBlock
      ? `### 修改要求\n当前未指定额外批注，请结合 \`01-topic.md\` 对 ${sourceLabel} 做一次结构优化与文字润色，生成更加凝练流畅的新版本。\n\n`
      : '';

  return `你正在协助用户在 Article Studio 中基于 **${sourceLabel}** 修订文章《${article.title}》（article_id: \`${article.id}\`），生成 **第 ${params.targetVersion} 版**（\`${params.targetFile}\`）。

### 文件路径
- 01 选题背景：\`${topicPath}\`
- 修改基准源稿（${sourceLabel}）：\`${sourcePath}\`
- 目标新版本（输出）：\`${targetPath}\`

${feedbackBlock}${annotationsBlock}${fallbackTask}### 执行约束（务必遵守）
1. 请务必以 **\`${params.sourceFile}\`** 为直接基准进行修改（即使目录中存在其它较新的平行版本，也请严格以 ${sourceLabel} 为底稿），先通过 \`read_article_stage\` 读取 \`01-topic.md\` 和 \`${params.sourceFile}\`。
2. 逐条准确落实上述【通用修改意见】与每条【局部批注】；未被批注的段落尽量保留作者原有逻辑、案例与表达质感。
3. **严禁修改 \`02-draft.md\` 或任何已有的历史版本文件（如 \`03-polished-v*.md\`）**。
4. 完成后调用 \`write_article_stage\`（参数 \`article_id: "${article.id}"\`, \`file: "${params.targetFile}"\`）保存完整的第 ${params.targetVersion} 版 Markdown 正文。`;
}

function resolveBestSourceFile(detail: ArticleDetail, preferred?: string): string {
  if (preferred && getFileContent(detail, preferred).trim()) {
    return preferred;
  }
  if (getFileContent(detail, '04-final.md').trim()) return '04-final.md';
  if (getFileContent(detail, '03-polished.md').trim()) return '03-polished.md';
  return '02-draft.md';
}

export function buildDerivativePrompt(
  detail: ArticleDetail,
  targetFile: string,
  sourceStage?: string,
  instructions?: string,
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const resolvedSource = resolveBestSourceFile(detail, sourceStage);
  const sourcePath = getFilePath(detail, resolvedSource);
  const targetPath = getFilePath(detail, targetFile);

  let presetGuidance = '';
  if (targetFile === '05-en.md' || targetFile === '04-en.md') {
    presetGuidance = `目标格式为【地道英文完整稿 (English Edition)】：
- 不要逐字硬译，请以英文母语技术/专栏写作者的节奏与表达重写；
- 保留原文技术准确度、核心观点与案例质感；
- 适配英文读者的标题风格、段落过渡与 Markdown 排版。`;
  } else if (targetFile === '05-summary.md') {
    presetGuidance = `目标格式为【精华摘要与金句提炼】：
- 提炼核心结论、3-5 个关键要点和可引用的金句；
- 结构清晰，方便后续做导语、播客大纲或社交传播。`;
  } else if (targetFile === '05-newsletter.md' || targetFile === '04-newsletter.md') {
    presetGuidance = `目标格式为【邮件通讯 (Newsletter) 改写版】：
- 增加贴近订阅者的开场导语与个人化口吻过渡；
- 保持清晰小节与阅读节奏。`;
  } else {
    presetGuidance = `目标文件为 \`${targetFile}\`，请根据文件名及下方具体要求生成高质量第 05 阶段衍生稿。`;
  }

  const extra = instructions?.trim() ? `\n### 具体要求\n${instructions.trim()}\n` : '';

  return `你正在协助用户在 Article Studio 中为文章《${article.title}》（article_id: \`${article.id}\`）生成第 05 阶段衍生稿。

### 文章文件位置
- 01 选题背景：\`${topicPath}\`
- 参考源稿（${resolvedSource}）：\`${sourcePath}\`
- 目标衍生稿（输出）：\`${targetPath}\`

### 衍生稿要求
${presetGuidance}
${extra}
### 执行约束（务必遵守）
1. 请先使用 \`article-studio\` MCP 工具 \`read_article_stage\`（或直接读取上述路径）读取 \`01-topic.md\` 和 \`${resolvedSource}\`。
2. **严禁修改 \`02-draft.md\` 与 \`04-final.md\`**。
3. 使用 \`write_article_stage\`（\`article_id: "${article.id}"\`, \`file: "${targetFile}"\`）保存完整的 Markdown 衍生稿。`;
}

export function buildPlatformOutputPrompt(
  detail: ArticleDetail,
  platform: PlatformId,
  sourceStage?: string,
  instructions?: string,
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const resolvedSource = resolveBestSourceFile(detail, sourceStage);
  const sourcePath = getFilePath(detail, resolvedSource);

  const platformMeta: Record<PlatformId, { file: string; label: string; guide: string }> = {
    x: {
      file: '06-x.md',
      label: 'X (Twitter) 长推文串',
      guide: `- 提炼最强 Hook 作为首条推文（1/N），吸引点击展开；
- 拆分为编号清晰的 6～12 条推文（如 \`1/\`, \`2/\` ...），每条控制篇幅、信息密度高、语言犀利自然；
- 保留原文核心洞见与真实案例，结尾给出收束与互动引导；
- 使用干净的 Markdown 分隔每条推文，方便直接复制发布。`,
    },
    wechat: {
      file: '06-wechat.md',
      label: '微信公众号',
      guide: `- 适合公众号手机长文阅读体验：补充简短抓人的开篇导语，段落简短（每段 2～4 句），重点金句适度加粗；
- 优化小标题使其一眼看懂全文脉络；
- 保留作者原始思考温度与案例，结尾加入自然的读者互动问题。`,
    },
    xiaohongshu: {
      file: '06-xiaohongshu.md',
      label: '小红书图文笔记',
      guide: `- 在开头提供 3 个高点击率备选标题（控制在 20 字以内，有情绪/反差/干货感）；
- 正文采用口语化短句与清晰的条目结构，适度克制使用少量符号分隔重点；
- 控制整体篇幅适合图文卡片/小红书正文阅读，并在末尾附上 5～8 个相关 \`#标签\`。`,
    },
    markdown: {
      file: '06-markdown.md',
      label: 'Markdown 直出',
      guide: `- 输出可直接发布到独立博客、GitHub、知乎或掘金的标准 GFM Markdown 成稿；
- 不含 YAML frontmatter 与多余的编者说明，检查并规范标题层级、列表、代码块与引用格式；
- 完整保留定稿正文内容与行文节奏。`,
    },
  };

  const meta = platformMeta[platform];
  const targetPath = getFilePath(detail, meta.file);
  const extra = instructions?.trim() ? `\n### 额外要求\n${instructions.trim()}\n` : '';

  return `你正在协助用户在 Article Studio 中为文章《${article.title}》（article_id: \`${article.id}\`）生成第 06 阶段【${meta.label}】平台发布内容。

### 文章文件位置
- 01 选题背景：\`${topicPath}\`
- 参考源稿（${resolvedSource}）：\`${sourcePath}\`
- 目标输出（${meta.label}）：\`${targetPath}\`

### 平台适配规范
${meta.guide}
${extra}
### 执行约束（务必遵守）
1. 先通过 \`read_article_stage\` 读取 \`01-topic.md\` 和 \`${resolvedSource}\`。
2. **严禁修改 \`02-draft.md\` 或 \`04-final.md\`**。
3. 使用 \`write_article_stage\`（\`article_id: "${article.id}"\`, \`file: "${meta.file}"\`）保存可直接发布的最终内容。`;
}

export async function dispatchConversation(
  lsEnv: LsEnv | null,
  params: {
    title: string;
    prompt: string;
    model: string;
    tags: string[];
  },
): Promise<DispatchResult> {
  if (!lsEnv || !lsEnv.address || !lsEnv.csrfToken) {
    return {
      dispatched: false,
      prompt: params.prompt,
      fallbackReason:
        'Antigravity Language Server connection details are unavailable in this session. You can run via chat or copy the prompt.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const body: Record<string, unknown> = {
      title: params.title,
      model: params.model,
      tags: ['article-studio', ...params.tags],
      prompt: [{ text: params.prompt }],
    };
    if (lsEnv.projectId) {
      body.projectId = lsEnv.projectId;
    }

    const res = await fetch(
      `http://${lsEnv.address}/product.v1.ConversationService/CreateConversation`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': lsEnv.csrfToken,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      },
    );

    const text = await res.text();
    if (!res.ok) {
      return {
        dispatched: false,
        prompt: params.prompt,
        fallbackReason: `CreateConversation returned HTTP ${res.status}: ${text.slice(0, 200)}`,
      };
    }

    const parsed: unknown = JSON.parse(text);
    const conv =
      isRecord(parsed) && isRecord(parsed.conversation) ? parsed.conversation : null;
    const convId = conv && typeof conv.id === 'string' ? conv.id : '';
    const state = conv && isRecord(conv.state) ? conv.state : null;
    const runState = state && typeof state.runState === 'string' ? state.runState : 'RUN_STATE_RUNNING';
    const summary = state && typeof state.summary === 'string' ? state.summary : '';

    if (!convId) {
      return {
        dispatched: false,
        prompt: params.prompt,
        fallbackReason: 'CreateConversation succeeded but did not return a conversation ID.',
      };
    }

    return {
      dispatched: true,
      conversationId: convId,
      runState,
      summary,
      prompt: params.prompt,
    };
  } catch (err) {
    return {
      dispatched: false,
      prompt: params.prompt,
      fallbackReason: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pollConversation(
  lsEnv: LsEnv | null,
  conversationId: string,
): Promise<PollResult> {
  if (!lsEnv || !lsEnv.address || !lsEnv.csrfToken) {
    return {
      conversationId,
      runState: 'RUN_STATE_UNKNOWN',
      summary: '',
      updateTime: '',
      done: true,
      error: 'Antigravity Language Server connection details unavailable.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);

  try {
    const res = await fetch(
      `http://${lsEnv.address}/product.v1.ConversationService/GetConversation`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-antigravity-csrf-token': lsEnv.csrfToken,
        },
        body: JSON.stringify({ conversationId }),
        signal: controller.signal,
      },
    );

    const text = await res.text();
    if (!res.ok) {
      return {
        conversationId,
        runState: 'RUN_STATE_ERROR',
        summary: '',
        updateTime: '',
        done: true,
        error: `GetConversation HTTP ${res.status}: ${text.slice(0, 180)}`,
      };
    }

    const parsed: unknown = JSON.parse(text);
    const conv =
      isRecord(parsed) && isRecord(parsed.conversation) ? parsed.conversation : parsed;
    const state = isRecord(conv) && isRecord(conv.state) ? conv.state : null;
    const runState =
      state && typeof state.runState === 'string' ? state.runState : 'RUN_STATE_IDLE';
    const summary = state && typeof state.summary === 'string' ? state.summary : '';
    const updateTime = state && typeof state.updateTime === 'string' ? state.updateTime : '';
    const done = runState !== 'RUN_STATE_RUNNING';

    return {
      conversationId,
      runState,
      summary,
      updateTime,
      done,
    };
  } catch (err) {
    return {
      conversationId,
      runState: 'RUN_STATE_ERROR',
      summary: '',
      updateTime: '',
      done: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
