import type { Echo, JournalClueAnswers, Plan, PlanLevel } from '../types';
import { isoDate } from '../utils/date';
import { addDays } from '../utils/date';

/**
 * 个性化分析的输入底座：把用户自己的记录压成一小段事实。
 * 五页共用它，保证「线索识别 / 解读 / 行动建议」都落在本人真实写过的、排过的事上，
 * 而不是对任何人都成立的通用说法。只取事实、不下判断；空的字段就不写进去。
 */
export interface PersonalContext {
  /** 用户给自己定的方向（计划目标），没有就空。 */
  goal: string;
  /** 最近本人写下的话（去归档、截断、最多 4 条）。 */
  echoes: string[];
  /** 最近排过 / 留白的节点事实（最多 5 条）。 */
  planLines: string[];
  /** 拼成给模型的一段输入；没有任何记录时返回空串。 */
  text: string;
  /** 界面上说明这一页用了哪些记录。 */
  summary: string;
}

const STATUS_CN: Record<string, string> = {
  planned: '已安排',
  doing: '进行中',
  rest: '想缓一缓',
  later: '改天再来',
  let_go: '已放下',
};

/** 从计划与回音里提取个人事实；不做评价、不打分、不推断性格。 */
export function buildPersonalContext(plan: Plan | null, echoes: Echo[]): PersonalContext {
  const goal = plan?.goal?.trim().slice(0, 60) ?? '';
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const echoLines = echoes
    .filter((echo) => !echo.archived && echo.createdAt >= since)
    .slice(-4)
    .map((echo) => echo.text.trim().slice(0, 46))
    .filter(Boolean);

  const today = new Date();
  const start = isoDate(addDays(today, -29));
  const end = isoDate(today);
  const planLines = (plan?.items ?? [])
    .filter((item) => !item.pocket && item.end_date >= start && item.start_date <= end)
    .slice(-5)
    .map((item) => {
      const name = (item.arrangement || item.direction || '一件事').trim().slice(0, 30);
      return `${item.start_date} ${name}（${STATUS_CN[item.status] ?? item.status}）`;
    });

  const parts: string[] = [];
  // 一律用第二人称写事实，模型更容易跟着用「你」说话，减少生硬的人称转换。
  if (goal) parts.push(`你给自己的方向：${goal}`);
  if (echoLines.length) parts.push(`你最近写下的话：\n${echoLines.map((line) => `- ${line}`).join('\n')}`);
  if (planLines.length) parts.push(`你最近排过的事：\n${planLines.map((line) => `- ${line}`).join('\n')}`);
  const text = parts.join('\n\n');

  const bits: string[] = [];
  if (echoLines.length) bits.push(`${echoLines.length} 条回音`);
  if (planLines.length) bits.push(`${planLines.length} 件安排`);
  if (goal) bits.push('计划方向');
  const summary = bits.length
    ? `这一页参考了你自己的：${bits.join('、')}。`
    : '你还没留下回音或安排，先用你选到的线索和写下的话；之后有记录了再来会更贴合。';

  return { goal, echoes: echoLines, planLines, text, summary };
}

/** 把个人记录接进提示词；没有记录时给出明确指令，不编造。 */
export function withPersonal(task: string, personal: PersonalContext): string {
  return personal.text
    ? `${personal.text}\n\n以上是你自己的真实记录，只作事实依据，不要照抄、不要编造没有的事。${task}`
    : `你还没有留下可核对的回音或安排，不要凭空编出具体的事。${task}`;
}

/**
 * 山谷手账的线索选项与本地兜底。
 * 选项写成日常情境，不写成量表题目：任何人都能按自己的情况选，不看资料也能答。
 * 每组最多选两项，覆盖「多数人是混合型」；兜底文案只给「可能 / 可以先试试」。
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
    question: '记一个知识点时，你更常怎么做？（最多选两项）',
    options: [
      { id: 'visual', label: '画成图或思维导图', hint: '看见结构才踏实' },
      { id: 'read', label: '写成文字再整理一遍', hint: '写下来才算过脑子' },
      { id: 'audio', label: '读出声或听录音', hint: '耳朵比眼睛记得住' },
      { id: 'kinesthetic', label: '边走边念或动手推演', hint: '身子动着更专注' },
      { id: 'teach', label: '讲给别人听一遍', hint: '能讲出来才算懂' },
      { id: 'question', label: '先做题，再回头补', hint: '在题目里认出缺口' },
    ],
  },
  {
    key: 'anxiety',
    title: '紧张时先出现什么',
    question: '一紧张，最先冒出来的是？（最多选两项）',
    options: [
      { id: 'cognitive', label: '脑子里反复担心结果', hint: '想个不停，停不下来' },
      { id: 'body', label: '心慌、出汗或睡不着', hint: '身体先有反应' },
      { id: 'avoid', label: '干脆不想、拖着不碰', hint: '躲开那一会儿最轻松' },
      { id: 'compare', label: '忍不住去看别人进度', hint: '一比就更慌' },
      { id: 'both', label: '心里身体一起上', hint: '两个都有一点' },
      { id: 'unsure', label: '说不清，只知道不太舒服', hint: '先不强求答案' },
    ],
  },
  {
    key: 'motivation',
    title: '什么让你想继续',
    question: '哪一刻你更想接着学？（最多选两项）',
    options: [
      { id: 'mastery', label: '这次真的弄懂了一块', hint: '学会本身就有成就感' },
      { id: 'performance', label: '这次比别人做得好', hint: '排在前头才安心' },
      { id: 'use', label: '想到以后真能用上', hint: '和想做的事连在一起' },
      { id: 'promise', label: '不想辜负谁的期待', hint: '被寄托推着往前' },
      { id: 'both', label: '既想学会也想考好', hint: '两者都有' },
      { id: 'unsure', label: '最近都不太想', hint: '先不强求答案' },
    ],
  },
  {
    key: 'stress',
    title: '计划被打乱时',
    question: '某天计划没完成，你更可能？（最多选两项）',
    options: [
      { id: 'strict', label: '对自己挺严厉', hint: '容易反复检讨' },
      { id: 'uncertain', label: '老想着别人怎么看', hint: '在意评价和比较' },
      { id: 'flexible', label: '换个方式接着来', hint: '允许状态有起伏' },
      { id: 'deep', label: '想重新安排整个框架', hint: '喜欢理顺底层逻辑' },
      { id: 'pause', label: '先放一放，缓过来再说', hint: '需要一段空白' },
      { id: 'ask', label: '找人说一说', hint: '聊过之后能松一点' },
    ],
  },
];

/** 选项 id → 给模型看的短标签，写成具体情境，不写成「XX 型」。 */
const LABELS: Record<string, string> = {
  visual: '记东西时更常画成图或思维导图',
  read: '记东西时更常写成文字再整理',
  audio: '记东西时更常读出声或听录音',
  kinesthetic: '记东西时更常边走边念或动手推演',
  teach: '记东西时更常讲给别人听',
  question: '记东西时更常先做题再回头补',
  cognitive: '紧张时脑子里反复担心结果',
  body: '紧张时先出现心慌或睡不好',
  avoid: '紧张时容易拖着不碰',
  compare: '紧张时容易去看别人进度',
  anxiety_both: '紧张时认知和身体反应都有',
  anxiety_unsure: '暂时说不清紧张时的表现',
  mastery: '动力更多来自真正学会',
  performance: '动力更多来自胜过他人或证明自己',
  use: '动力来自想到以后真能用上',
  promise: '动力来自不想辜负谁的期待',
  motivation_both: '既想学会也想考好',
  motivation_unsure: '最近都不太想学',
  strict: '计划没完成时容易对自己严厉',
  uncertain: '容易被他人评价和比较影响',
  flexible: '能允许状态波动、换方式继续',
  deep: '更愿意重搭框架与深想',
  pause: '计划乱了会先放一放缓一缓',
  ask: '计划乱了更想找人说一说',
};

/** 把用户的多选转成给模型看的短句；两个 both/unsure 用 key 区分。 */
export function clueLabels(answers: JournalClueAnswers): string[] {
  const labels: string[] = [];
  CLUE_GROUPS.forEach((group) => {
    const ids = answers[group.key] ?? [];
    ids.forEach((id) => {
      if (group.key === 'anxiety' && (id === 'both' || id === 'unsure')) {
        labels.push(LABELS[`anxiety_${id}`] ?? id);
      } else if (group.key === 'motivation' && (id === 'both' || id === 'unsure')) {
        labels.push(LABELS[`motivation_${id}`] ?? id);
      } else {
        labels.push(LABELS[id] ?? id);
      }
    });
  });
  return labels;
}

/** 把选项 id 换成完整情境句：传给模型的是「你做了什么」，不是抽象标签。 */
export function clueScenes(answers: JournalClueAnswers): string[] {
  const scenes: string[] = [];
  CLUE_GROUPS.forEach((group) => {
    (answers[group.key] ?? []).forEach((id) => {
      const option = group.options.find((item) => item.id === id);
      if (option) scenes.push(`${group.question.replace('（最多选两项）', '')}：${option.label}（${option.hint}）`);
    });
  });
  return scenes;
}

const has = (answers: JournalClueAnswers, key: keyof JournalClueAnswers, id: string) =>
  (answers[key] ?? []).includes(id);

/** 没接模型时的线索句：把选到的做法和卡点连起来读，不拼画像、不套模板。 */
export function localClueLine(answers: JournalClueAnswers): string {
  const how: string[] = [];
  if (has(answers, 'channel', 'visual')) how.push('先看见结构再往里填');
  if (has(answers, 'channel', 'audio')) how.push('读出声让耳朵帮你记');
  if (has(answers, 'channel', 'teach')) how.push('讲一遍才算认下来');
  if (has(answers, 'channel', 'question')) how.push('先做题，在题目里认出缺口');
  if (has(answers, 'channel', 'kinesthetic')) how.push('边动边念更坐得住');
  if (has(answers, 'channel', 'read')) how.push('写下来整理才算过脑子');

  const stuck: string[] = [];
  if (has(answers, 'anxiety', 'body') || has(answers, 'anxiety', 'both')) stuck.push('紧张先落在身体上');
  if (has(answers, 'anxiety', 'cognitive')) stuck.push('念头一多就停不下来');
  if (has(answers, 'anxiety', 'avoid')) stuck.push('想先躲开一会儿');
  if (has(answers, 'anxiety', 'compare')) stuck.push('一和别人比就慌');
  if (has(answers, 'motivation', 'performance')) stuck.push('容易盯着排名');
  if (has(answers, 'motivation', 'mastery')) stuck.push('更在意有没有真的弄懂');
  if (has(answers, 'stress', 'strict')) stuck.push('计划没完成会反复检讨');
  if (has(answers, 'stress', 'pause')) stuck.push('需要缓一缓才接得上');

  if (!how.length && !stuck.length) {
    return '先把选到的这些当线索，用一周看看准不准。线索不是定论，也不定义你能不能考好。';
  }
  const first = how.length
    ? `你选到的做法里，${how.slice(0, 2).map((s) => `「${s}」`).join('和')}其实是一回事：都在把东西变成自己抓得住的形状。`
    : '你还没选具体的学法，先按你留意的卡点说起。';
  const second = stuck.length
    ? `而${stuck.slice(0, 2).join('、')}的时候，多半不是不够用力，是节奏被打断了。`
    : '暂时没看出明显的卡点，先照自己顺手的方式走就好。';
  return `${first}${second}先用一周看看这个猜想准不准，不合适随时回来改。`;
}

/** 本地用法：按选到的线索给学习做法，每条带一点「为什么」，不套「可以……」模板。 */
export function localUsageGuide(answers: JournalClueAnswers): string {
  const lines: string[] = [];
  if (has(answers, 'channel', 'visual')) lines.push('既然更靠先看见结构，复习时先把一节的框架画出来再补细节，比逐句抄省劲。');
  if (has(answers, 'channel', 'read')) lines.push('落笔才算过脑子的话，把零散的念头先写成几行，再看哪句其实重复了。');
  if (has(answers, 'channel', 'audio')) lines.push('读出声更记得住，就把最卡的那段念一遍，卡住的地方往往正是没理顺的地方。');
  if (has(answers, 'channel', 'kinesthetic')) lines.push('边动边念坐得住，可以走着把一段讲给自己听，不必硬坐在桌前。');
  if (has(answers, 'channel', 'teach')) lines.push('讲顺了才算认，就找一段试着讲一遍，讲不下去的那句先记下来。');
  if (has(answers, 'channel', 'question')) lines.push('先做题更容易认出缺口，可以只做两道，再回头补没读懂的那一处。');

  if (has(answers, 'anxiety', 'body') || has(answers, 'anxiety', 'both')) {
    lines.push('紧张先落在身体上时，先把呼气放长一点，再回到眼前这一道题，不用急着补完整章。');
  } else if (has(answers, 'anxiety', 'cognitive')) {
    lines.push('念头一多停不下来时，先写下来只处理最上面那一件，比在脑子里打转轻。');
  } else if (has(answers, 'anxiety', 'avoid')) {
    lines.push('想躲开一会儿也是信号，把任务切到最小的一步，先做两分钟就算数。');
  } else if (has(answers, 'anxiety', 'compare')) {
    lines.push('一比就慌，把视线挪回自己正在做的这一页，先记一件今天弄懂的。');
  }

  if (has(answers, 'motivation', 'performance')) lines.push('在意外界进度的话，用「今天弄懂了什么」替掉进度条，会稳一些。');
  else if (has(answers, 'motivation', 'mastery')) lines.push('动力来自真的弄懂，就回到内容本身，不必靠完成量证明自己。');
  else if (has(answers, 'motivation', 'use')) lines.push('想到以后能用上才有劲，顺手写一句它将来用在哪，再回到眼前。');

  if (has(answers, 'stress', 'strict')) lines.push('计划没完成时，把任务再放轻一点，比反复检讨更容易接上。');
  else if (has(answers, 'stress', 'pause')) lines.push('需要缓一缓就先空一格，缓过来再捡，空着不算掉队。');
  else if (has(answers, 'stress', 'uncertain')) lines.push('被比较搅乱时，先回到自己的节奏，别人的时间表不用来校准你。');

  if (!lines.length) return '还没选到线索，先按自己顺手的方式学就好；选几组之后，这里会跟着变。';
  lines.push('这些都是从你选的线索里来的，试一周，不合适就回来改。');
  return lines.slice(0, 5).join('\n');
}

/** 线索页的观察信号：把「发现线索 → 短期观察 → 调整」做实，不评测。 */
export function clueWatchSignals(answers: JournalClueAnswers): string[] {
  const signals: string[] = [];
  if ((answers.channel ?? []).length) {
    signals.push('这一周留意：用这种方式时，哪一次记得最牢？');
  }
  if ((answers.anxiety ?? []).length) {
    signals.push('紧张时留意：身体先动，还是念头先转？只记一次就够。');
  }
  if ((answers.motivation ?? []).length) {
    signals.push('学完留意：哪一刻你愿意继续，是哪一句带来的？');
  }
  if ((answers.stress ?? []).length) {
    signals.push('计划乱了留意：你更需要放轻，还是先缓一缓？');
  }
  return signals.slice(0, 2);
}

/** 本地脚印：直接列出事实，不评价、不打分。 */
export function localFootprint(facts: string[]): string {
  if (!facts.length) return '这一段还没有留下看得见的痕迹。空着也没关系，不需要补。';
  const shown = facts.slice(-4);
  return `${shown.join('；')}。这些都是你自己留下的，不用打分。`;
}

/** 长跨度的本地视角：只说留下了多少痕迹，不评价趋势好坏。 */
export function localLongView(facts: string[]): string {
  if (!facts.length) return '这一段还没有留下看得见的痕迹。空着也没关系，不需要补。';
  const echoes = facts.filter((line) => line.startsWith('写下的话')).length;
  const plans = facts.length - echoes;
  return `这一段你留下了 ${plans} 件安排、${echoes} 句自己的话。反复出现的那些，就是你这一段真正放在心上的。`;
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
  week: '想看这一周怎么走过来的，去「山间小路」里的回顾，这里不重复。',
  month: '这一个月里，什么反复出现？',
  year: '这一年里，什么一直留在心上？',
};

/** 锚点拆解的本地版：给两三条可回看的具体指向，不拆成打卡、不评价。 */
export function localAnchorInsight(text: string): string[] {
  const core = text.trim().slice(0, 40);
  return [
    `你写下的是「${core}」，先把它留着，不用急着变成目标。`,
    '低落时回到这一句，先看清它在说什么，再决定今天做哪一件。',
    '它不需要打卡或计分，想改的时候随时可以改。',
  ];
}
