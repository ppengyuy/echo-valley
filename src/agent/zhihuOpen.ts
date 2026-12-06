import type { MoodKind } from '../types';
import { localCandidates, type StoneCandidate } from '../data/stonePool';

/**
 * 「捡到一句话」的知乎数据通道。
 *
 * 三条路，按顺序退：
 * 1. 已用知乎账号授权过 → 读「我的收藏」，优先从自己已经认可过的话里挑；
 * 2. 没授权但开放平台可用 → 按当下情绪做一次知乎站内搜索，只取短句；
 * 3. 都没有 / 超时 / 报错 → 本地备着的句子池，核心流程不断。
 *
 * 安全边界：
 * - Access Secret 与 app_key 只在 Node 侧（`vite.config.ts` 的开发代理里），不进浏览器 bundle；
 * - OAuth access_token 只放 sessionStorage，关掉标签页就没了；
 * - 任何一条失败都不弹错误，只把来源标记改成本地。
 */

const OAUTH_APP_ID = (import.meta.env.VITE_ZHIHU_OAUTH_APP_ID as string | undefined)?.trim() || '';
const OAUTH_REDIRECT = (import.meta.env.VITE_ZHIHU_OAUTH_REDIRECT_URI as string | undefined)?.trim() || '';

const TOKEN_KEY = 'echo-valley:zhihu-oauth';
/** 单次请求超时：知乎不回话就当没有，不吊着界面。 */
const TIMEOUT = 6000;

export type CandidateSource = 'favorite' | 'search' | 'local';

export interface CandidateResult {
  items: StoneCandidate[];
  source: CandidateSource;
  /** 一句话说明这一批从哪来，界面上轻声标一下。 */
  notice: string;
  /** 接口是失败了才退回本地，还是不满足条件。 */
  degraded?: boolean;
}

/** OAuth 是否具备发起条件（App ID 与登记过的回调地址）。 */
export function oauthReady(): boolean {
  return Boolean(OAUTH_APP_ID && OAUTH_REDIRECT);
}

export function authorizeUrl(): string | null {
  if (!oauthReady()) return null;
  const params = new URLSearchParams({
    redirect_uri: OAUTH_REDIRECT,
    app_id: OAUTH_APP_ID,
    response_type: 'code',
  });
  return `https://openapi.zhihu.com/authorize?${params.toString()}`;
}

interface StoredToken {
  accessToken: string;
  expiresAt: number;
}

export function getZhihuToken(): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredToken;
    if (!parsed?.accessToken) return null;
    if (parsed.expiresAt && parsed.expiresAt < Date.now()) {
      sessionStorage.removeItem(TOKEN_KEY);
      return null;
    }
    return parsed.accessToken;
  } catch {
    return null;
  }
}

function saveZhihuToken(accessToken: string, expiresIn: number): void {
  try {
    sessionStorage.setItem(
      TOKEN_KEY,
      JSON.stringify({
        accessToken,
        expiresAt: expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0,
      } satisfies StoredToken),
    );
  } catch {
    // 存不进去就这次会话里用完即弃。
  }
}

export function clearZhihuToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // 忽略
  }
}

/** 回调页带回来的授权码换 token；换不到就当作没连过。 */
export async function exchangeAuthorizationCode(code: string): Promise<boolean> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}api/zhihu-oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return false;
    saveZhihuToken(data.access_token, Number(data.expires_in) || 3600);
    return true;
  } catch {
    return false;
  }
}

/**
 * 如果当前地址是 OAuth 回调（`?authorization_code=` 或 `?code=`），换 token 并把参数清掉。
 * 本地预览地址无法完成真实登录，这里只在部署到公网后才有意义。
 */
export async function consumeOAuthCallback(): Promise<boolean> {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('authorization_code') ?? url.searchParams.get('code');
    if (!code) return false;
    const ok = await exchangeAuthorizationCode(code);
    url.searchParams.delete('authorization_code');
    url.searchParams.delete('code');
    window.history.replaceState({}, '', url.toString());
    return ok;
  } catch {
    return false;
  }
}

/** 不同情绪档配的检索词：只用来找「说得平实」的内容，不找攻略和提分帖。 */
const MOOD_QUERY: Record<MoodKind, string> = {
  anxious: '焦虑 静不下来 慢慢来',
  tired: '备考 疲惫 休息',
  calm: '安静 独处 节奏',
  good: '状态还好 一天',
  light: '松弛 好心情',
  proud: '做成一件小事',
};

/** 推销、平台广告一类，直接不要。 */
const HARD_BLOCK = /(公众号|扫码|点赞|赞同|编辑于|发布于|著作权|转载|私信|广告|点击|购买|课程|资料包|网盘)/;
/** 提纲腔、教程腔、说教腔：这些不是「一句话」，是别人在教人做事。 */
const META_BLOCK = /(前[一二三四五六七八九十\d]+期|本期|上期|下期|这一期|文章|作者|编辑|评论区|数据|人均|统计|研究|综上|总结|首先|其次|第一|第二|第三|不妨|建议|应该|必须|一定要|赶紧|别再|不要|千万|务必|记得|试试|加油|上岸|提分|逆袭|试着|换个角度|这样做|好处是|目的|意味着|说明|代表|才会|才能|从而|进而|否则|方法|步骤|效率|计划|安排|习惯|目标|技巧|提升|觉得|认为|我个人)/;
const ASK_BLOCK = /[？?]|为什么|怎么|如何|是不是|要不要|能不能|吗$/;
/** 冒号、引号、编号、表情、日期：都是碎片，单拎出来不成立。 */
const FRAGMENT_BLOCK = /[：:“”"]|⭐|😂|^\d|^\s*[（(]?[一二三四五六七八九十][）)、]/;

/**
 * 给一句打分：越像「自己说自己的日子」越高，越像「对读者讲话」越低。
 * 只有 2 分以上的句子才有资格递出去，宁缺毋滥。
 */
function lineScore(line: string): number {
  let score = 0;
  if (/我|自己/.test(line)) score += 2;
  if (/(累|怕|慌|安静|慢慢|停下来|撑|松|紧|睡|呼吸|窗|路|日子|时间|心|空|等|坐|疲惫|焦虑|发呆|缓|夜|雨|风)/.test(line)) {
    score += 1;
  }
  if (/(你|您|我们|大家|人们|很多人|有些人)/.test(line)) score -= 2;
  return score;
}

function acceptable(line: string): boolean {
  if (line.length < 12 || line.length > 32) return false;
  if (HARD_BLOCK.test(line) || META_BLOCK.test(line) || ASK_BLOCK.test(line)) return false;
  if (FRAGMENT_BLOCK.test(line)) return false;
  if (/\d{4}[.\-/年]/.test(line)) return false;
  return lineScore(line) >= 2;
}

/** 从若干段摘要里挑句子：去重、按分数排，只给最好的那几句。 */
function pickLines(rawList: string[], count: number, used: Set<string>): string[] {
  const seen = new Set<string>();
  const candidates: Array<{ line: string; score: number }> = [];

  for (const raw of rawList) {
    raw
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .split(/[。！？!?；;\n]/)
      .map((line) => line.trim().replace(/^[，、,.：:“”"\s]+|[，、,.：:“”"\s]+$/g, ''))
      .forEach((line) => {
        if (seen.has(line) || used.has(line) || !acceptable(line)) return;
        seen.add(line);
        candidates.push({ line, score: lineScore(line) });
      });
  }

  candidates.sort((a, b) => b.score - a.score || a.line.length - b.line.length);
  const picked = candidates.slice(0, count).map((entry) => entry.line);
  picked.forEach((line) => used.add(line));
  return picked;
}

async function zhihuGet(path: string, token?: string): Promise<unknown | null> {
  try {
    const headers: Record<string, string> = {};
    if (token) headers['X-OAuth-Token'] = token;
    const response = await fetch(`${import.meta.env.BASE_URL}api/zhihu-open${path}`, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

interface ZhihuEnvelope<T> {
  Code?: number;
  Data?: T;
}

interface CollectionItem {
  Summary?: string;
  Title?: string;
}

/** 一层的句子不够三句时，用山谷备着的补齐；每句自己带来源，不混着标。 */
function fillWithLocal(
  lines: string[],
  from: 'favorite' | 'search',
  mood: MoodKind | null,
  count: number,
  used: string[],
): StoneCandidate[] {
  const items: StoneCandidate[] = lines.map((text, index) => ({
    id: `${from}-${index}-${Date.now()}`,
    text,
    from,
  }));
  if (items.length < count) {
    const extra = localCandidates(mood, count - items.length, [...used, ...lines]);
    for (const stone of extra) items.push({ ...stone, id: `${stone.id}-fill` });
  }
  return items;
}

/**
 * 取一批候选：收藏 → 站内搜索 → 本地。
 * `used` 里是已经给用户看过的句子，避免一批批翻来翻去都是同一句。
 */
export async function loadStoneCandidates(options: {
  mood: MoodKind | null;
  count?: number;
  used?: string[];
}): Promise<CandidateResult> {
  const count = options.count ?? 3;
  const usedList = options.used ?? [];
  const used = new Set(usedList);
  const mood = options.mood;
  let degraded = false;

  const token = getZhihuToken();
  if (token) {
    const data = (await zhihuGet('/api/v1/user/collections?Limit=20', token)) as
      | ZhihuEnvelope<{ Items?: CollectionItem[] }>
      | null;
    const items = data?.Data?.Items;
    if (Array.isArray(items) && items.length) {
      const lines = pickLines(
        items.map((item) => item.Summary ?? item.Title ?? ''),
        count,
        used,
      );
      if (lines.length) {
        const filled = fillWithLocal(lines, 'favorite', mood, count, usedList);
        const padded = filled.length > lines.length;
        return {
          items: filled,
          source: 'favorite',
          notice: padded
            ? '从你知乎收藏里挑了几句，不够的用山谷备着的补上。'
            : '从你知乎收藏里挑出来的，没有署谁的名字。',
        };
      }
    }
    degraded = true;
  }

  const query = MOOD_QUERY[mood ?? 'calm'];
  const searchData = (await zhihuGet(
    `/api/v1/content/zhihu_search?Query=${encodeURIComponent(query)}&Count=8`,
  )) as ZhihuEnvelope<{ Items?: CollectionItem[] }> | null;
  const searchItems = searchData?.Data?.Items;
  if (Array.isArray(searchItems) && searchItems.length) {
    const lines = pickLines(
      searchItems.map((item) => item.Summary ?? item.Title ?? ''),
      count,
      used,
    );
    if (lines.length) {
      const filled = fillWithLocal(lines, 'search', mood, count, usedList);
      const padded = filled.length > lines.length;
      return {
        items: filled,
        source: 'search',
        notice: padded
          ? '在知乎里找到几句，不够的用山谷备着的补上。'
          : '按你此刻的状态，在知乎里找的几句平实的话。',
      };
    }
    degraded = true;
  } else if (token) {
    degraded = true;
  }

  return {
    items: localCandidates(mood, count, usedList),
    source: 'local',
    notice: degraded ? '知乎这会儿没回话，先看山谷里备着的几句。' : '山谷里备着的几句，先收着。',
    degraded,
  };
}
