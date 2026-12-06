import type { MoodKind } from '../types';

/**
 * 「捡到一句话」的本地兜底池。
 *
 * 定位：用户还没连知乎、或知乎接口这会儿没回话时，山谷里备着的一些句子，
 * 让「捡一句先收着」这件事任何时候都做得成。
 *
 * 素材口径（和产品红线一致）：
 * - 不署名、不标成某位用户的原话、不附任何回答链接；
 * - 只写观察与允许，不劝、不承诺结果、不打鸡血；
 * - 不出现「加油 / 上岸 / 提分 / 逆袭 / 相信自己」；
 * - 每句都能单独成立，不需要上下文。
 */

export type CandidateFrom = 'favorite' | 'search' | 'local';

export interface StoneCandidate {
  id: string;
  text: string;
  /** 只到「你的收藏 / 站内搜到 / 山谷备着」，不指到具体人和链接。 */
  from: CandidateFrom;
}

const POOL: Record<MoodKind, string[]> = {
  anxious: [
    '事情多的时候，先只做眼前这十五分钟。',
    '心慌的时候先不急着想明白，把气吐长一点。',
    '越想一次解决，越容易卡在原地。',
    '慢一点不算掉队，只是把脚步放回自己身上。',
    '先把要做的事写在纸上，脑子就空出一块。',
    '今天只挑一件最要紧的，剩下的明天再说。',
    '紧绷的时候，先把肩膀放下来，再决定下一步。',
    '有些事做不完也没关系，它明天还在。',
  ],
  tired: [
    '累了就先睡，书不会因为今晚少看一页就跑掉。',
    '撑不住的时候，休息也是正经事。',
    '低电量的时候，只做最低限度的那一件。',
    '一天里留半小时什么都不干，也不算浪费。',
    '疲惫不是懒，是身体在提醒你停一下。',
    '今天能坐着就别站着，能少想就少想。',
    '慢下来的那几天，也仍然在往前走。',
    '不想说话就安静一会儿，没人会因此走开。',
  ],
  calm: [
    '平稳的日子不用特意找事做，让它这样就好。',
    '状态好的时候，把容易乱的地方先收拾一下。',
    '平静不是没情绪，是情绪来的时候你不慌。',
    '今天按原来的节奏走，就已经很好。',
    '把想做的事，排在精力最好的那一段。',
    '不着急的时候，反而看得清哪件事重要。',
    '留一点空白，日子才有地方呼吸。',
    '稳的时候，可以顺手记下今天为什么顺。',
  ],
  good: [
    '还好的一天，也值得被记下来一句。',
    '不用把好状态用满，留一点给明天。',
    '今天顺，就先享受这个顺，别急着找问题。',
    '心情不错的时候，做一件小事收个尾。',
    '好起来是慢慢来的，不用一下子全好。',
    '把今天做得顺的那一步记下来，下次还用它。',
    '状态普通也没关系，普通的日子占大多数。',
    '今天没崩，就是一件值得说的事。',
  ],
  light: [
    '轻快的时候可以多做一点，但别加满。',
    '心情好的时候，去走一段路，让身体也跟上。',
    '开心不用解释，也不用怕它待不久。',
    '顺势做点喜欢的小事，不必有用。',
    '轻的时候，把窗户打开一会儿。',
    '今天想笑就笑，不用先问值不值得。',
    '记住这个轻的感觉，它以后还会来。',
    '好心情也可以存一点，比如写一句话。',
  ],
  proud: [
    '做成一件小事，就承认它做成了。',
    '今天这一下是你自己走到的，可以高兴。',
    '有成就感的时候，别急着说这不算什么。',
    '把做成的那一步写下来，它是你的。',
    '一点点做成，也是一点点在变。',
    '值得夸自己的时候，就夸一句。',
    '这次顺利，说明你的方法有时候是对的。',
    '收下这份高兴，它不欠谁。',
  ],
};

/** 六档轮转，避免一直只看到同一档。 */
const MOOD_ORDER: MoodKind[] = ['anxious', 'tired', 'calm', 'good', 'light', 'proud'];

/**
 * 从本地池取一批候选。
 * @param mood 当前情绪档，优先从这一档取；没有就按轮转顺序铺开
 * @param count 一次给几句（产品上刻意少量）
 * @param used 已经看过的句子，尽量不重复
 */
export function localCandidates(
  mood: MoodKind | null,
  count = 3,
  used: string[] = [],
): StoneCandidate[] {
  const order = mood ? [mood, ...MOOD_ORDER.filter((item) => item !== mood)] : MOOD_ORDER;
  const picked: StoneCandidate[] = [];
  const seen = new Set(used);

  // 先分档轮流取，保证一小批里不全是同一档的句子。
  for (let depth = 0; depth < 8 && picked.length < count; depth += 1) {
    for (const key of order) {
      if (picked.length >= count) break;
      const line = POOL[key][depth];
      if (!line || seen.has(line)) continue;
      seen.add(line);
      picked.push({ id: `local-${key}-${depth}`, text: line, from: 'local' });
    }
  }

  // 全部都看过了就允许回头，从头铺一遍。
  if (!picked.length) {
    for (const key of order) {
      for (const line of POOL[key]) {
        if (picked.length >= count) break;
        if (used.includes(line)) continue;
        picked.push({ id: `local-${key}-reset-${picked.length}`, text: line, from: 'local' });
      }
    }
  }

  return picked;
}

export const LOCAL_POOL_SIZE = MOOD_ORDER.reduce((sum, key) => sum + POOL[key].length, 0);
