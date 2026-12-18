import { isRecord } from './storage.js';
import type {
  AiActionType,
  ArticleDetail,
  LsEnv,
  PlatformId,
  Stage3Annotation,
  Stage3RevisionMode,
} from './types.js';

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

export function buildTopicHelperPrompt(
  detail: ArticleDetail,
  mode: 'topic_feedback' | 'topic_sharpen_claim' | 'topic_research_evidence',
  targetFile: string,
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const targetPath = getFilePath(detail, targetFile);

  let roleTask = '';
  if (mode === 'topic_feedback') {
    roleTask = `请扮演资深深度内容主编与严格调研搭档，围绕作者当前在 \`01-topic.md\` 中的核心观点与写作动机，输出一份完整、锐利、可执行的**选题反馈（\`## 选题反馈\`）**，包含以下 4 个部分：
1. \`### 1. 核心主张（Claim）\`：提炼 **1～2 句可被反驳的单一核心命题**（禁止写成四平八稳、谁都不得罪的“探讨 XXX 的重要性”）。
2. \`### 2. 读者认知缺口（The Gap）\`：对比「读者此刻的默认认知」与「读完本文后真正需要被扭转的认知」。
3. \`### 3. 最强反方立场与边界反例\`：构造聪明反对者最有力的质疑（Steelman Counter-Argument），并给出 **2～3 个具体反例或容易忽略的边界条件**，防止单向说教。
4. \`### 4. 逼出真实细节的追问 & 一手查证线索\`：提出 **2～3 个逼作者调动真实踩坑经历、具体数字或代价的犀利追问**，并列出 **3 条值得查证的一手资料方向**（严禁凭空编造虚假统计数字或不存在的链接）。
使用清晰、层级分明的 Markdown（\`##\` / \`###\` 标题、要点列表、加粗高亮、引用块等，**不要包含 YAML frontmatter**），将其完整写入 \`${targetFile}\`。`;
  } else if (mode === 'topic_sharpen_claim') {
    roleTask = `请扮演犀利的选题编辑，帮作者把宽泛想法收窄为**可被反驳的单一命题（Claim）**：
1. 基于作者已有思考，提炼 **1～2 句有人可能会反驳的核心主张（Claim）**（禁止写成四平八稳的“探讨 XXX 的重要性”）。
2. 明确写出 **读者认知缺口（The Gap）**：读者此刻已经知道什么 vs 看完这篇文章后真正需要被改变的认知是什么。
3. 追问 **2～3 个最犀利的问题**，逼作者调动真实踩坑经历、具体数字或反直觉细节来支撑这个 Claim。
使用清晰、层级分明的 Markdown（\`##\` / \`###\` 标题、要点列表、加粗高亮、引用块等，**不要包含 YAML frontmatter**），将其写入 \`${targetFile}\`（\`## 论点逼问（Claim & Gap）\`）。`;
  } else {
    roleTask = `请扮演调研搭档，帮作者为这个论点寻找**最强反方视角与一手弹药**：
1. 构造 **最强反方立场（Steelman Counter-Argument）**：如果反对这个观点的聪明人来反驳，最有力的质疑是什么？
2. 给出 **2～3 个具体反例、边界条件或容易忽略的反面数据**，避免文章沦为一厢情愿的单向说教。
3. 列出 **3～5 条值得查证的一手资料线索 / 关键问题**（严禁凭空编造虚假统计数字或不存在的论文链接）。
使用清晰、层级分明的 Markdown（\`##\` / \`###\` 标题、要点列表、加粗高亮、引用块等，**不要包含 YAML frontmatter**），将其写入 \`${targetFile}\`（\`## 反例与一手弹药\`）。`;
  }

  return `你正在协助用户在 Article Studio 中打磨文章《${article.title}》（article_id: \`${article.id}\`）的第 01 阶段选题。

### 文章文件位置
- 01 选题原稿（只读，严禁修改）：\`${topicPath}\`
- 本次输出 Artifact（写入目标）：\`${targetPath}\`

### 任务要求
${roleTask}

### 执行约束（务必遵守）
1. 先调用 \`read_article_stage\` 读取 \`01-topic.md\`。
2. **绝对不要修改、覆盖或追加写入 \`01-topic.md\`**——完整保留作者原本的标题、核心观点与写作动机，所有生成结果只写入独立只读 Artifact 文件 \`${targetFile}\`。
3. **绝对不要替作者生成完整文章大纲模板或正文段落**，把表达结构与写作主动权留给作者。
4. 完成后调用 \`write_article_stage\`（\`article_id: "${article.id}"\`, \`file: "${targetFile}"\`）保存结果，并在回复中简要概括本次提炼结果。`;
}

export function buildStage3DiagnosisPrompt(
  detail: ArticleDetail,
  params: {
    sourceVersion: number;
    sourceFile: string;
  },
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const sourcePath = getFilePath(detail, params.sourceFile);
  const sourceLabel =
    params.sourceVersion === 0 ? '02 人类初稿' : `第 ${params.sourceVersion} 版 (${params.sourceFile})`;

  return `你正在协助用户在 Article Studio 中对文章《${article.title}》（article_id: \`${article.id}\`）的 **${sourceLabel}** 执行【第 1 拍：对抗式编辑诊断（Adversarial Editor）】。

### 文章文件位置
- 01 选题背景：\`${topicPath}\`
- 诊断对象（只读，严禁修改）：\`${sourcePath}\`

### 诊断目标：只打批注，不改原文
你的职责是像苛刻而专业的资深编辑一样直接往稿子上划重点打批注，**不要改写正文、不要替作者磨平表达**。请聚焦以下 5 条编辑红线，挑出 **4～8 处最值得动刀的具体片段**：
1. \`fluff\`（**可移植废话测试**）：这句话或这段如果原封不动贴进另一篇同主题文章里也能成立，直接建议删掉。
2. \`structure\`（**结构重组优于字面润色**）：哪段金句/冲突该直接提到第 1 段当钩子、哪段属于无效铺垫、结尾是否在讲完核心观点后还在多余总结。
3. \`logic\`（**假论证与逻辑断层**）：抓出没有因果连接（缺少“因为/虽然/但/所以”实质推导）的跳跃短句。
4. \`specificity\`（**“Yours”具体性缺口**）：标出空泛表述（如“很多团队”“研究表明”“大幅提升”），直接追问作者补上具体数字、亲历踩坑或个人判断。
5. \`slop\`（**AI 味与装腔预警**）：抓出“不是 X 而是 Y”句式、强行三段排比、空洞拔高词（如“关键性/颠覆性/赋能/本质上是”）。

### 执行约束（务必遵守）
1. 先调用 \`read_article_stage\` 读取 \`01-topic.md\` 和 \`${params.sourceFile}\`。
2. **严禁修改 \`02-draft.md\` 或任何 \`03-polished*.md\` 正文文件**。
3. 必须调用 \`write_stage3_diagnosis\` 工具直接写入右侧批注区，参数如下：
   - \`article_id\`: \`"${article.id}"\`
   - \`version\`: \`${params.sourceVersion}\`
   - \`general_feedback\`: 用 2～4 句话总结全篇最大的结构硬伤与最优先的修改方向。
   - \`annotations\`: 数组，每项包含：
     - \`quote\`: **必须从 \`${params.sourceFile}\` 正文中原样复制的连续原文片段**（建议 8～40 字，不要包含 Markdown 语法符号如 \`**\` 或 \`##\`，以确保能在预览区精确定位高亮）。
     - \`category\`: \`"fluff"\` | \`"structure"\` | \`"logic"\` | \`"specificity"\` | \`"slop"\`
     - \`comment\`: 一针见血的审阅意见与给作者的修改/补充建议。`;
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
    mode?: Stage3RevisionMode;
  },
): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const sourcePath = getFilePath(detail, params.sourceFile);
  const targetPath = `${article.folderPath}/${params.targetFile}`;
  const sourceLabel =
    params.sourceVersion === 0 ? '02 人类初稿' : `第 ${params.sourceVersion} 版 (${params.sourceFile})`;
  const mode: Stage3RevisionMode = params.mode ?? 'reorganize';

  const feedbackBlock = params.generalFeedback.trim()
    ? `### 通用修改意见\n${params.generalFeedback.trim()}\n\n`
    : '';

  const annotationsBlock =
    params.annotations.length > 0
      ? `### 局部批注（共 ${params.annotations.length} 条）\n${params.annotations
          .map((a, idx) => {
            const catBadge = a.category ? `[${a.category}] ` : '';
            const authorBadge = a.author === 'ai' ? '(AI诊断 · 已保留) ' : '';
            const ctxParts = [
              a.prefix ? `前文「…${a.prefix.slice(-24)}」` : '',
              `引用原文：「${a.quote}」`,
              a.suffix ? `后文「${a.suffix.slice(0, 24)}…」` : '',
            ]
              .filter(Boolean)
              .join(' | ');
            return `${idx + 1}. ${authorBadge}${catBadge}${ctxParts}\n   - 修改批注：${a.comment}`;
          })
          .join('\n')}\n\n`
      : '';

  let modeGuide = '';
  if (mode === 'targeted') {
    modeGuide = `### 本次修改模式：仅按批注精修（最大程度保留原声）
- **严格只改被【局部批注】或【通用修改意见】点名的地方**；
- 未被点名的段落、短句和口语表达请原样保留，不要为了“顺滑”而擅自改写作者原句；
- 若没有批注和通用意见，只做最克制的错别字与标点修正。`;
  } else if (mode === 'cleanup_dictation') {
    modeGuide = `### 本次修改模式：清理语音口述稿（Voice Dictation Cleanup）
- 源稿来自语音口述记录，**你的任务仅限于：去除重复口癖（如“呃/然后那个/就是说”）、修正错别字/同音误识别、补充合理标点与自然分段**；
- **100% 保留说话人的句式习惯、第一人称口语节奏、观点与真实细节**，严禁把口语强行改写成书面八股文，也不要替换用户的词汇风格；
- 若用户在批注或通用意见中有明确局部要求，请一并落实。`;
  } else {
    modeGuide = `### 本次修改模式：结构重组（严格反平滑 / Anti-Smoothing）
- **结构大刀阔斧优于字面润色**：大胆调整段落顺序，把最强冲突或核心判断直接提到开篇，大块删掉放到别的文章里也成立的泛泛废话，若结尾只是在重复总结前文则果断收尾；
- **严格禁止 AI 平滑（No Smoothing）**：保留作者粗粝但鲜活的口吻、偏见、幽默感与具体踩坑细节，绝对不要改写成人畜无害的教科书或咨询报告腔；
- **反 Slop 禁令**：禁止使用“不是 X，而是 Y”廉价对比句式、避免刻意的三段式排比与“赋能/关键性/颠覆性/本质上是”等空洞词汇；
- 全面落实上方的【通用修改意见】与每条【局部批注】。`;
  }

  return `你正在协助用户在 Article Studio 中基于 **${sourceLabel}** 修订文章《${article.title}》（article_id: \`${article.id}\`），生成 **第 ${params.targetVersion} 版**（\`${params.targetFile}\`）。

### 文件路径
- 01 选题背景：\`${topicPath}\`
- 修改基准源稿（${sourceLabel}）：\`${sourcePath}\`
- 目标新版本（输出）：\`${targetPath}\`

${modeGuide}

${feedbackBlock}${annotationsBlock}### 执行约束（务必遵守）
1. 请务必以 **\`${params.sourceFile}\`** 为直接基准进行修改（即使目录中存在其它较新的平行版本，也请严格以 ${sourceLabel} 为底稿），先通过 \`read_article_stage\` 读取 \`01-topic.md\` 和 \`${params.sourceFile}\`。
2. **严禁修改 \`02-draft.md\` 或任何已有的历史版本文件（如 \`03-polished-v*.md\`）**。
3. 完成后调用 \`write_article_stage\`（参数 \`article_id: "${article.id}"\`, \`file: "${params.targetFile}"\`）保存完整的第 ${params.targetVersion} 版 Markdown 正文。`;
}

export function buildFinalSlopAuditPrompt(detail: ArticleDetail): string {
  const { article } = detail;
  const topicPath = getFilePath(detail, '01-topic.md');
  const finalPath = getFilePath(detail, '04-final.md');
  const auditPath = getFilePath(detail, '04-audit.md');

  return `你正在协助用户在 Article Studio 中对文章《${article.title}》（article_id: \`${article.id}\`）的定稿执行【发稿前人味 / Slop 自检】。

### 文章文件位置
- 01 选题目标：\`${topicPath}\`
- 04 定稿正文（只读，严禁修改）：\`${finalPath}\`
- 04 自检报告（输出）：\`${auditPath}\`

### 自检清单（简洁犀利，只下诊断结论，不重写原文）
请逐条给出简短明确的体检结论（通过 / 需微调 + 一句话指出具体段落或问题）：
1. **前三段 AI 味测试**：开头前三段是否有下定义、放空话、三段排比或“不是 X 而是 Y”套话？
2. **开篇直接性**：第一段是否直接进入核心冲突/场景，还是仍在绕弯做宏观背景铺垫？
3. **“Yours”具体性**：全文是否有足够的具体数字、真实案例、源码/踩坑细节或只有作者才能说出的判断？
4. **结尾克制度**：观点讲完时是否干脆收尾，有没有多余的总结升华？

### 执行约束（务必遵守）
1. 先调用 \`read_article_stage\` 读取 \`01-topic.md\` 和 \`04-final.md\`。
2. **绝对不要修改 \`04-final.md\`**（最终塑形与修改全部留给人类作者自己动手）。
3. 将紧凑简洁的 4 项体检结论直接写入 \`04-audit.md\`（调用 \`write_article_stage\`，\`article_id: "${article.id}"\`, \`file: "04-audit.md"\`）。`;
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
2. **保留人味与一手细节**：必须保留定稿中的真实案例、具体数字、个人踩坑经验与鲜明立场，**严禁为了适配衍生形式而磨平表达或退化成“不是 X 而是 Y”、空泛三段排比等 AI 模板**。
3. **严禁修改 \`02-draft.md\` 与 \`04-final.md\`**。
4. 使用 \`write_article_stage\`（\`article_id: "${article.id}"\`, \`file: "${targetFile}"\`）保存完整的 Markdown 衍生稿。`;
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
2. **保留定稿人味与锐度**：在遵循目标平台排版/长度规则的前提下，必须继承 \`${resolvedSource}\` 中的具体案例、关键数字与鲜明立场，**严禁退化成千篇一律的通用营销号模板或廉价“不是 X 而是 Y”排比**。
3. **严禁修改 \`02-draft.md\` 或 \`04-final.md\`**。
4. 使用 \`write_article_stage\`（\`article_id: "${article.id}"\`, \`file: "${meta.file}"\`）保存可直接发布的最终内容。`;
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
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isNetworkErr =
      /fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|abort/i.test(rawMsg);
    return {
      dispatched: false,
      prompt: params.prompt,
      fallbackReason: isNetworkErr
        ? `无法连接本地 Antigravity 服务（${lsEnv.address}，可能是客户端重启后端口已更新）。请先在对话中发送任意消息以自动刷新连接，或点击下方「发送到对话」/「复制 Prompt」。`
        : rawMsg,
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
