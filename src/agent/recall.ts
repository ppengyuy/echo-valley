/**
 * 本地的「像不像同一件事」判断：只用字面重叠，不调模型、不上传。
 *
 * 用途只有两个：
 * 1. 对话前静默挑 1–2 条自己写过的旧回音，让回应能轻轻接上一句；
 * 2. 用户正在打的这句话，和溪滩上某颗石子对得上时，轻声递一下。
 *
 * 刻意不做语义模型：宁可漏掉，也不要让「山谷在揣测我」。
 */

const STOP = new Set([
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '就', '也', '都', '和', '跟',
  '不', '有', '会', '说', '这', '那', '很', '还', '要', '想', '把', '被', '给', '让',
  '而', '又', '再', '着', '过', '吧', '呢', '啊', '吗', '一', '个', '上', '下', '里',
]);

/** 按相邻两字切，去掉纯虚词的组合。 */
export function bigrams(text: string): string[] {
  const clean = text.replace(/[\s\p{P}\p{S}]/gu, '');
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    if (STOP.has(clean[i]) && STOP.has(clean[i + 1])) continue;
    out.add(clean.slice(i, i + 2));
  }
  return [...out];
}

/** 0–1 的粗相似度；分母取较短那句，避免长文天然占便宜。 */
export function similarity(a: string, b: string): number {
  const left = bigrams(a);
  if (!left.length) return 0;
  const pool = new Set(left);
  const right = bigrams(b);
  if (!right.length) return 0;
  let hit = 0;
  for (const gram of right) if (pool.has(gram)) hit += 1;
  return hit / Math.min(left.length, right.length);
}

/**
 * 从一堆条目里挑最像的几条。
 * `min` 故意定得不低：宁可一条都不提，也不要硬凑一句「你上次也说过」。
 */
export function pickSimilar<T>(
  query: string,
  items: T[],
  textOf: (item: T) => string,
  limit: number,
  min = 0.14,
): T[] {
  const q = query.trim();
  if (q.length < 6) return [];
  const scored = items
    .map((item) => ({ item, score: similarity(q, textOf(item)) }))
    .filter((entry) => entry.score >= min)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}
