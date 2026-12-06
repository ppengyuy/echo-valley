import type { ChatMessage } from '../types';
import { matchBucket, type Quote } from '../data/echoQuotes';
import { FALLBACKS, wantsOptions } from '../data/fallbacks';
import { checkReply } from './guard';
import { LIUKANSHAN_SYSTEM_PROMPT } from './systemPrompt';
import { callRuntimeModel, hasRuntimeKey } from './runtimeModel';
import { testFallbackEnabled, tryTestFallback } from './testFallback';

/**
 * 知乎直答（开发者 API）。
 *
 * 本地开发时走 Vite 代理 `/api/zhida`：Access Secret 只在 Node 侧读取，
 * 不会出现在浏览器 bundle 里。代理会补上 Authorization 和 X-Request-Timestamp。
 */
const endpoint =
  (import.meta.env.VITE_ZHIDA_ENDPOINT as string | undefined)?.trim() ||
  `${import.meta.env.BASE_URL}api/zhida/v1/chat/completions`;
const configured = (import.meta.env.VITE_ZHIDA_ENABLED as string | undefined) === 'true';
const model =
  (import.meta.env.VITE_ZHIDA_MODEL as string | undefined)?.trim() || 'zhida-fast-1p5';

/**
 * 是否有可用模型通道：运行时填入的 OpenAI 兼容接口密钥，或构建时配好的知乎直答。
 * 两者都没有时走本地引擎——这是默认状态，也是纯静态部署的状态。
 */
export function llmConfigured(): boolean {
  return hasRuntimeKey() || configured;
}

export type WireMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

/**
 * 只发一次请求，失败返回 null。
 * 401 / 402 / 429 / 超时都交给本地引擎，界面上不弹错误，避免打断情绪。
 * 429 单独记一笔：连续换批打太快会被知乎限流，退避由调用方（批量列表）负责。
 */
let rateLimitedAt = 0;

/** 最近是否刚被限流过（批量列表据此决定先回本地、隔一会儿再试知乎）。 */
export function recentlyRateLimited(windowMs = 30000): boolean {
  return rateLimitedAt > 0 && Date.now() - rateLimitedAt < windowMs;
}

export async function requestReply(
  messages: WireMessage[],
  options: { preferZhida?: boolean; preferRuntime?: boolean } = {},
): Promise<string | null> {
  // 用途分流：
  // - 陪伴对话用用户填的 OpenAI 兼容接口 Key（只在内存）；
  // - 「参考一点经验」「借一句别人的话」优先走知乎直答，保留知乎生态来源；
  // - 山谷手账传 preferRuntime：只走用户自己接的模型，不走知乎直答，没填 Key 就退回本地。
  const preferRuntime = options.preferRuntime === true;
  const preferZhida = !preferRuntime && options.preferZhida === true && configured;
  if (preferRuntime || !preferZhida) {
    if (hasRuntimeKey()) {
      const result = await callRuntimeModel(messages);
      if (result.text) return result.text;
    }
    // 手账指定只走用户模型，失败就交给本地，不回退到直答。
    if (preferRuntime || !configured) return null;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 429) rateLimitedAt = Date.now();
      if (import.meta.env.DEV) {
        let detail = '';
        try {
          const error = (await response.json()) as { error?: { message?: string } };
          detail = error.error?.message ? `：${error.error.message}` : '';
        } catch {
          // 忽略错误体解析失败，状态码足够定位。
        }
        console.warn(
          `[回音谷] 知乎直答请求失败：HTTP ${response.status}${detail}，这一句由本地引擎接住。`,
        );
      }
      // 【仅本地测试】直答不通时临时改用 .env 里的模型；生产构建此分支被剔除。
      if (preferZhida && testFallbackEnabled()) {
        const fallback = await tryTestFallback(messages);
        if (fallback) {
          if (import.meta.env.DEV) console.info('[回音谷·测试] 这一句由 DeepSeek 降级生成。');
          return fallback;
        }
      }
      return null;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    return typeof content === 'string' && content.trim() ? content : null;
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn('[回音谷] 知乎直答请求异常，这一句由本地引擎接住。', error);
    }
    // 【仅本地测试】直答异常时临时改用 .env 里的模型；生产构建此分支被剔除。
    if (preferZhida && testFallbackEnabled()) {
      const fallback = await tryTestFallback(messages);
      if (fallback) {
        if (import.meta.env.DEV) console.info('[回音谷·测试] 这一句由 DeepSeek 降级生成。');
        return fallback;
      }
    }
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * 可选的真实模型通道。未配置、调用失败、或两次都没通过口吻安检时返回 null，
 * 由本地对话引擎兜底。只负责生成“说的话”，回音确认、危机兜底、计划生成仍由固定逻辑承接。
 */
export async function generateWithLlm(
  history: ChatMessage[],
  userText: string,
  /** 用户主动允许参考的、他自己保存过的回音；默认不带。 */
  memories: string[] = [],
  /** 这几天的处境：有考试临近时，只让语气放轻，不新增别的动作。 */
  tone: { examSoon?: boolean } = {},
): Promise<string | null> {
  if (!llmConfigured()) return null;

  const recent: WireMessage[] = history
    .filter(
      (message) =>
        message.text &&
        !message.text.startsWith('山谷为你带回') &&
        !(Object.values(FALLBACKS) as string[]).includes(message.text),
    )
    .slice(-10)
    .map((message) => ({
      role: message.role,
      content: message.text,
    }));

  // 当前这句用户消息会重新包一层格式要求，避免和原文重复。
  const last = recent[recent.length - 1];
  if (last && last.role === 'user' && last.content === userText) recent.pop();

  // 用户明确要办法时，这一步只能给两条不同的走法；只给一条等于替他决定。
  const askedOptions = wantsOptions(userText);
  let correction: string | undefined;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const memoryBlock = memories.length
      ? `他自己写下过这些回音，并允许你参考：\n${memories
          .slice(0, 6)
          .map((line) => `- ${line}`)
          .join('\n')}\n如果这一句和其中某一条特别接近，可以轻轻带一句「你上次也写过类似的话」，只做呼应。\n不要逐条复述、不要点评他的过去、不要归纳他是什么样的人，也不要说「你总是」「你一直在」。`
      : '';

    // 用户原话放最前面，模型先看到“他在说什么”，再看格式与处境。
    // 语气和长度要求已经在系统提示里，这里不再重复，省 token 也少一层互相打架。
    const userContent = [
      `他刚说：「${userText}」`,
      askedOptions
        ? '他现在明确要办法：给两条不同的走法，各说一句代价，最后把选择交回去。'
        : '',
      tone.examSoon
        ? '这几天他有一场考试。语气放轻、放稳：稳住就好，不要加码、不要催、不要提冲刺口号。'
        : '',
      memoryBlock,
      correction ? `上一条被退回：${correction}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const messages: WireMessage[] = [
      { role: 'system', content: LIUKANSHAN_SYSTEM_PROMPT },
      ...recent,
      { role: 'user', content: userContent },
    ];

    const raw = await requestReply(messages);
    if (raw === null) return null;

    const checked = checkReply(raw);
    const hasTwoRoutes = !askedOptions || /另一种|另一条/.test(checked.text);
    if (checked.ok && hasTwoRoutes) {
      if (import.meta.env.DEV) console.info('[回音谷] 知乎直答回复已通过口吻检查');
      return checked.text;
    }

    if (import.meta.env.DEV) {
      console.warn(
        '[回音谷] 模型这句没通过安检：',
        checked.ok ? '只给了一条走法' : checked.reasons.join('；'),
        '\n原文：',
        raw,
      );
    }

    correction = checked.ok
      ? '只给了一条走法。请说两条：先“一种走法是……”，再“另一种是……”，各带一句代价。'
      : `原因：${checked.reasons.join(
          '；',
        )}。请只回 2–5 句刘看山的口语，先接住情绪，不要分析成清单、不要 Markdown，也不要复述用户原话。`;
  }

  if (import.meta.env.DEV) console.info('[回音谷] 知乎直答两次未通过，退回本地引擎');
  return null;
}

/** 候选备考任务的专用提示：只要经验动作，不押题、不承诺、不绑定时间。 */
const CANDIDATE_GUARD = `你在帮备考的人列"别人常做的备考动作"当作备选参考，不是权威方案。
只输出 10–15 行，每行一件具体动作，不要编号、不要时间、不要时长、不要解释、不要 Markdown。
不要押题、不要承诺提分、不要评价用户、不要复述问题。
不要判断用户现在处在哪个阶段、进度是快是慢，也不要催促。`;

/** 阶段说明只用来决定这一批给什么，不代表对用户进度的判断。 */
const STAGE_HINT: Record<string, string> = {
  base: '基础（先把地图摊开，熟悉框架和范围）',
  build: '强化（把卡住的地方磨一磨，练熟练透）',
  sprint: '冲刺（把手感留住，整体过一遍）',
};

export interface CandidateTextOptions {
  /** 用户自己点选的阶段；'all' 或缺省时不加阶段约束。 */
  stage?: string;
  /** 这一轮已经给过的条目，最多带 30 条，避免 prompt 过长。 */
  exclude?: string[];
  /** 知乎公开回答里的真实处境（已脱敏），只作素材，不照抄。 */
  references?: Quote[];
}

/**
 * 为「AI 辅助备考计划生成」拉取候选任务。失败返回 null 由调用方降级到本地通用池。
 * 不走情绪口吻检查（候选是动作清单，不是安慰话），但仍要求结构干净。
 */
export async function generateCandidateText(
  goal: string,
  opts: CandidateTextOptions = {},
): Promise<string | null> {
  if (!llmConfigured()) return null;

  const stageLine =
    opts.stage && opts.stage !== 'all' && STAGE_HINT[opts.stage]
      ? `\n用户自己选的阶段：${STAGE_HINT[opts.stage]}。请只给这一类的动作。`
      : '';
  const excludeList = (opts.exclude ?? []).slice(0, 30);
  const excludeLine = excludeList.length
    ? `\n下面这些已经给过，请避开，换一些别的：\n${excludeList.join('\n')}`
    : '';
  const references = (opts.references ?? []).slice(0, 5);
  const referenceBlock = references.length
    ? `\n下面是知乎公开回答里真实备考者的处境（已脱敏，只作素材，不要照抄、不要复述情绪）：\n${references
        .map((quote) => `- [${quote.bucket}] ${quote.text}`)
        .join('\n')}\n只从这些处境里提炼他们实际做过的、很小的动作；不要写学习方法、资料、报班、押题。`
    : '';

  const raw = await requestReply(
    [
      { role: 'system', content: CANDIDATE_GUARD },
      {
        role: 'user',
        content: `这位备考者想靠近的方向是：${goal}${stageLine}\n请给出这个方向下常见的备考动作，给 10–15 条，每行一件，不要编号。${referenceBlock}${excludeLine}`,
      },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length >= 4 &&
        !/\d+\s*(?:分钟|小时)/.test(line) &&
        !/[：:]$/.test(line) &&
        !/^(?:以下|下面|例如|比如|常见|参考|建议|这里是|这个方向)/.test(line),
    );
  return lines.length >= 3 ? lines.slice(0, 15).join('\n') : null;
}

/**
 * 「借一句别人的话」的补充源：从知乎经验里找同路人的第一人称原声。
 * 只做素材采集，不生成安慰、不改写；不合格由调用方逐条丢弃。
 * 文档规定 Query：知乎 备考 {主题桶关键词} 第一人称 经历 当时。
 */
const QUOTE_GUARD = `你在找备考者写下的真实经历原句，当作"同路人的原声"给另一个备考者看。
只输出 3–5 行，每行一句，必须是第一人称、含具体细节（时间/地点/动作/数字），不超过 80 字。
不要安慰、不要建议、不要承诺、不要评价、不要编号、不要解释、不要 Markdown。
不要出现病症名、诊断词、加油/上岸/提分这类词。`;

export async function generateQuoteText(bucketKeyword: string): Promise<string | null> {
  if (!llmConfigured()) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: QUOTE_GUARD },
      { role: 'user', content: `知乎 备考 ${bucketKeyword} 第一人称 经历 当时` },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^["「]|["」]$/g, '').trim())
    .filter((line) => line.length >= 8 && line.length <= 80 && !/[：:]$/.test(line));
  return lines.length ? lines.slice(0, 5).join('\n') : null;
}

/**
 * 「借一句别人的话」批量源。
 *
 * 一次拉一批，尽可能铺开备考期里的不同烦恼面——
 * 深夜学不进、计划断了、怕没结果、反复失败、身体累、家里期待、同辈比较、临考前的慌，
 * 而不是围着同一个情绪点绕。调用方按批呈现，看不下去就换下一批。
 *
 * 输出的是「知乎问答里的说法整理」，不是逐字原声，界面要如实标注来源，
 * 不能冒充某位具体用户的原话。`exclude` 里已有的句子会被要求避开。
 */
const QUOTE_BATCH_GUARD = (asked: number) => `你在为备考的人整理"大家在备考期里心里冒出来的念头"，参考知乎上公开的问答与经历分享里的常见处境。
读者是另一个正在备考、心里很累的人，他要能从里面认出"这就是我"。

【要什么】一个人在心里说的话——担心什么、怕什么、卡在哪里、什么时候最难受。
【不要什么】学习方法、用什么资料、报什么班、考多少分、怎么提分。这些一律不要。

好的样子（都是心里的话，有具体的处境）：
- 每天晚上十一点坐下，翻开书就开始犯困，硬撑到两点，第二天又起不来。
- 计划表做到第三天就断了，之后每次看到那张表都想删掉，又舍不得。
- 有人一整天坐在图书馆，回宿舍路上想不起今天学了哪一块。
- 我妈每天打电话问我学得怎么样，我说还行，其实那天没怎么学。
- 最怕的不是考不上，是考不上之后还得跟人解释这大半年。
- 模考完那天什么也做不了，就躺着刷手机，刷到凌晨。

不要的样子（这些全都不合格）：
- 精讲听了两遍，第三遍挑着听，觉得直播效率不高就改录播。（这是学习方法）
- 案例分析踩不准得分点，公文格式总拿捏不准。（这是能力短板，不是心里的话）
- 计划表排得满满当当，执行到第三天就开始塌方。（没有人，像总结）
- 背了忘、忘了背，记忆像漏水的桶。（格言，没有人，也不是具体处境）

要求：
1. 只输出 ${asked} 行，每行一句，不要编号、不要项目符号、不要解释、不要 Markdown。
2. 每句 18–70 字，写具体的处境（时间、地点、动作），不要抽象概括。
3. 句式要杂，不要每句都从"我"开头：一半左右第一人称，其余用"有人……""很多人……"
   "那时候……""每天……""最怕的是……"或直接从动作场景切入。
4. 尽量铺开不同面，每个面最多 2 行：深夜学不进、计划断了、怕努力没结果、反复失败、
   身体累、家里人的期待、和别人比进度、临考前的慌。
5. 不要安慰、不要建议、不要承诺结果、不要评价看的人，不要写"你应该"。
6. 不要出现病症名、诊断词，不要出现"加油、上岸、提分、逆袭"这类词。
7. 不要写"我是不是病了 / 身体出了问题 / 该去看医生"这类往病症上靠的话——
   写具体状态就好（睡不着、心慌、坐不住），不替人下判断。
8. 不要用比喻收尾，不要写得漂亮，写粗糙的实话。`;

/** 批量源里额外拦一层：不够格的句子不进列表，不靠改写补救。 */
const BATCH_BLOCKLIST = [
  '加油',
  '上岸',
  '提分',
  '逆袭',
  '相信自己',
  '你已经很棒',
  '别想太多',
  '想开点',
  '抑郁症',
  '焦虑症',
  '双相',
  '强迫症',
  '人格障碍',
  '精神病',
  '诊断',
  '确诊',
  '服药',
  '吃药',
  '看医生',
  '去医院',
  '出了问题',
  '病了',
];

/**
 * 方法论 / 经验分享的标记词。
 *
 * 知乎上「备考」相关的内容八成是**怎么学**（听谁的课、用哪本书、刷几遍真题），
 * 而这里要的是**心里怎么想**。模型经常把前者混进来，于是单独拦一层。
 *
 * 只收「明显指向方法、资料、课程、得分」的强信号词，不放「网课」「学习方法」
 * 这类在情绪句里也常见的词——"打开网课，听老师讲了四十分钟，一个字都没进脑子"
 * 是合格的情绪句，不该被拦。宽进窄出，宁可漏一条也别把好句子毙了。
 */
const METHOD_WORDS = [
  '精讲',
  '录播',
  '讲义',
  '答题模板',
  '得分点',
  '背诵方法',
  '复习方法',
  '提分方法',
  '刷题技巧',
  '答题技巧',
  '经验贴',
  '押题',
  '报班',
];

/**
 * 「这像不像一个人在心里说话」——只用于**排序**，不用于淘汰。
 *
 * 中文常省主语，硬规则一定会误杀（试过：硬拦会毙掉 21/120 条本地句，
 * 而"计划表做到第三天就断了"这种完全合格）。所以这里只打分：
 * 沾到人称 / 情绪 / 具体场景的排前面，三样都不沾的（更像现象总结）排后面。
 * 数量不够时它们照样会被选进来——宁可留着，也不为了好看把句子扔掉。
 */
const PERSON_MARKS = /(我|自己|有人|很多人|有些人|我们|大家|他|她|那时候|那年|当时)/;
const FEELING_MARKS =
  /(怕|慌|累|困|烦|难受|委屈|空|闷|崩|绷|自责|愧疚|后悔|焦虑|着急|心慌|睡不着|失眠|想哭|喘不过气|提不起|坐不住|不想说话|不想动|紧张|压力|羡慕|不甘|失落|无力|走神|舍不得|不敢|怀疑|失望|撑不住|熬)/;
const SCENE_MARKS =
  /(凌晨|半夜|深夜|晚上|早上|中午|下午|这几天|最近|这周|上周|今天|昨天|倒计时|每天|一整天|闹钟|书桌|桌前|图书馆|自习室|宿舍|教室|地铁|通勤|躺下|翻开|合上|合书|打卡|真题|模考|日历|笔记|手机|群里|朋友圈|打电话|饭桌|亲戚|出门|下课|下班)/;

/** 这句话有多像「谁在心里说的」，0–3 分。 */
export function voiceScore(line: string): number {
  let score = 0;
  if (PERSON_MARKS.test(line)) score += 1;
  if (FEELING_MARKS.test(line)) score += 1;
  if (SCENE_MARKS.test(line)) score += 1;
  return score;
}

export function batchLinePasses(line: string): boolean {
  if (!line || line.length < 10 || line.length > 90) return false;
  if (BATCH_BLOCKLIST.some((word) => line.includes(word))) return false;
  if (METHOD_WORDS.some((word) => line.includes(word))) return false;
  if (/(你|您)应该|你要|你得|你该|您该|建议你|你最好/.test(line)) return false;
  if (/[：:]$/.test(line)) return false;
  if (/^(?:以下|下面|这些|希望|注意|说明|补充)/.test(line)) return false;
  // 「引用 + 破折号解释」是知乎帖子的排版，不是一个人在心里说的话。
  // 这类句子还特别长（列表里要占三四行），整条拦掉。
  if (line.includes('——')) return false;
  // 整句被引号包住的，多半是从回答里整段抄下来的，也不要。
  if (/^["“「『]/.test(line)) return false;
  return true;
}

/**
 * 选一批要展示的行：先过 `batchLinePasses`，再按「像不像人说的话」定优先级。
 *
 * 三件事依次做：
 * 1. 用 `voiceScore` 把句子分三档（3 分 / 2 分 / 1 分及以下），高档优先挑；
 * 2. 每一档内部按**开头字**分组轮转，避免一整页全是"我……"；
 * 3. 挑不满时按原顺序补足，一行都不丢。
 */
export function pickBatchLines(lines: string[], count: number): string[] {
  const clean = lines.filter((line) => batchLinePasses(line));
  const tiers = [3, 2, 1, 0].map((score) => clean.filter((line) => voiceScore(line) === score));

  const interleave = (group: string[]): string[] => {
    const buckets = new Map<string, string[]>();
    for (const line of group) {
      const key = line.trim().slice(0, 1);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(line);
      else buckets.set(key, [line]);
    }
    const order = [...buckets.keys()];
    const merged: string[] = [];
    for (let round = 0; merged.length < group.length; round += 1) {
      let took = false;
      for (const key of order) {
        const item = buckets.get(key)![round];
        if (item === undefined) continue;
        merged.push(item);
        took = true;
      }
      if (!took) break;
    }
    return merged;
  };

  const ordered = tiers.flatMap((group) => interleave(group));
  return ordered.slice(0, count);
}

export async function generateQuoteBatch(
  exclude: string[] = [],
  asked = 12,
): Promise<string | null> {
  if (!llmConfigured()) return null;
  const avoid = exclude.slice(-30);
  const raw = await requestReply(
    [
      { role: 'system', content: QUOTE_BATCH_GUARD(asked) },
      {
        role: 'user',
        content: [
          `参考知乎上公开的备考问答与经历分享，整理出**心里的话**——担心什么、怕什么、卡在哪里、什么时候最难受。`,
          `只整理心境，不要写学习方法、用什么资料、报什么班、考多少分。这些不是这里要的。`,
          `写成有具体处境的短句，像本人在心里说的，但不要署名、不要声称出自某位特定用户，也不逐字照抄原文。`,
          `整理 ${asked} 条，每条 18–70 字，一条一行，不要编号。`,
          `别每句都用"我"开头，也别写"计划表排得太满就会塌方"这种没人称的总结。`,
          avoid.length ? `下面这些已经抄过了，不要再出现或改写它们：\n${avoid.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .replace(/^["「『]|["」』]$/g, '')
        .trim(),
    )
    .filter((line) => batchLinePasses(line) && !avoid.includes(line));
  const unique = [...new Set(lines)];
  return unique.length >= 4 ? unique.slice(0, asked).join('\n') : null;
}

/**
 * 「原话总结」：用户读到/写下一句话时，用知乎直答把这句压成一句更清楚的说法。
 *
 * 输入可能是粘了版权声明、链接的一整篇长回答，所以先去噪再截断，避免直答超时。
 * 直答不可用或失败时，用本地提纯给一句整理版兜底，保证「一定有得选」；
 * 返回值带 from 标记（zhida / local），调用方据此如实标来源，不冒充直答或原话。
 */
export type QuoteSummaryResult = { text: string; from: 'zhida' | 'local' };

/** 去掉粘在正文外的版权声明、链接、来源；长文只留前段，避免直答超时。 */
function cleanQuoteInput(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/作者[:：]\s*\S{1,30}(?=\s|$)/g, '')
    .replace(/链接[:：]?\s*/g, '')
    .replace(/来源[:：]\s*知乎/g, '')
    .replace(/著作权归作者所有[。.]?/g, '')
    .replace(/商业转载请联系作者获得授权[，,]?/g, '')
    .replace(/非商业转载请注明出处[。.]?/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 1600)
    .trim();
}

const QUOTE_SUMMARY_GUARD = `你在帮备考的人整理他读到的一段话。
这段话可能只有一句，也可能是一整篇长回答；先抓住它真正想说的那一两个点，再压成一句更清楚、更平实的中文。
保留原本的意思和情绪，不添油加醋；不要写成书评、方法清单、推荐语或道理总结。
只输出一句，20–90 字，就是整理后的说法本身；不要编号、不要引号、不要 Markdown、不要解释你做了什么。
不要安慰、不要建议、不要承诺、不要评价看的人，不要「加油、上岸、提分、逆袭」。
不要声称这是某位具体用户的原话，也不要附链接。`;

/** 本地提纯：直答没接上时，从原文里挑一句最像观点的话，保证总有整理版可选。 */
function localQuoteSummary(cleaned: string): string | null {
  const sentences = cleaned
    .split(/(?<=[。！？!?])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12 && s.length <= 110);
  if (!sentences.length) return cleaned.length <= 110 ? cleaned : null;
  // 建设性观点优先：同时含主题词和信号词，且不是纯抱怨句。
  const topical = sentences.filter(
    (s) => /(学习|记忆|吸收|复习|方法|效率|考试|读书)/.test(s) && !/(浪费光阴|浑浑噩噩|适得其反)/.test(s),
  );
  const signal = (topical.length ? topical : sentences).find((s) =>
    /(其实|关键|真正|最重要|原来|说到底|本质|原因|就是因为|意味着|这样一来)/.test(s),
  );
  const pool = topical.length ? topical : sentences;
  const picked = signal ?? pool[Math.min(pool.length - 1, Math.floor(pool.length / 2))];
  return picked.length > 110 ? `${picked.slice(0, 108)}…` : picked;
}

export async function generateQuoteSummary(text: string): Promise<QuoteSummaryResult | null> {
  const cleaned = cleanQuoteInput(text);
  if (cleaned.length < 8) return null;
  let line: string | null = null;
  if (llmConfigured() && !recentlyRateLimited()) {
    const raw = await requestReply(
      [
        { role: 'system', content: QUOTE_SUMMARY_GUARD },
        { role: 'user', content: `这段话是：\n${cleaned}\n\n请整理成一句更清楚的说法，只输出这一句。` },
      ],
      { preferZhida: true },
    );
    line =
      raw
        ?.split(/\r?\n/)
        .map((s) => s.replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '').replace(/^["「『]|["」』]$/g, '').trim())
        .find(
          (s) =>
            s.length >= 12 && s.length <= 110 && !/(你|您)应该|你要|你得|建议你|先学会|首先要/.test(s),
        ) ?? null;
  }
  if (line) return { text: line, from: 'zhida' };
  const local = localQuoteSummary(cleaned);
  return local ? { text: local, from: 'local' } : null;
}

/**
 * 「找同类」：根据用户这句话，让知乎直答从公开备考问答里筛出处境最贴近的几条片段。
 *
 * 与本地预设原声库区分：这里的内容随用户这句话变化，来自直答整理，
 * 不是某位具体用户的逐字原话，也不附指向他人回答的链接；取不到合格条目时返回 null，
 * 由界面显示空状态，不回退到写死的默认原声。
 */
const SIMILAR_GUARD = `你在根据一位备考者说的这句话，从知乎公开的备考问答与经历分享里，找处境最贴近的几条同路人片段。
【贴合】必须围绕他这句话里具体的担心、场景或动作，不要泛泛铺开别的烦恼面。
【要什么】第一人称或「有人/很多人」的真实感片段，有具体处境（时间/地点/动作），每条 18–70 字。
【不要】学习方法、用什么资料、报什么班、考多少分、怎么提分；安慰、建议、承诺结果；评价看的人；编号、解释、Markdown；病症名、诊断词；「加油、上岸、提分、逆袭」。
不要声称这是某位具体用户的原话，不要附链接。只输出 3 行，每行一句。`;

export async function generateSimilarQuotes(
  text: string,
  exclude: string[] = [],
): Promise<Quote[] | null> {
  if (!llmConfigured()) return null;
  const avoid = exclude.slice(-20);
  const raw = await requestReply(
    [
      { role: 'system', content: SIMILAR_GUARD },
      {
        role: 'user',
        content: [
          `他说：「${text}」`,
          `围绕这句话的处境，给 3 条最贴近的同路人片段，每条一行。`,
          avoid.length ? `下面这些已经出现过，不要再写：\n${avoid.join('\n')}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .replace(/^["「『]|["」』]$/g, '')
        .trim(),
    )
    .filter((line) => batchLinePasses(line) && !avoid.includes(line));
  const unique = [...new Set(lines)];
  if (unique.length < 2) return null;
  const ordered = unique
    .map((line) => ({ line, score: voiceScore(line) }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.line)
    .slice(0, 3);
  const bucket = matchBucket(text) ?? 'tired';
  return ordered.map((line, index) => ({
    id: `similar-${bucket}-${index}-${Date.now()}`,
    text: line,
    bucket,
    kind: 'experience' as const,
    provenance: 'zhida' as const,
    source: { platform: '知乎' as const, author: '知乎直答整理' },
  }));
}

/* ------------------------------------------------------------------
 * 方法类石子：把一句读到的经验，拆成可垫到路上的小动作
 * ------------------------------------------------------------------ */

const METHOD_BREAKDOWN_GUARD = `你在把一段读到的方法或经验，拆成备考者这一周能垫到路上的小动作。
【要什么】12–15 个具体、可执行的小步骤：每个是当下就能做的一个动作或一个简单安排（比如翻开哪一块、把什么列出来、对照哪里、隔多久回看一次），短句，每条不超过 28 字，落到「今天或这一周能做什么」。动作之间要不一样，别把同一件事换个说法重复。
【不要】讲原理、把内容概括成层级或要点；推荐资料/课程/工具；承诺提分或上岸；安慰鼓励；编号、解释、Markdown、加粗符号；问句；标题式短句；病症名；夸张口号。
不要声称这是某位具体用户的做法，不要附链接。每行只写一个动作，不要序号、不要符号。`;

/**
 * 把方法类石子的那句话交给直答，拆成 1–2 个可执行小动作。
 *
 * 与原声筛选区分：这里产出的是待办级动作短句，不走原声口吻过滤；
 * 取不到合格条目时返回 null，界面回退为「直接用原文垫脚」，不回退本地写死清单。
 */
export async function generateMethodBreakdown(text: string): Promise<string[] | null> {
  if (!llmConfigured()) return null;
  const trimmed = text.trim();
  if (trimmed.length < 8) return null;
  // 长文重点通常在前；只把前 400 字送模型，避免整段稀释重点、拖长响应。
  const excerpt = trimmed.length > 400 ? `${trimmed.slice(0, 400)}……` : trimmed;
  const raw = await requestReply(
    [
      { role: 'system', content: METHOD_BREAKDOWN_GUARD },
      { role: 'user', content: `读到的这段方法：「${excerpt}」` },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const lines = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/\*/g, '')
        .replace(/`/g, '')
        .replace(/^["「『]|["」』]$/g, '')
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .trim(),
    )
    .filter((line) => {
      if (line.length < 6 || line.length > 28) return false;
      // 问句、收尾标点、提纲标题、原理概括、口号鼓励一律不收。
      if (/[？?]/.test(line)) return false;
      if (/[：:。；;]$/.test(line)) return false;
      if (BATCH_BLOCKLIST.some((word) => line.includes(word))) return false;
      if (/(你|您)应该|你要|你得|你该|您该|建议你|你最好|可以先/.test(line)) return false;
      if (
        /(归纳|核心|逻辑|四层|三层|两层|关于|哪类|层面|维度|原则|本质|方法是|重点是|关键是|思路是|框架是|考试|提分|上岸|加油|逆袭)/.test(
          line,
        )
      )
        return false;
      return true;
    });
  const unique = [...new Set(lines)];
  return unique.length ? unique.slice(0, 15) : null;
}

/* ------------------------------------------------------------------
 * 场景 2：把模糊情绪「理一理」
 * ------------------------------------------------------------------ */

/**
 * 用大白话帮用户分辨此刻更像哪一种感受。
 *
 * 只做「理解自己」，不下诊断、不贴标签、不建议就医措辞；最终的判断权始终交给用户。
 */
const FEELING_GUARD = `你在陪一个备考的人把此刻的感受说清楚，不是诊断，也不是心理咨询。
参考知乎上关于学生疲惫、内耗、拖延、完美主义、社交比较的通俗讨论，用大白话描述可能的状态。
直接对「你」说话，不要用「他 / 这位同学 / 用户」这类第三人称。
必须用「听起来更像……也可能是……」这类不确定的说法，给两三种可能，不要说死是哪一种。
不要分点、不要编号、不要小标题、不要举例超过三种，写成连贯的 3–5 句口语。
不要出现病症名、诊断词、药物、就医建议；不要贴「你是 XX 型人格」这种标签。
不要给学习方法或计划，也不要反问一连串问题；最多留一句：到底是不是，由你自己来判断。`;

/** 模型不可用时的本地兜底：只说「可能」，不命名成结论。 */
export const FEELING_LOCAL_FALLBACK =
  '听起来像是……心里同时有好几股劲在拉扯，说不清是哪一种。也可能是累了，也可能是在跟自己较劲，或者被别人的进度推着走。到底更像哪一种，你自己心里也许有一点数；不用急着现在就给它一个名字。';

export async function generateFeelingName(text: string): Promise<string | null> {
  if (!llmConfigured()) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: FEELING_GUARD },
      {
        role: 'user',
        content: `他说：「${text}」\n请用 3–5 句大白话，帮他分辨这更像是哪几种感受，但不要下结论。`,
      },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const clean = raw
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    // 模型偶尔仍会分点：去掉行首编号，再把换行并成一段，避免变成清单。
    .replace(/^\s*(?:\d+[.、)]|[-*·•])\s*/gm, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/\n/g, ' ')
    .trim();
  if (!clean || clean.length > 600) return null;
  return clean;
}

/* ------------------------------------------------------------------
 * 场景 6：随手 @ 一句，先接住
 * ------------------------------------------------------------------ */

/**
 * 接住一句随手的吐槽或碎念。先回应，再视情况补一句「也有人这样」的泛化说法，
 * 不声称是某位具体用户的原话，也不附链接（真实原声由界面另行标注）。
 */
const TOUCH_GUARD = `有人在备考间隙随手抛来一句吐槽或碎念，你是刘看山。
先用一两句口语接住他，不要讲道理、不要建议、不要催、不要安慰口号。
可以再补一句「也有人这样」的常见处境，但必须写成「有人……」「还有一些人……」这类泛化说法，
不要声称是某位具体用户的原话，也不要附链接或编号。
只输出 2–4 句，不要 Markdown，不要出现病症名或诊断词。`;

export async function generateTouchReply(text: string): Promise<string | null> {
  if (!llmConfigured()) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: TOUCH_GUARD },
      { role: 'user', content: `他随口说：「${text}」\n请只回 2–4 句刘看山的口语，先接住。` },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const clean = raw.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').trim();
  if (!clean || clean.length > 400) return null;
  return clean;
}

/* ------------------------------------------------------------------
 * 场景 3：累了，翻一页闲书
 * ------------------------------------------------------------------ */

/**
 * 生成一小段轻内容：生活观察、自然、小故事，避开焦虑、内卷、成功学。
 * 语气像闲书，不像教程，也不负责开导。
 */
const LIGHT_READING_GUARD = `你在写一小段可以让人歇一会儿的闲书文字，读者是备考累了的人。
可以写生活里的小观察、窗外的天气、一只动物、一件很小的事，或者一个安静的小故事。
只输出 120–220 字，纯叙述，不要标题、不要编号、不要 Markdown。
不要写学习方法、不要提考试和分数、不要讲道理、不要鼓励、不要出现焦虑、内卷、逆袭、成功学。
不要用「你」去指导读者，也不要给任何建议。`;

export async function generateLightReading(): Promise<string | null> {
  if (!llmConfigured()) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: LIGHT_READING_GUARD },
      { role: 'user', content: '写一小段安静、没压力的闲书文字，120–220 字。' },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const clean = raw.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').trim();
  if (!clean || clean.length > 420) return null;
  return clean;
}

/* ------------------------------------------------------------------
 * 场景 6：最近这些回音，有没有一条线
 * ------------------------------------------------------------------ */

/**
 * 只陈述「最近常出现的情形」，不贴性格标签、不下结论、不诊断。
 * 用户主动点才跑，攒不够条数时界面自己会挡。
 */
const ECHO_THREAD_GUARD = `你在帮一个备考的人，看他自己写下的回音里有没有反复出现的情形。
只说情形本身：一件事、一个反复出现的时刻、一种反复打转的念头。
用「你」或者不用人称，不要用「他」「她」；不要解释原因（不要说因为、所以、这说明）。
不要评价他的性格、不要用「你总是」「你容易」这类判断、不要诊断、不要给建议、不要说该怎么改。
不要提到「分析了」「总结出」这类词，不要说这是心理分析。
1–2 句，不超过 80 字，不要编号、不要小标题、不要 Markdown。`;

export async function generateEchoThread(lines: string[]): Promise<string | null> {
  if (!llmConfigured()) return null;
  if (lines.length < 3) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: ECHO_THREAD_GUARD },
      {
        role: 'user',
        content: `他自己写下的回音（越靠后越晚）：\n${lines
          .slice(-12)
          .map((line) => `- ${line}`)
          .join('\n')}\n\n这些里面，有没有反复出现的情形？用 1–2 句说出来。`,
      },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const clean = raw
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/gm, '')
    .trim();
  if (!clean || clean.length > 100) return null;
  if (/(你总是|你容易|性格|人格|焦虑症|抑郁|诊断|建议你|应该要)/.test(clean)) return null;
  // 第三人称和因果演绎都会滑向「替你分析」，一律退回本地版。
  if (/((^|[，。；、])他)|她|归因|因为|所以|这说明|意味着/.test(clean)) return null;
  return clean;
}

/* ------------------------------------------------------------------
 * 场景 4：这一周怎么走过来的
 * ------------------------------------------------------------------ */

/**
 * 把这一周的实际安排与回音交给直答，串成几句回顾。
 *
 * 只描述发生过什么：走了哪几段、哪格留白、哪件没走。
 * 不打分、不比较、不预测下周，也不总结「你是什么样的人」。
 */
const WEEK_REVIEW_GUARD = `你在陪一个备考的人，把这一周走过来的样子轻轻复述一遍。
只根据给到的事实说话：哪几天排了什么、哪些做完了、哪格是留白、哪件没走成。
不要打分、不要评判效率、不要比较进度、不要提下周该做什么，也不要总结他的性格或状态。
不要建议、不要鼓励口号、不要「加油、上岸、提分」这类词。
用第二人称或无人称，3–5 句，每句不超过 40 字，不要编号、不要小标题、不要 Markdown。`;

export interface WeekReviewInput {
  /** 这一周实际排上去的事：文字 + 状态。 */
  items: Array<{ day: string; text: string; status: string }>;
  /** 这一周用户自己确认过的回音。 */
  echoes: string[];
  /** 这周留白有没有被用上。 */
  bufferUsed: boolean;
}

export async function generateWeekReview(input: WeekReviewInput): Promise<string | null> {
  if (!llmConfigured()) return null;
  if (!input.items.length && !input.echoes.length) return null;

  const itemLines = input.items
    .slice(0, 12)
    .map((item) => `- ${item.day}：${item.text}（${item.status}）`)
    .join('\n');
  const echoLines = input.echoes
    .slice(0, 8)
    .map((line) => `- ${line}`)
    .join('\n');

  const raw = await requestReply(
    [
      { role: 'system', content: WEEK_REVIEW_GUARD },
      {
        role: 'user',
        content: [
          itemLines ? `这一周的安排：\n${itemLines}` : '这一周没有排具体的事。',
          echoLines ? `这一周他自己写下的回音：\n${echoLines}` : '',
          input.bufferUsed ? '这一周给生活留的那一格，他用上了。' : '',
          '请把这一周复述成 3–5 句，不要评价。',
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;

  const lines = raw
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .replace(/^["「『]|["」』]$/g, '')
        .trim(),
    )
    .filter((line) => {
      if (line.length < 6 || line.length > 46) return false;
      if (/(加油|上岸|提分|逆袭|效率|应该|必须|建议你|下周要)/.test(line)) return false;
      return true;
    });

  const unique = [...new Set(lines)];
  return unique.length >= 2 ? unique.slice(0, 5).join('\n') : null;
}

/* ------------------------------------------------------------------
 * 场景 5：把一大段碎念捋成几句
 * ------------------------------------------------------------------ */

/**
 * 碎念整理：只压缩、不改立场、不加新事实。
 * 输出仍由用户自己看一遍再决定发不发，所以这里不写「建议」也不补安慰。
 */
const TIDY_GUARD = `把一段口语碎念整理成 2–3 句第一人称的话。
必须保留原意、具体的人和事、时间地点；不要加原文没有的事实。
不要安慰、不要建议、不要评价、不要总结成道理，也不要改掉原来的口气。
不要编号、不要引号、不要 Markdown、不要解释你做了什么。
只输出整理后的这几句，句末用句号。`;

export async function tidyFragment(text: string): Promise<string | null> {
  if (!llmConfigured()) return null;
  const trimmed = text.trim();
  if (trimmed.length < 24) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: TIDY_GUARD },
      { role: 'user', content: `原话（可能很乱）：\n${trimmed.slice(0, 600)}` },
    ],
    { preferZhida: true },
  );
  if (!raw) return null;
  const clean = raw
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/gm, '')
    .trim();
  if (!clean || clean.length > 300) return null;
  return clean;
}

