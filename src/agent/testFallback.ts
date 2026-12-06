/**
 * 【仅本地测试用】知乎直答不通时的临时降级：改用 .env 里配置的 OpenAI 兼容模型（DeepSeek）。
 *
 * 红线：
 * - 只在 DEV 且 VITE_TEST_ZHIDA_FALLBACK==='true' 时激活；生产构建这两个条件都不成立，
 *   整段逻辑被 Vite 静态替换为 false 后 tree-shake 掉，不会进线上包。
 * - 正式版本行为不变：直答失败仍走本地引擎，不冒充「知乎直答整理」。
 * - 密钥只从 .env 读入内存后发给接口；不写入存储、不进源码、不进构建包、不回显。
 *
 * 演示结束后：删掉 .env 里的 VITE_TEST_ZHIDA_FALLBACK 和 VITE_LLM_* 即可，代码无需改。
 */

import { callRuntimeModel, setRuntimeConfig } from './runtimeModel';

interface WireMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** 测试降级是否开启：生产构建恒为 false。 */
export function testFallbackEnabled(): boolean {
  return (
    import.meta.env.DEV &&
    (import.meta.env.VITE_TEST_ZHIDA_FALLBACK as string | undefined) === 'true'
  );
}

let bootstrapped = false;

/** 把 .env 里的测试 Key 注入内存（只注入一次）；没填就返回 false。 */
function ensureTestConfig(): boolean {
  if (!testFallbackEnabled()) return false;
  if (bootstrapped) return true;
  bootstrapped = true;
  const key = (import.meta.env.VITE_LLM_API_KEY as string | undefined)?.trim();
  if (!key) return false;
  const model = (import.meta.env.VITE_LLM_MODEL as string | undefined)?.trim() || 'deepseek-chat';
  const base = (import.meta.env.VITE_LLM_BASE_URL as string | undefined)?.trim();
  // 复用设置里的内存配置通道；base 留空走默认 DeepSeek 地址。
  setRuntimeConfig(key, model, base || undefined);
  if (import.meta.env.DEV) {
    console.info('[回音谷·测试] 知乎直答降级已开启，临时使用 .env 里的模型 Key。');
  }
  return true;
}

/**
 * 直答失败后的临时重试。未开启或配置缺失时返回 null，由调用方回本地引擎。
 * 调用方需如实标注来源（此时内容是模型生成，不是知乎直答）。
 */
export async function tryTestFallback(messages: WireMessage[]): Promise<string | null> {
  if (!ensureTestConfig()) return null;
  const result = await callRuntimeModel(messages);
  return result.text ?? null;
}
