export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type WeatherKind = 'mist' | 'rain' | 'breeze' | 'clear';

/** 用户自己给这条回音标的当下状态；不是 AI 分析，也不打分。 */
export type MoodKind =
  | 'anxious'
  | 'tired'
  | 'calm'
  | 'good'
  | 'light'
  | 'proud';

/** 旧回音被自己回访时补记的一句话；旧原话不删、不覆盖，只往后追加。 */
export interface EchoBackNote {
  text: string;
  at: number;
}

export interface Echo {
  id: string;
  text: string;
  createdAt: number;
  tag?: string;
  link?: string;
  linkNote?: string;
  mirror?: boolean;
  archived?: boolean;
  /** 用户主动置顶，最多 3 条；仅用户自己可取消。 */
  pinned?: boolean;
  /** 由「放进水里」写下的回音：只标来源类型，绝不携带石子原文。 */
  fromStone?: boolean;
  /** 由「为什么出发」的 AI 拆解存入的回音：只标来源，不冒充用户原话。 */
  fromJournal?: boolean;
  /** 用户自己标的当下状态，用于很小的情绪色点；可不标。 */
  mood?: MoodKind;
  /** 这条旧回音被自己回访过：仅作「后来又聊过」标记，不改写原话。 */
  chattedBack?: boolean;
  /** 回访时补记的话，按时间追加；旧内容原样保留。 */
  backNotes?: EchoBackNote[];
}

/** 溪边的石子：别人说过的话，暂放溪滩，由用户决定怎么对待。 */
export type StoneType = 'method' | 'touch';

export interface Stone {
  id: string;
  /** 摘录原文，不限字数，但只摘真正让你停下的那段、不整篇搬运。 */
  text: string;
  /** text 用的是原话还是整理版；缺省按原话处理，兼容旧数据。 */
  textFrom?: 'original' | 'summary';
  /** 整理版的来源：知乎直答 or 本地提纯；仅 textFrom === 'summary' 时有意义。 */
  summaryFrom?: 'zhida' | 'local';
  /** 来源（知乎 / 书名 / 作者 / 帖子），无来源不收。 */
  source: string;
  /** 由用户点选，AI 不预判。 */
  type: StoneType;
  /** 用户自己写的批注，可空。 */
  my_note?: string;
  /** 用户自建标签，可空。 */
  tags?: string[];
  /** 方法类石子：直答拆出的、可垫到路上的小动作，可空；用户确认后带入计划草稿。 */
  steps?: string[];
  saved_at: number;
  /** 手动拖拽调序用，越大越靠前；缺省按 saved_at 倒序。 */
  order?: number;
}

export type PlanLevel = 'year' | 'month' | 'week' | 'day';

export type PlanStatus = 'planned' | 'doing' | 'rest' | 'later' | 'let_go';

export interface PlanItem {
  plan_id: string;
  level: PlanLevel;
  start_date: string;
  end_date: string;
  direction: string;
  arrangement: string;
  enough_point?: string;
  planned_minutes: number;
  actual_minutes: number;
  status: PlanStatus;
  is_buffer: boolean;
  /** 先放一放，收进口袋；不计入容量，也不出现在导出里。 */
  pocket?: boolean;
  note?: string;
}

export interface Plan {
  goal: string;
  horizon: string;
  dailyMinutes: number;
  rhythm: string;
  createdAt: number;
  weekStart: string;
  items: PlanItem[];
}

export type ChatRole = 'assistant' | 'user';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  time: number;
  weather?: { kind: WeatherKind; text: string };
  quiet?: boolean;
}

export interface EchoOffer {
  id: string;
  text: string;
  at: number;
  mirror?: boolean;
  silent?: boolean;
  sourceMessageId: string;
}

export interface MirrorInvite {
  id: string;
  sourceMessageId: string;
}

export type MirrorStage = 'idle' | 'writing' | 'done';

export interface ToastState {
  id: number;
  text: string;
  hint?: string;
}

/**
 * 山谷手账：通用备考觉察线索与积极情绪来源。
 * 只存用户自己选的线索、自己写的锚点，以及 AI 据此生成的说法；
 * 线索是参考不是定论，全部可随时修改或清空。
 */
export interface JournalClueAnswers {
  /** 接收通道：视觉 / 阅读书写 / 听觉 / 动觉等，最多选两项 */
  channel?: string[];
  /** 焦虑主要表现：认知 / 躯体等，最多选两项 */
  anxiety?: string[];
  /** 动力来源：掌握目标 / 表现目标等，最多选两项 */
  motivation?: string[];
  /** 面对压力与计划的方式，最多选两项 */
  stress?: string[];
}

/** 每条生成结果的来源，供「AI 真的参与了吗」可见；改动线索会清空对应来源。 */
export type JournalSource = 'model' | 'local';

export interface JournalState {
  clues: JournalClueAnswers;
  /** 「我怎么学」：把线索写成一句参考说法 */
  clueText: string | null;
  /** 「我的用法」：线索 + 价值锚点拼成的个人用法 */
  usageText: string | null;
  /** 「为什么出发」：用户原话、压缩句与 AI 拆出的价值锚点 */
  anchor: string | null;
  anchorText: string | null;
  anchorInsight: string[] | null;
  /** 「走过的脚印」：日 / 周 / 月 / 年四级的事实回顾 */
  footprint: Partial<Record<PlanLevel, string>>;
  /** 「使用说明」：贴合当下的一句提醒 */
  boundaryText: string | null;
  /** 各页最近一次生成走的是模型还是本地，key 为页 id / 时间尺度。 */
  sources: Partial<Record<string, JournalSource>>;
}
