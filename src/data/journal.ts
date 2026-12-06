import type { JournalClueAnswers, PlanLevel } from '../types';

/**
 * 山谷手账的线索选项与本地兜底。
 * 选项写成日常情境，不写成量表题目：任何人都能按自己的情况选，不看资料也能答。
 * 兜底文案只给「可能 / 可以先试试」，不出分、不贴标签、不下结论。
 */

export interface ClueOption {
  id: string;
  label: string;
  hint: string;
}

export interface ClueGroup {
  key: keyof JournalClueAnswers;
  title: string;
  question: string;
  options: ClueOption[];
}

/** VARK → 通道；TAS → 焦虑表现；成就目标 → 动力来源；大五简化 → 压力方式。 */
export const CLUE_GROUPS: ClueGroup[] = [
  {
    key: 'channel',
    title: '怎么学进去',
    question: '记一个知识点时，你更常怎么做？',
    options: [
      { id: 'visual', label: '画成图或思维导图', hint: '看见结构才踏实' },
      { id: 'read', label: '写成文字再整理一遍', hint: '写下来才算过脑子' },
      { id: 'audio', label: '读出声或听录音', hint: '耳朵比眼睛记得住' },
      { id: 'kinesthetic', label: '边走边念或动手推演', hint: '身子动着更专注' },
    ],
  },
  {
    key: 'anxiety',
    title: '紧张时先出现什么',
    question: '一紧张，最先冒出来的是？',
    options: [
      { id: 'cognitive', label: '脑子里反复担心结果', hint: '想个不停，停不下来' },
      { id: 'body', label: '心慌、出汗或睡不着', hint: '身体先有反应' },
      { id: 'both', label: '两个都有一点', hint: '心里身体一起上' },
      { id: 'unsure', label: '说不清', hint: '只知道不太舒服' },
    ],
  },
  {
    key: 'motivation',
    title: '什么让你想继续',
    question: '哪一刻你更想接着学？',
    options: [
      { id: 'mastery', label: '这次真的弄懂了一块', hint: '学会本身就有成就感' },
      { id: 'performance', label: '这次比别人做得好', hint: '排在前头才安心' },
      { id: 'both', label: '两者都有', hint: '既想学会也想考好' },
      { id: 'unsure', label: '最近都不太想', hint: '先不强求答案' },
    ],
  },
  {
    key: 'stress',
    title: '计划被打乱时',
    question: '某天计划没完成，你更可能？',
    options: [
      { id: 'strict', label: '对自己挺严厉', hint: '容易反复检讨' },
      { id: 'uncertain', label: '老想着别人怎么看', hint: '在意评价和比较' },
      { id: 'flexible', label: '换个方式接着来', hint: '允许状态有起伏' },
      { id: 'deep', label: '想重新安排整个框架', hint: '喜欢理顺底层逻辑' },
    ],
  },
];

/** 选项 id → 给模型看的短标签。 */
const LABELS: Record<string, string> = {
  visual: '接收信息偏视觉结构',
  read: '接收信息偏阅读书写',
  audio: '接收信息偏听觉',
  kinesthetic: '接收信息偏动手与动觉',
  cognitive: '紧张时以反复担心为主',
  body: '紧张时以身体反应为主',
  both: '认知与身体反应都有',
  unsure: '暂时说不清自己的紧张表现',
  mastery: '动力更多来自真正学会',
  performance: '动力更多来自胜过他人或证明自己',
  both_motivation: '既想学会也想考好',
  strict: '计划没完成时容易自我要求高',
  uncertain: '容易被他人评价和比较影响',
  flexible: '能允许状态波动、换方式继续',
  deep: '更愿意重搭框架与深想',
};

/** 把用户的四组选择转成给模型的标签；两个 both 用 key 区分。 */
export function clueLabels(answers: JournalClueAnswers): string[] {
  const labels: string[] = [];
  CLUE_GROUPS.forEach((group) => {
    const id = answers[group.key];
    if (!id) return;
    if (id === 'both' && group.key === 'motivation') {
      labels.push(LABELS.both_motivation);
    } else {
      labels.push(LABELS[id] ?? id);
    }
  });
  return labels;
}

/** 没接模型时的线索句：只按最多两组线索给模糊说法，绝不拼成画像。 */
export function localClueLine(answers: JournalClueAnswers): string {
  const channel = answers.channel;
  const anxiety = answers.anxiety;
  const motivation = answers.motivation;
  if (channel && anxiety) {
    return '你可能更习惯顺着自己的接收方式安排复习，紧张时身体和念头会一起来。先按这个方向用一周，看看准不准；不准就改。';
  }
  if (channel) return '你可能更习惯按自己的接收方式安排复习。先这样试一周看看，不合适随时改。';
  if (anxiety === 'body') return '你可能更容易先在身体上感到紧张。累了就先把呼气放长一点，不必逼自己立刻静下来。';
  if (anxiety === 'cognitive') return '你可能更容易在脑子里反复打转。把担心写下来、只处理眼前一件，可以先试试。';
  if (motivation === 'performance') return '你可能在意和别人比进度。把注意力挪回自己学会了什么，或许会松一点。';
  if (motivation === 'mastery') return '你可能从「真的弄懂」里得到动力。回到内容本身，比盯进度条更适合你。';
  return '先把选到的这些当线索，用一周看看准不准。线索不是定论，也不定义你能不能考好。';
}

/** 本地说明书：按线索给两三条通用走法，措辞全是「可以」。 */
export function localUsageGuide(answers: JournalClueAnswers): string {
  const lines: string[] = [];
  const channel = answers.channel;
  if (channel === 'visual') lines.push('可以把要记的东西画成一张小图。');
  else if (channel === 'read') lines.push('可以先把零散的话写成文字再整理。');
  else if (channel === 'audio') lines.push('可以读出声，或录一段自己听。');
  else if (channel === 'kinesthetic') lines.push('可以边走边念，或用手推一遍。');
  if (answers.anxiety === 'body') lines.push('心跳快的时候可以先做呼吸练习。');
  else if (answers.anxiety === 'cognitive') lines.push('念头停不下来时，可以先写下来再理一理。');
  if (answers.motivation === 'performance') lines.push('可以少看别人的进度，多记自己学会的。');
  else if (answers.motivation === 'mastery') lines.push('可以先回到内容本身，不盯进度条。');
  if (answers.stress === 'strict') lines.push('计划没完成时，可以把任务再放轻一点。');
  else if (answers.stress === 'uncertain') lines.push('被比较搅乱时，可以先回到自己的节奏。');
  lines.push('这些都可以先试一周，不合适就改。');
  return lines.slice(0, 5).join('\n');
}

/** 本地脚印：直接列出事实，不评价、不打分。 */
export function localFootprint(facts: string[]): string {
  if (!facts.length) return '这一段还没有留下看得见的痕迹。空着也没关系，不需要补。';
  const shown = facts.slice(-4);
  return `${shown.join('；')}。这些都是你自己留下的，不用打分。`;
}

/** 边界卡的本地提醒：固定四条里挑一条最通用的，不做个性判断。 */
export const BOUNDARY_FALLBACK =
  '别为了「状态好」逼自己开心，平静也能学得下去。累了就先歇，工具只是工具，不定义你能不能考好。';

export const FOOTPRINT_LABEL: Record<PlanLevel, string> = {
  day: '今天',
  week: '这一周',
  month: '这一个月',
  year: '这一年',
};

/** 四级脚印的入口文案：只提醒「做到了什么」，不暗示该做多少。 */
export const FOOTPRINT_PROMPT: Record<PlanLevel, string> = {
  day: '今天做成了什么',
  week: '这一周走过了什么',
  month: '这一个月留下了什么',
  year: '这一年走过了哪里',
};
