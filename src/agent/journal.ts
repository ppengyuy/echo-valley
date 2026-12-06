import { requestReply } from './llm';
import { withPersonal, type PersonalContext } from '../data/journal';
import type { PlanLevel } from '../types';

/**
 * 五页生成函数的共同升级：每个函数的入参都带 `PersonalContext`（本人回音 / 计划事实），
 * 并把它拼进提示词。这样线索识别、用法解读、脚印回顾、价值拆解、当下提醒都落在
 * 「这个人自己的记录」上，而不是对谁都成立的通用说法。没有记录时明确说没有，不编造。
 */

/**
 * 山谷手账的生成入口。
 *
 * 共同边界：
 * - 只把用户自己选的情境、自己写的话，整理成更轻的说法；
 * - 不出分数、不下诊断、不贴「你是 XX 型」的标签、不给冲刺口号；
 * - 一律用「你 / 可能 / 可以先试试」这类不确定口吻；
 * - 调用失败、内容不合格都返回 null，由组件退回本地写好的句子。
 */

const BLOCK = [
  '加油',
  '上岸',
  '提分',
  '逆袭',
  '相信自己',
  '你已经很棒',
  '抑郁症',
  '焦虑症',
  '双相',
  '人格障碍',
  '诊断',
  '确诊',
  '看医生',
  '去医院',
  '病了',
  '你应该',
  '你必须',
  '建议你',
  '人格类型',
];

/**
 * 第三人称归一到第二人称。
 * 模型常把 prompt 里的「你」回成「该用户 / 他 / 这位同学」，直接丢弃会浪费整次请求；
 * 先做一次温和替换，仍带定性标签的再由 tidy 拦下。
 */
function secondPerson(raw: string): string {
  return raw
    .replace(/该用户|该备考者|该同学|该生|这位同学|当事人|用户|他|她/g, '你')
    .replace(/你的们/g, '你们')
    .replace(/你自己/g, '你自己');
}

/** 统一清洗：去 Markdown 与编号、压成一段、归一人称、拦住不合格词。 */
function tidy(raw: string, maxLen: number): string | null {
  const clean = secondPerson(raw)
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/gm, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/\n/g, ' ')
    .trim();
  if (!clean || clean.length > maxLen) return null;
  if (BLOCK.some((word) => clean.includes(word))) return null;
  // 「你是 XX 型」这类定性、以及替人下判断的说法，归一后仍要拦。
  if (/[\u4e00-\u9fa5]{2,4}型[，。、]/.test(clean)) return null;
  if (/你是|你属于|你是那种|诊断|评估/.test(clean)) return null;
  if (/[：:]$/.test(clean)) return null;
  if (/他|她|该生|此人|这位|用户/.test(clean)) return null;
  return clean;
}

async function ask(system: string, user: string): Promise<string | null> {
  const raw = await requestReply(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { preferRuntime: true },
  );
  return raw ? tidy(raw, 420) : null;
}

/* ---------- 1. 我怎么学：线索描述 ---------- */

const CLUE_GUARD = `你在帮备考的人把「他选的具体情境」和「他自己写下的记录」对在一起，拼成一句温和的参考线索。
线索只是参考，不是测评结论，更不是人格标签。
只输出 2–3 句，不超过 130 字，用「你选到的是……而你写下的……更像是……先用一周看看准不准」这类不确定口吻，全程用「你」。
第一句点出他选到的具体做法（画成图、读出声、讲给别人听、先做题等）；若记录里有和它吻合或相矛盾的真实例子，第二句轻轻点出来；最后一句留一句观察方向。
不要出分数、不要「你是 XX 型 / 你属于」这类定性、不要诊断、不要推荐资料或课程、不要鼓励口号。
不要编号、不要 Markdown、不要解释你在做什么。`;

/** 把用户选的具体情境连同他的真实记录，写成一句可核对的线索；全没选时返回 null。 */
export async function generateClueLine(scenes: string[], personal: PersonalContext): Promise<string | null> {
  if (!scenes.length) return null;
  return ask(
    CLUE_GUARD,
    withPersonal(`你选到的情境是：${scenes.join('；')}。请写成一句参考线索。`, personal),
  );
}

/* ---------- 2. 我的用法：个性化说明书 ---------- */

const USAGE_GUARD = `你在帮备考的人，把「他选到的线索」「他写下的原因」和「他自己排过、写过的记录」拼成一份给自己的用法。
每条动作必须落到他记录里真实出现过的事：他排过的那件事、他写过的那句话、他卡住的那个节点；不要用对谁都成立的通用建议。
只写现在就能做的小动作，例如「把那件事画成小图」「把写过的那句读出声」「先做一道题再回头」「在那个留白格先歇一歇」「把视线挪回自己这一页」。
只输出 3–5 条，每条一句话、不超过 40 字，全部用「可以试试 / 不妨 / 先」这类口吻，全程用「你」或无人称，把选择交回给他。
不要出分数、不要贴标签、不要诊断、不要推荐资料课程或报班、不要承诺提分或上岸、不要鼓励口号。
不要编号、不要 Markdown、不要小标题。`;

export async function generateUsageGuide(
  clueLine: string,
  anchor: string | null,
  personal: PersonalContext,
): Promise<string | null> {
  const raw = await requestReply(
    [
      { role: 'system', content: USAGE_GUARD },
      {
        role: 'user',
        content: withPersonal(
          [
            `你选到的线索：${clueLine}`,
            anchor ? `你自己写下的原因：${anchor}` : '',
            '请写成 3–5 条给自己的用法，每条落到上面记录里具体的一件事，不要写通用建议。',
          ]
            .filter(Boolean)
            .join('\n'),
          personal,
        ),
      },
    ],
    { preferRuntime: true },
  );
  if (!raw) return null;
  const lines = secondPerson(raw)
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/\*\*|`/g, '')
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .trim(),
    )
    .filter((line) => {
      if (line.length < 6 || line.length > 34) return false;
      if (BLOCK.some((w) => line.includes(w))) return false;
      return !/他|她|该生|此人|该用户|用户/.test(line);
    });
  const unique = [...new Set(lines)];
  return unique.length >= 2 ? unique.slice(0, 5).join('\n') : null;
}

/* ---------- 3. 走过的脚印：日 / 周 / 月 / 年 ---------- */

const LABEL: Record<PlanLevel, string> = {
  day: '今天',
  week: '这一周',
  month: '这一个月',
  year: '这一年',
};

const FOOTPRINT_GUARD = (label: string) => `你在陪一个备考的人，把${label}走过来的样子轻轻复述一遍，让他看见自己做到了什么。
只根据给到的事实说话：排过哪些事、哪些做完了、哪些其实没动、哪格是留白。
用第二人称或无人称，2–4 句，每句不超过 40 字，全程用「你」。
不要打分、不要评判效率、不要比较进度、不要总结性格或状态、不要诊断。
不要建议、不要「接下来要」、不要鼓励口号（加油/上岸/提分/逆袭）。
不要编号、不要 Markdown、不要提「分析」「复盘」这类词。`;

const LONG_VIEW_GUARD = (label: string) => `你在陪一个备考的人，看${label}留下来的痕迹里，什么反复出现。
只根据给到的事实说话，指出「反复出现的事 / 一直在的方向」，这是观察，不是评价。
用第二人称或无人称，2–4 句，每句不超过 40 字，全程用「你」。
不要打分、不要比较、不要下结论说性格或状态、不要预测以后、不要诊断。
不要建议、不要「接下来要」、不要鼓励口号、不要编号、不要 Markdown。`;

/** 把某个尺度下的计划节点与回音串成事实回顾，不打分。 */
export async function generateFootprint(
  level: PlanLevel,
  facts: string[],
  personal: PersonalContext,
  longView = false,
): Promise<string | null> {
  if (!facts.length) return null;
  const label = LABEL[level];
  const system = longView ? LONG_VIEW_GUARD(label) : FOOTPRINT_GUARD(label);
  const task = longView
    ? `请说说${label}什么反复出现、什么一直留在心上，只根据这些事实。`
    : `请把${label}复述成 2–4 句，只说做过什么。`;
  const raw = await requestReply(
    [
      { role: 'system', content: system },
      {
        role: 'user',
        content: [
          personal.goal ? `这个人给自己的方向：${personal.goal}\n` : '',
          `${label}留下的痕迹（越靠后越晚）：\n${facts
            .slice(0, 16)
            .map((line) => `- ${line}`)
            .join('\n')}\n\n${task}`,
        ].join(''),
      },
    ],
    { preferRuntime: true },
  );
  if (!raw) return null;
  const lines = secondPerson(raw)
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .trim(),
    )
    .filter((line) => {
      if (line.length < 6 || line.length > 46) return false;
      if (/(加油|上岸|提分|逆袭|效率|应该|必须|建议你|接下来要|下周要)/.test(line)) return false;
      if (/他|她|该生|此人|该用户|用户/.test(line)) return false;
      return true;
    });
  const unique = [...new Set(lines)];
  return unique.length >= 1 ? unique.slice(0, 4).join('\n') : null;
}

/* ---------- 4. 为什么出发：价值锚点 ---------- */

const ANCHOR_GUARD = `把一个人写下的「我为什么备考」整理成一句更清爽的第一人称话。
必须保留原意和具体的人、事、方向；不要加原文没有的事实。
不要安慰、不要建议、不要评价、不要总结成道理、不要改掉原来的口气。
只输出整理后的这一句，不超过 60 字，句末用句号。不要引号、不要 Markdown、不要解释。`;

export async function generateAnchorLine(text: string, personal: PersonalContext): Promise<string | null> {
  const trimmed = text.trim();
  if (trimmed.length < 8) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: ANCHOR_GUARD },
      { role: 'user', content: withPersonal(`原话：\n${trimmed.slice(0, 200)}`, personal) },
    ],
    { preferRuntime: true },
  );
  // 锚点保留原意，允许第一人称；只做最小清洗与硬边界检查。
  const clean = raw
    ?.replace(/^#+\s*/, '')
    .replace(/\*\*|__|`|"/g, '')
    .replace(/\n/g, ' ')
    .trim();
  if (!clean || clean.length > 80) return null;
  if (BLOCK.some((word) => clean.includes(word))) return null;
  if (/他|她|该生|此人|该用户|用户/.test(clean)) return null;
  return clean;
}

const INSIGHT_GUARD = `你在帮备考的人拆一拆他自己写下的「我为什么走这条路」，并对照他自己写过的记录。
把这一句拆成 2–3 个更具体的价值锚点：他在意的是什么、这件事指向哪里、低落时可以回到哪一句。
若他的记录里有和这句话呼应或矛盾的具体事，让锚点落到那件事上，不要写成对谁都成立的大道理。
每一条是一句可回看的具体指向，不是目标、不是打卡、不是任务清单、不是进度条。
只输出 2–3 行，每行不超过 40 字，用第二人称或无人称，不要编号、不要 Markdown、不要小标题。
不要出分数、不要评价他、不要预测结果、不要给建议或口号、不要补原文没有的事实。`;

/** 把价值锚点连同本人记录拆成 2–3 条可回看的具体指向，不拆成打卡。 */
export async function generateAnchorInsight(anchor: string, personal: PersonalContext): Promise<string[] | null> {
  const trimmed = anchor.trim();
  if (trimmed.length < 8) return null;
  const raw = await requestReply(
    [
      { role: 'system', content: INSIGHT_GUARD },
      {
        role: 'user',
        content: withPersonal(
          `你写下的原话：\n${trimmed.slice(0, 200)}\n\n请拆成 2–3 个价值锚点。`,
          personal,
        ),
      },
    ],
    { preferRuntime: true },
  );
  if (!raw) return null;
  const lines = secondPerson(raw)
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/\*\*|`/g, '')
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .trim(),
    )
    .filter((line) => {
      if (line.length < 8 || line.length > 36) return false;
      if (BLOCK.some((w) => line.includes(w))) return false;
      return !/他|她|该生|此人|该用户|用户/.test(line);
    });
  const unique = [...new Set(lines)];
  return unique.length >= 2 ? unique.slice(0, 3) : null;
}

/* ---------- 5. 使用说明：贴合当下的一句提醒 ---------- */

const BOUNDARY_GUARD = `你在给备考的人一句很短的提醒，帮他避开常见的内耗。
只从这几条里挑最贴近他当下的一条说：别刻意制造亢奋、别刷经验帖比进度、累到身体吃不消就先歇、这些工具不定义一个人能不能考好。
如果他写下的话里出现「看别人进度/比时间/不敢休息」，就挑对应那条，并轻轻点到他写过的那件事。
只输出 1 句，不超过 50 字，用平常聊天的话说，全程用「你」，不要命令、不要说道。
不要诊断、不要贴标签、不要鼓励口号、不要编号、不要 Markdown。
不要用「你应该 / 你必须 / 建议你」，改成「可以……」或直接陈述。`;

export async function generateBoundaryNote(
  context: string,
  personal: PersonalContext,
): Promise<string | null> {
  const raw = await requestReply(
    [
      { role: 'system', content: BOUNDARY_GUARD },
      {
        role: 'user',
        content: withPersonal(
          `你现在的状态：${context || '还没留下什么线索'}。请挑最贴近的一句提醒。`,
          personal,
        ),
      },
    ],
    { preferRuntime: true },
  );
  const clean = raw ? tidy(raw, 60) : null;
  if (!clean || /(你应该|你必须|建议你|加油|上岸|提分)/.test(clean)) return null;
  return clean;
}
