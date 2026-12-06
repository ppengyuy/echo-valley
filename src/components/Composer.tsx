import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { COPY } from '../copy';
import type { MirrorStage, Stone } from '../types';
import { pickSimilar } from '../agent/recall';
import { llmConfigured, recentlyRateLimited, tidyFragment } from '../agent/llm';

interface ComposerProps {
  onSend: (text: string, silent: boolean) => void;
  onExitMirror: () => void;
  mirrorStage: MirrorStage;
  showQuick: boolean;
  disabled?: boolean;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  quiet?: boolean;
  quietPanelOpen?: boolean;
  onToggleQuiet?: () => void;
  /** 是否允许模型参考用户自己保存过的回音。 */
  rememberMe?: boolean;
  onToggleRemember?: () => void;
  /** 「再问一次」：把某条旧消息填回输入框。nonce 变化才触发，连点同一条也生效。 */
  reuse?: { text: string; nonce: number } | null;
  /** 溪滩上的石子：用户正在打的这句话和某颗对得上时，轻声递一下。 */
  stones?: Stone[];
  onOpenStone?: (id: string) => void;
}

/** 入口图标：闭着眼的刘看山，呼应「今天不用说话」。 */
function QuietFoxIcon() {
  return (
    <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M10 19 9 8l9 5M38 19l1-11-9 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M24 41c-9 0-15-6-15-15V17c0-3 2-5 5-5h20c3 0 5 2 5 5v9c0 9-6 15-15 15Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M15 23c2 2 5 2 7 0M26 23c2 2 5 2 7 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M22 30c1.2 1 2.8 1 4 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Composer({
  onSend,
  onExitMirror,
  mirrorStage,
  showQuick,
  disabled,
  inputRef,
  quiet = false,
  quietPanelOpen = false,
  onToggleQuiet,
  rememberMe = false,
  onToggleRemember,
  reuse = null,
  stones = [],
  onOpenStone,
}: ComposerProps) {
  const [text, setText] = useState('');
  const [silent, setSilent] = useState(false);
  const [tidying, setTidying] = useState(false);
  const [tidyNote, setTidyNote] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [imageNote, setImageNote] = useState('');
  const recognitionRef = useRef<any>(null);
  const tidyTimer = useRef(0);
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? fallbackRef;

  // 旧消息回填：内容进输入框、光标落在末尾，并把高度撑开（长句不至于只露一行）。
  useEffect(() => {
    if (!reuse) return;
    setText(reuse.text);
    const frame = window.requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reuse?.nonce]);

  // 卸载时停掉还在听的语音识别：否则切走页面，麦克风还开着。
  useEffect(
    () => () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      try {
        recognition?.abort?.();
      } catch {
        // 浏览器不支持 abort 或已结束，忽略。
      }
    },
    [],
  );

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    onSend(value, silent);
    setText('');
    setSilent(false);
    if (ref.current) ref.current.style.height = 'auto';
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const resize = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  const placeholder =
    mirrorStage === 'writing' ? '写一句给此刻的自己……' : COPY.composePlaceholder;

  const trimmedText = text.trim();

  /** 正在打的这句和溪滩上某颗石子对得上：只递一颗，递错了比不递更烦人。 */
  const matchedStone = useMemo(() => {
    if (!stones.length || trimmedText.length < 8) return null;
    return pickSimilar(trimmedText, stones, (stone) => stone.text, 1, 0.2)[0] ?? null;
  }, [stones, trimmedText]);

  /** 一份碎念写得够长了，才给「捋一下」；短句本来就不需要整理。 */
  const canTidy = trimmedText.length >= 60 && mirrorStage !== 'writing' && !disabled;

  const runTidy = async () => {    if (tidying) return;
    setTidying(true);
    setTidyNote('');
    const tidied = llmConfigured() && !recentlyRateLimited()
      ? await tidyFragment(trimmedText).catch(() => null)
      : null;
    setTidying(false);
    if (!tidied) {
      setTidyNote(
        recentlyRateLimited()
          ? '知乎直答这会儿排到限流了，原话先留着，过一会儿再捋。'
          : '这会儿没接上模型，原话先留着，直接发也行。',
      );
    } else {
      setText(tidied);
      setTidyNote('捋成几句了，看看是不是你想说的；发出去才会存成回音。');
      window.requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
      });
    }
    if (tidyTimer.current) window.clearTimeout(tidyTimer.current);
    tidyTimer.current = window.setTimeout(() => setTidyNote(''), 6000);
  };

  /** 语音只在浏览器里转成文字，转完就丢掉音频；不用也可以，键盘照样在。 */
  const SpeechCtor =
    typeof window !== 'undefined'
      ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
      : null;
  const speechSupported = Boolean(SpeechCtor) && mirrorStage !== 'writing' && !disabled;

  const toggleVoice = () => {
    if (!SpeechCtor) return;
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const recognition = new SpeechCtor();
    recognition.lang = 'zh-CN';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event: any) => {
      const said = Array.from(event.results)
        .map((item: any) => item[0]?.transcript ?? '')
        .join('')
        .trim();
      if (!said) return;
      setText((prev) => (prev ? `${prev}${said}` : said));
      setVoiceNote('听写完了，看看有没有听错；发出去才会存成回音。');
      window.setTimeout(() => setVoiceNote(''), 6000);
    };
    recognition.onerror = () => {
      setVoiceNote('这次没听清，可以再按一次，或者直接打字。');
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    setVoiceNote('在听，说完点一下停下。');
    recognition.start();
  };

  /** 截图只说感受：山谷不看题目内容，也不解题。 */
  const readImageNote = () => {
    setImageNote('看到这张图了。先把题目放一边，说说你此刻的感觉就好——山谷不解题，也不去看图里的内容。');
  };

  return (
    <div className={`composer ${silent ? 'silent-on' : ''}`}>
      {showQuick ? (
        <div className="quick-row">
          <span className="quick-label">如果不知道从哪一句开始</span>
          <div className="quick-chips">
            {COPY.quick.map((item) => (
              <button
                key={item}
                type="button"
                className="chip"
                onClick={() => onSend(item, false)}
                disabled={disabled}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="composer-topline">
        <div className="composer-topline-left">
          <label className="silent-toggle">
            <input
              type="checkbox"
              checked={silent}
              onChange={(event) => setSilent(event.target.checked)}
              disabled={mirrorStage === 'writing' || quiet}
            />
            <span>{COPY.silentToggle}</span>
          </label>
          {onToggleQuiet ? (
            <button
              type="button"
              className={`quiet-chip ${quietPanelOpen ? 'is-on' : ''} ${quiet ? 'is-quiet' : ''}`}
              aria-expanded={quietPanelOpen}
              aria-label={`${COPY.quietEntry}：${COPY.quietEntrySub}`}
              title={COPY.quietEntrySub}
              onClick={onToggleQuiet}
              disabled={mirrorStage === 'writing'}
            >
              <span className="quiet-chip-icon" aria-hidden="true">
                <QuietFoxIcon />
              </span>
              <span>{COPY.quietEntry}</span>
            </button>
          ) : null}
          {onToggleRemember && !quiet ? (
            <label
              className={`remember-toggle ${rememberMe ? 'is-on' : ''}`}
              title={COPY.memory.hint}
            >
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={onToggleRemember}
                disabled={mirrorStage === 'writing'}
              />
              <span>{COPY.memory.toggle}</span>
            </label>
          ) : null}
          {speechSupported ? (
            <button
              type="button"
              className={`voice-chip ${listening ? 'is-on' : ''}`}
              onClick={toggleVoice}
              aria-pressed={listening}
              title="按住说话不如按一下：在浏览器里转成文字，转完就不留音频"
            >
              <span className="voice-chip-dot" aria-hidden="true" />
              {listening ? '在听，点一下停' : '用说的'}
            </button>
          ) : null}
        </div>
        {silent ? (
          <span className="composer-hint">{COPY.silentHint}</span>
        ) : mirrorStage !== 'writing' ? (
          <span className="composer-hint">
            <span className="hint-desktop">Enter 说给刘看山，Shift + Enter 换行</span>
            <span className="hint-mobile">写完点右边的 ↑ 发送</span>
          </span>
        ) : null}
      </div>

      <div className="composer-box">
        <textarea
          ref={ref}
          value={text}
          rows={1}
          enterKeyHint="send"
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(event) => {
            setText(event.target.value);
            resize();
          }}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const hasImage = Array.from(event.clipboardData?.items ?? []).some((item) =>
              item.type.startsWith('image/'),
            );
            if (!hasImage) return;
            // 图片不读、不上传：只接住「看到卷子那一瞬间的感受」。
            event.preventDefault();
            readImageNote();
          }}
          onFocus={() => {
            // 手机键盘弹出时，把输入框拉回可见区域，别被底栏盖住。
            const el = ref.current;
            if (!el || window.matchMedia('(min-width: 981px)').matches) return;
            window.setTimeout(() => el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 260);
          }}
          disabled={disabled}
        />
        <button
          type="button"
          className="send-button"
          onClick={submit}
          disabled={disabled || !text.trim()}
          aria-label={silent ? COPY.composeSend : COPY.composeSendTalk}
        >
          <span className="send-arrow" aria-hidden="true">
            ↑
          </span>
        </button>
      </div>

      {voiceNote || imageNote ? (
        <div className="composer-assist">
          {imageNote ? (
            <span className="assist-note">
              {imageNote}
              <button type="button" className="assist-dismiss" onClick={() => setImageNote('')}>
                知道了
              </button>
            </span>
          ) : null}
          {voiceNote ? <span className="assist-note">{voiceNote}</span> : null}
        </div>
      ) : null}

      {canTidy || tidyNote || matchedStone ? (
        <div className="composer-assist">
          {canTidy && !tidyNote ? (
            <button type="button" className="assist-tidy" onClick={() => void runTidy()} disabled={tidying}>
              {tidying ? '正在捋……' : '说乱了？帮我捋成几句'}
            </button>
          ) : null}
          {tidyNote ? <span className="assist-note">{tidyNote}</span> : null}
          {matchedStone && onOpenStone ? (
            <button
              type="button"
              className="assist-stone"
              onClick={() => onOpenStone(matchedStone.id)}
              title="溪滩上的一颗旧石子，点开看看；不用也可以"
            >
              <span className="assist-stone-dot" aria-hidden="true" />
              溪滩上那颗「{matchedStone.text.slice(0, 14)}
              {matchedStone.text.length > 14 ? '…' : ''}」，也许对得上
            </button>
          ) : null}
        </div>
      ) : null}

      {mirrorStage === 'writing' ? (
        <div className="composer-foot">
          <button type="button" className="text-button small" onClick={onExitMirror}>
            先不写了
          </button>
        </div>
      ) : null}
    </div>
  );
}
