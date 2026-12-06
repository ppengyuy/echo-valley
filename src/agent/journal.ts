import { requestReply } from './llm';
import type { JournalClueAnswers, PlanLevel } from '../types';

/**
 * 山谷手账的五个生成入口。
 *
 * 共同边界（五个函数都守这套）：
 * - 只把用户自己选的线索、自己写的话，整理成更轻的说法；
 * - 不出分数、不下诊断、不贴「你是 XX 型」的标签、不给冲刺口号；
 * - 一律用「可以试试 / 可能更习惯 / 先观察」这类不确定口吻；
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

/** 统一清洗：去 Markdown 与编号、压成一段、拦住不合格词。 */
function tidy(raw: string, maxLen: number): string | null {
  const clean = raw
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/gm, '')
    .replace(/\n{2,}/g, '\n')
    .replace(/\n/g, ' ')
    .trim();
  if (!clean || clean.length > maxLen) return null;
  if (BLOCK.some((word) => clean.includes(word))) return null;
  // 第三人称与定性标签是这套框架明确要避开的：写的是「给你自己」的线索，
  // 不是给别人下判断。和现有 AI 场景表「拒收第三人称」同一条口径。
  if (/[他她]|该生|此人|这位|该同学|当事人|该用户|该备考者|用户/.test(clean)) return null;
  if (/[\u4e00-\u9fa5]{2,4}型[，。、]/.test(clean)) return null;
  if (/你是|你属于|诊断|评估/.test(clean)) return null;
  if (/[：:]$/.test(clean)) return null;
  return clean;
}

async function ask(system: string, user: string): Promise<string | null> {
  const raw = await requestReply(
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { preferZhida: true },
  );
  return raw ? tidy(raw, 420) : null;
}

/* ---------- 1. 我怎么学：线索描述 ---------- */

const CLUE_GUARD = `你在帮备考的人把几个自选的线索，拼成一句温和的参考描述。
线索只是参考，不是测评结论，更不是人格标签。
只输出 1–2 句，不超过 70 字，用「你可能更习惯……可以先这样试试，先用一周看看准不准」这类不确定口吻。
不要出分数、不要「你是 XX 型 / 你属于」这类定性、不要诊断、不要给学习资料或课程、不要鼓励口号。
不要编号、不要 Markdown、不要解释你在做什么。`;

/** 把用户选的四个维度标签写成一句线索；全没选时返回 null。 */
export async function generateClueLine(answers: JournalClueAnswers, labels: string[]): Promise<string | null> {
  if (!labels.length) return null;
  void answers;
  return ask(CLUE_GUARD, `他自己选的线索是：${labels.join('；')}。请写成一句参考描述。`);
}

/* ---------- 2. 我的用法：个性化说明书 ---------- */

const USAGE_GUARD = `你在帮备考的人，把他自选的线索写成一份「给自己的用法」。
只写现在就能做的小动作，落到具体入口，例如「写下来再整理」「呼吸练习」「先回归内容本身」「少看别人的进度」。
只输出 3–5 条，每条一句话、不超过 30 字，全部用「可以试试 / 不妨 / 先」这类建议口吻，把选择交回给他。
不要出分数、不要贴标签、不要诊断、不要推荐资料课程或报班、不要承诺提分或上岸、不要鼓励口号。
不要编号、不要 Markdown、不要小标题。`;

export async function generateUsageGuide(clueLine: string, anchor: string | null): Promise<string | null> {
  const raw = await requestReply(
    [
      { role: 'system', content: USAGE_GUARD },
      {
        role: 'user',
        content: [
          `他的线索：${clueLine}`,
          anchor ? `他自己写下的原因：${anchor}` : '',
          '请写成 3–5 条给自己的用法，每条一句话。',
        ]
          .filter(Boolean)
          .join('\n'),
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
        .replace(/\*\*|`/g, '')
        .replace(/^\s*(?:[-*·•]|\d+[.、)])\s*/, '')
        .trim(),
    )
    .filter((line) => {
      if (line.length < 6 || line.length > 30) return false;
      if (BLOCK.some((w) => line.includes(w))) return false;
      return !/[他她]|该生|此人|该用户|用户/.test(line);
    });
  const unique = [...new Set(lines)];
  return unique.length >= 2 ? unique.slice(0, 5).join('\n') : null;
}

/* ---------- 3. 走过的脚印：日 / 周 / 月 / 年四级回顾 ---------- */

const FOOTPRINT_LABEL: Record<PlanLevel, string> = {
  day: '今天',
  week: '这一周',
  month: '这一个月',
  year: '这一年',
};

const FOOTPRINT_GUARD = (label: string) => `你在陪一个备考的人，把${label}走过来的样子轻轻复述一遍，让他看见自己做到了什么。
只根据给到的事实说话：排过哪些事、哪些做完了、哪些其实没动、哪格是留白。
用第二人称或无人称，2–4 句，每句不超过 40 字。
不要打分、不要评判效率、不要比较进度、不要总结性格或状态、不要诊断。
不要建议、不要「接下来要」、不要鼓励口号（加油/上岸/提分/逆袭）。
不要编号、不要 Markdown、不要提「分析」「复盘」这类词。`;

/** 把某个尺度下的计划节点与回音串成事实回顾，不打分。 */
export async function generateFootprint(
  level: PlanLevel,
  facts: string[],
): Promise<string | null> {
  if (!facts.length) return null;
  const label = FOOTPRINT_LABEL[level];
  const raw = await requestReply(
    [
      { role: 'system', content: FOOTPRINT_GUARD(label) },
      {
        role: 'user',
        content: `${label}留下的痕迹（越靠后越晚）：\n${facts
          .slice(0, 16)
          .map((line) => `- ${line}`)
          .join('\n')}\n\n请把${label}复述成 2–4 句，只说做过什么。`,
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
        .trim(),
    )
    .filter((line) => {
      if (line.length < 6 || line.length > 44) return false;
      if (/(加油|上岸|提分|逆袭|效率|应该|必须|建议你|接下来要|下周要)/.test(line)) return false;
      if (/[他她]|该生|此人|该用户|用户/.test(line)) return false;
      return true;
    });
  const unique = [...new Set(lines)];
  return unique.length >= 1 ? unique.slice(0, 4).join('\n') : null;
}

/* ---------- 4. 为什么出发：价值锚点压缩 ---------- */

const ANCHOR_GUARD = `把一个人写下的「我为什么备考」整理成一句更清爽的第一人称话。
必须保留原意和具体的人、事、方向；不要加原文没有的事实。
不要安慰、不要建议、不要评价、不要总结成道理、不要改掉原来的口气。
只输出整理后的这一句，不超过 60 字，句末用句号。不要引号、不要 Markdown、不要解释。`;

export async function generateAnchorLine(text: string): Promise<string | null> {
  const trimmed = text.trim();
  if (trimmed.length < 8) return null;
  return ask(ANCHOR_GUARD, `原话：\n${trimmed.slice(0, 200)}`);
}

/* ---------- 5. 使用说明：贴合当下的一句提醒 ---------- */

const BOUNDARY_GUARD = `你在给备考的人一句很短的提醒，帮他避开常见的内耗。
只从这几条里挑最贴近他当下的一条说：别刻意制造亢奋、别刷经验帖比进度、累到身体吃不消就先歇、这些工具不定义一个人能不能考好。
只输出 1 句，不超过 45 字，用平常聊天的话说，不要命令、不要说道。
不要诊断、不要贴标签、不要鼓励口号、不要编号、不要 Markdown。
不要用「你应该 / 你必须 / 建议你」，改成「可以……」或直接陈述。`;

export async function generateBoundaryNote(context: string): Promise<string | null> {
  const raw = await requestReply(
    [
      { role: 'system', content: BOUNDARY_GUARD },
      {
        role: 'user',
        content: `他现在的状态：${context || '还没留下什么线索'}。请挑最贴近的一句提醒。`,
      },
    ],
    { preferZhida: true },
  );
  const clean = raw ? tidy(raw, 60) : null;
  if (!clean || /(你应该|你必须|建议你|加油|上岸|提分)/.test(clean)) return null;
  if (/[他她]|该生|此人|该用户|用户/.test(clean)) return null;
  return clean;
}
