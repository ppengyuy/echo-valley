/**
 * 运行时模型通道：OpenAI 兼容接口。
 *
 * 【安全铁律】
 * 用户填的 Key 只放在**当前页面的 JS 内存**里，刷新 / 关闭页面立即消失。
 * 它绝不写入 localStorage / sessionStorage / IndexedDB / Cookie，也不进 URL、日志、源码。
 * 请求只作为 Authorization 头发给接口地址，不经过任何中间方。
 * 源码与构建包里不含任何真实密钥。
 */

/** 预设的常用模型：点一个即可，不用自己填模型名。 */
export interface PresetModel {
  id: string;
  label: string;
  note: string;
}

/** 使用度较高的对话模型，按「先够用 → 更强」排。 */
export const PRESET_MODELS: PresetModel[] = [
  { id: 'gpt-4o-mini', label: 'gpt-4o-mini', note: '够用又快，先试这个' },
  { id: 'gpt-4o', label: 'gpt-4o', note: '综合能力更强' },
  { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini', note: '较新，速度与质量兼顾' },
  { id: 'gpt-4.1', label: 'gpt-4.1', note: '较新，能力更强' },
];

export const DEFAULT_MODEL = PRESET_MODELS[0].id;

/** 默认接口地址：OpenAI 官方。接其他兼容服务时可在「高级」里改。 */
export const DEFAULT_BASE = 'https://api.openai.com/v1';

/** 接口地址只做基本校验：http(s) 绝对地址，不拼进日志，不回显密钥。 */
export function normalizeBaseUrl(input: string): string {
  let value = input.trim().replace(/\/+$/, '');
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) return '';
  try {
    const url = new URL(value);
    if (!url.hostname) return '';
    return value;
  } catch {
    return '';
  }
}

/** 把用户填的 Base URL 补成 chat/completions 路径；已含完整路径则原样用。 */
export function buildEndpoint(base: string): string {
  const clean = normalizeBaseUrl(base);
  if (!clean) return '';
  return /\/chat\/completions$/i.test(clean)
    ? clean
    : `${clean}/chat/completions`;
}

let runtimeKey = '';
let runtimeModel = DEFAULT_MODEL;
let runtimeBase = DEFAULT_BASE;

const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

/** useSyncExternalStore 用：稳定字符串，不含密钥、不含接口地址。 */
export function snapshot(): string {
  return runtimeKey ? `on:${runtimeModel}` : 'off';
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hasRuntimeKey(): boolean {
  return runtimeKey.length > 0;
}

export function getRuntimeModel(): string {
  return runtimeModel;
}

export function getRuntimeBase(): string {
  return runtimeBase;
}

/** 设置内存态配置，并通知界面重绘。base 留空则用默认地址。 */
export function setRuntimeConfig(key: string, model: string, base = DEFAULT_BASE): void {
  runtimeKey = key.trim();
  runtimeModel = model.trim() || DEFAULT_MODEL;
  runtimeBase = normalizeBaseUrl(base) || DEFAULT_BASE;
  notify();
}

/** 清空内存态配置。 */
export function clearRuntimeConfig(): void {
  runtimeKey = '';
  runtimeModel = DEFAULT_MODEL;
  runtimeBase = DEFAULT_BASE;
  notify();
}

type WireMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export interface CallResult {
  text: string | null;
  error?: string;
}

function readContent(data: unknown): string | null {
  const content = (data as { choices?: Array<{ message?: { content?: unknown } }> })
    ?.choices?.[0]?.message?.content;
  return typeof content === 'string' && content.trim() ? content.trim() : null;
}

async function postChat(
  endpoint: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<CallResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      let hint = '';
      try {
        const payload = (await response.json()) as { error?: { message?: string } };
        hint = payload.error?.message ? `：${payload.error.message}` : '';
      } catch {
        // 错误体解析失败，状态码足够定位。
      }
      if (import.meta.env.DEV) console.warn(`[回音谷] 模型 HTTP ${response.status}${hint}`);
      return { text: null, error: `HTTP ${response.status}${hint}` };
    }

    return { text: readContent(await response.json()), error: undefined };
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[回音谷] 模型请求异常', error);
    // 跨域被拦时 fetch 抛 TypeError，给一句能操作的提示；不回显任何 Key。
    const message = error instanceof TypeError
      ? '连接失败：地址不对，或该接口不允许浏览器直接访问（跨域）'
      : '连接失败或超时';
    return { text: null, error: message };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * 调一次当前接口。失败一律返回 null 文本，由调用方回退本地引擎。
 * 没有内存 Key 时不发请求。
 */
export async function callRuntimeModel(messages: WireMessage[]): Promise<CallResult> {
  if (!runtimeKey) return { text: null, error: '尚未配置密钥' };

  const endpoint = buildEndpoint(runtimeBase);
  if (!endpoint) return { text: null, error: '接口地址无效' };

  return postChat(
    endpoint,
    { Authorization: `Bearer ${runtimeKey}` },
    {
      model: runtimeModel,
      messages,
      stream: false,
      max_tokens: 512,
      temperature: 0.8,
    },
  );
}

/** 连通性测试参数。密钥只在本次调用的内存里，不写任何存储。 */
export interface RuntimeTestConfig {
  key: string;
  model: string;
  base?: string;
}

/** 连通性测试：只回传成功与否，绝不回显密钥。 */
export async function testRuntimeModel(config: RuntimeTestConfig): Promise<CallResult> {
  const value = config.key.trim();
  if (!value) return { text: null, error: '尚未配置密钥' };
  const chosen = config.model.trim() || DEFAULT_MODEL;

  const endpoint = buildEndpoint(config.base || DEFAULT_BASE);
  if (!endpoint) return { text: null, error: '接口地址无效，请填 http(s) 开头的地址' };

  return postChat(endpoint, { Authorization: `Bearer ${value}` }, {
    model: chosen,
    messages: [{ role: 'user', content: '只回复两个字：收到' }],
    stream: false,
    max_tokens: 24,
    temperature: 0.2,
  });
}
