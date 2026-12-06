/**
 * 练习里的轻声引导：只在本机念提示，不录、不上传、不留音频。
 *
 * 用的是浏览器自带的语音合成；没有这个能力时按钮直接不出现，
 * 页面上原有的文字提示照旧，不影响练习。
 */

let enabled = false;
const listeners = new Set<(value: boolean) => void>();

export function guideAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function guideEnabled(): boolean {
  return enabled;
}

export function setGuideEnabled(value: boolean): void {
  enabled = value;
  if (!value && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  listeners.forEach((listener) => listener(value));
}

export function subscribeGuide(listener: (value: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 念一句提示；关闭时什么都不做。同一时刻只念一句，新的覆盖旧的。 */
export function speakGuide(text: string): void {
  if (!enabled || !guideAvailable() || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    utterance.rate = 0.88;
    utterance.pitch = 1;
    utterance.volume = 0.75;
    window.speechSynthesis.speak(utterance);
  } catch {
    // 念不出来就算了，文字提示还在。
  }
}
