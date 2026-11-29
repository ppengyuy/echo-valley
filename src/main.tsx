import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ValleyProvider } from './store';
import './styles.css';

// 开发态的错误提示：外部浏览器里如果按钮点了没反应，至少能看到出错的原文。
// 正式构建不会出现这段。
if (import.meta.env.DEV) {
  const showNotice = (text: string) => {
    let el = document.getElementById('runtime-notice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'runtime-notice';
      el.setAttribute('role', 'status');
      el.style.cssText = [
        'position:fixed',
        'left:16px',
        'right:16px',
        'bottom:16px',
        'z-index:9999',
        'padding:10px 14px',
        'border:1px solid #c9d3c7',
        'border-radius:12px',
        'background:#f7faf4',
        'color:#4a5a4c',
        'font:12px/1.6 system-ui,sans-serif',
        'box-shadow:0 8px 30px rgba(0,0,0,.08)',
        'white-space:pre-wrap',
      ].join(';');
      document.body.appendChild(el);
    }
    el.textContent = `页面遇到一点问题：${text}\n刷新一下再试；如果反复出现，把这句话发给我。`;
  };

  window.addEventListener('error', (event) => showNotice(event.message || '未知错误'));
  window.addEventListener('unhandledrejection', (event) => {
    showNotice(String(event.reason ?? '未知错误'));
  });
}

/**
 * 手机端视口：微信 / QQ 这类内置浏览器里，100dvh 常按「没有地址栏时的高度」算，
 * 页面会比真正看得见的区域高一截，底部的输入框就被底栏压住了。
 * 这里把可见高度算成一个变量，CSS 直接用它，键盘弹出时也会跟着缩。
 *
 * iOS 的键盘另有一套逻辑：它不缩布局视口，只缩可视视口，同时把整页往上顶。
 * 所以这里多做两件事——把页面顶回去，并记一个 kb-open 供样式判断。
 */
const root = document.documentElement;
const isPhoneWidth = () => window.matchMedia('(max-width: 980px)').matches;

const applyViewportHeight = () => {
  const viewport = window.visualViewport;
  const height = Math.round(viewport?.height ?? window.innerHeight);
  root.style.setProperty('--app-vh', `${height}px`);

  const phone = isPhoneWidth();
  const keyboardOpen = phone && height < window.innerHeight - 120;
  root.classList.toggle('kb-open', keyboardOpen);

  if (phone && window.scrollY !== 0) window.scrollTo(0, 0);
};

applyViewportHeight();
window.addEventListener('resize', applyViewportHeight);
window.addEventListener('orientationchange', applyViewportHeight);
window.visualViewport?.addEventListener('resize', applyViewportHeight);
window.visualViewport?.addEventListener('scroll', applyViewportHeight);
// 键盘收起后高度会回来，再量一次，避免停在半截。
window.addEventListener('focusout', () => window.setTimeout(applyViewportHeight, 120));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ValleyProvider>
      <App />
    </ValleyProvider>
  </StrictMode>,
);
