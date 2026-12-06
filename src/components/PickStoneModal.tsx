import { useCallback, useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';
import type { Stone, StoneType } from '../types';
import { Modal } from './Modal';
import { QuoteSummary, type QuoteTextChoice } from './QuoteSummary';
import { generateMethodBreakdown, llmConfigured, recentlyRateLimited } from '../agent/llm';
import { pickSimilar } from '../agent/recall';
import { detectFallback } from '../data/fallbacks';

interface PickStoneModalProps {
  open: boolean;
  /** 从 AI 候选 / 对话带过来的预填文字，可空。 */
  presetText?: string;
  presetSource?: string;
  onClose: () => void;
  onPick: (stone: Omit<Stone, 'id' | 'saved_at'>) => void;
  /** 命中危机信号时，给一条去「安全与帮助」的门。 */
  onSafety?: () => void;
  /** 溪滩上已有的石子：只用来轻声提醒「已经有一颗很像的」，不阻止收下。 */
  stones?: Stone[];
}

/** 动作候选每批展示几条，超出分批翻页。 */
const BATCH_SIZE = 5;

/** 捡起一颗石子：用户自己填原文与来源、自己选类型；AI 不预判、不打分。 */
export function PickStoneModal({
  open,
  presetText = '',
  presetSource = '',
  onClose,
  onPick,
  onSafety,
  stones = [],
}: PickStoneModalProps) {
  const [text, setText] = useState('');
  const [source, setSource] = useState('');
  const [type, setType] = useState<StoneType | null>(null);
  const [note, setNote] = useState('');
  const [tags, setTags] = useState('');
  const [hint, setHint] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [stepLoading, setStepLoading] = useState(false);
  const [pickedStep, setPickedStep] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [textChoice, setTextChoice] = useState<QuoteTextChoice>('original');
  const [chosenText, setChosenText] = useState('');
  const [chosenFrom, setChosenFrom] = useState<'zhida' | 'local' | undefined>(undefined);
  const stepRequest = useRef(0);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const handleQuoteChoice = useCallback(
    (choice: QuoteTextChoice, chosen: string, from?: 'zhida' | 'local') => {
      setTextChoice(choice);
      setChosenText(chosen);
      setChosenFrom(from);
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    setText(presetText);
    setSource(presetSource);
    setType(null);
    setNote('');
    setTags('');
    setHint('');
    setSteps([]);
    setStepLoading(false);
    setPickedStep(null);
    setTextChoice('original');
    setChosenText(presetText.trim());
    setChosenFrom(undefined);
  }, [open, presetText, presetSource]);

  // 方法类石子：停顿一下后，让直答把这句经验拆成可垫到路上的小动作；取不到就回退用原文。
  const trimmed = text.trim();
  const ready = trimmed.length >= 8;

  const runBreakdown = useCallback(
    async (initial: boolean) => {
      if (type !== 'method' || !ready) return;
      if (!llmConfigured() || recentlyRateLimited()) return;
      const token = stepRequest.current + 1;
      stepRequest.current = token;
      setStepLoading(true);
      const result = await generateMethodBreakdown(trimmed).catch(() => null);
      if (stepRequest.current !== token) return;
      if (initial) {
        setSteps(result ?? []);
        setPickedStep(result?.[0] ?? null);
        setPage(0);
      } else {
        // 换一批：新拆出的动作并入候选池，去重后追加在后面。
        setSteps((prev) => [...prev, ...(result ?? [])].filter((v, i, arr) => arr.indexOf(v) === i));
      }
      setStepLoading(false);
    },
    [type, ready, trimmed],
  );

  useEffect(() => {
    setSteps([]);
    setPickedStep(null);
    setStepLoading(false);
    setPage(0);
    if (type !== 'method' || !ready) return;
    if (!llmConfigured() || recentlyRateLimited()) return;

    const timer = window.setTimeout(() => {
      void runBreakdown(true);
    }, 700);

    return () => window.clearTimeout(timer);
  }, [type, trimmed, ready, runBreakdown]);

  // 不限字数：输入框跟着内容长高，写多少都能一眼看全，不用在框里滚动。
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, open]);

  const pageCount = Math.max(1, Math.ceil(steps.length / BATCH_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const batchSteps = steps.slice(safePage * BATCH_SIZE, safePage * BATCH_SIZE + BATCH_SIZE);

  /** 溪滩上已经有一句很像的：只提醒，不拦。重复收下也是他的自由。 */
  const nearStone = trimmed.length >= 8
    ? pickSimilar(trimmed, stones, (stone) => stone.text, 1, 0.5)[0] ?? null
    : null;

  const pick = () => {
    const cleanText = text.trim();
    const cleanSource = source.trim();
    if (!cleanText) {
      setHint(COPY.stone.textRequired);
      return;
    }
    if (!cleanSource) {
      setHint(COPY.stone.sourceRequired);
      return;
    }
    if (!type) {
      setHint(COPY.stone.typeRequired);
      return;
    }
    // 双层拦截的第一层照旧：危机信号不当作「要留的话」收着，先请人看安全页。
    if (detectFallback(cleanText)?.level === 'crisis') {
      setHint(COPY.stone.crisisHint);
      return;
    }
    const tagList = tags
      .split(/[,，\s]+/)
      .map((tag) => tag.replace(/^#/, '').trim())
      .filter(Boolean)
      .slice(0, 4);
    // 用户选了「整理后的说法」就存总结版，否则存原话；危机拦截始终按原话判断。
    const finalText = textChoice === 'summary' && chosenText.trim() ? chosenText.trim() : cleanText;
    try {
      onPick({
        text: finalText,
        textFrom: textChoice === 'summary' && finalText !== cleanText ? 'summary' : 'original',
        summaryFrom:
          textChoice === 'summary' && finalText !== cleanText ? chosenFrom ?? 'local' : undefined,
        source: cleanSource,
        type,
        my_note: note.trim() || undefined,
        tags: tagList.length ? tagList : undefined,
        steps: type === 'method' && pickedStep ? [pickedStep] : undefined,
      });
    } catch (error) {
      setHint(COPY.stone.saveFailed);
      if (import.meta.env.DEV) console.warn('[回音谷] 石子保存失败', error);
    }
  };

  return (
    <Modal
      open={open}
      title={COPY.stone.pickTitle}
      onClose={onClose}
      label="pick-stone"
      footer={
        <>
          <span className="modal-foot-note">别人说过的话，不会变成你的回音或待办。</span>
          <button type="button" className="button primary" onClick={pick}>
            {COPY.stone.pickConfirm}
          </button>
        </>
      }
    >
      <div className="pick-stone-form">
        <label className="editor-field">
          <span>那句话</span>
          <textarea
            ref={textRef}
            className="editor-textarea pick-stone-textarea"
            value={text}
            rows={3}
            placeholder={COPY.stone.pickPlaceholder}
            aria-label={COPY.stone.pickPlaceholder}
            onChange={(event) => setText(event.target.value)}
          />
        </label>

        {/* 写完一句停一下，让知乎直答把这句整理成更清楚的说法；原话/总结版由用户选。 */}
        <QuoteSummary text={text} onChoice={handleQuoteChoice} />

        {nearStone ? (
          <p className="near-stone-note">
            溪滩上已经有一颗很像的：「{nearStone.text.slice(0, 18)}
            {nearStone.text.length > 18 ? '…' : ''}」。要收也可以，只是提醒你一声。
          </p>
        ) : null}

        <label className="editor-field">
          <span>来自哪里</span>
          <input
            className="editor-input"
            value={source}
            placeholder={COPY.stone.sourcePlaceholder}
            aria-label={COPY.stone.sourcePlaceholder}
            onChange={(event) => setSource(event.target.value)}
          />
        </label>

        <div className="editor-field">
          <span>{COPY.stone.typeTitle}</span>
          <div className="stone-type-choices">
            <button
              type="button"
              className={`stone-type-choice method ${type === 'method' ? 'is-on' : ''}`}
              aria-pressed={type === 'method'}
              onClick={() => {
                setType('method');
                setHint('');
              }}
            >
              <span className="stone-type-name">{COPY.stone.typeMethod}</span>
              <span className="stone-type-hint">{COPY.stone.typeMethodHint}</span>
            </button>
            <button
              type="button"
              className={`stone-type-choice touch ${type === 'touch' ? 'is-on' : ''}`}
              aria-pressed={type === 'touch'}
              onClick={() => {
                setType('touch');
                setHint('');
              }}
            >
              <span className="stone-type-name">{COPY.stone.typeTouch}</span>
              <span className="stone-type-hint">{COPY.stone.typeTouchHint}</span>
            </button>
          </div>
        </div>

        {type === 'method' && ready ? (
          <section className="method-breakdown" aria-live="polite">
            <p className="similar-lead">{COPY.stone.methodBreakdownLead}</p>
            {stepLoading && !steps.length ? (
              <p className="similar-loading">{COPY.stone.methodBreakdownLoading}</p>
            ) : steps.length ? (
              <>
                <ul className="similar-list">
                  {batchSteps.map((step) => (
                    <li key={step}>
                      <button
                        type="button"
                        className={`similar-card is-zhida step-choice ${
                          pickedStep === step ? 'is-on' : ''
                        }`}
                        aria-pressed={pickedStep === step}
                        onClick={() => setPickedStep(step)}
                      >
                        <p className="similar-text">{step}</p>
                      </button>
                    </li>
                  ))}
                </ul>
                {steps.length > BATCH_SIZE ? (
                  <div className="step-pager">
                    <button
                      type="button"
                      disabled={safePage === 0}
                      onClick={() => setPage(safePage - 1)}
                    >
                      {COPY.stone.methodBreakdownPrev}
                    </button>
                    <span className="step-pager-count">
                      {safePage + 1} / {pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= pageCount - 1}
                      onClick={() => setPage(safePage + 1)}
                    >
                      {COPY.stone.methodBreakdownNext}
                    </button>
                  </div>
                ) : null}
                <div className="step-actions">
                  <button
                    type="button"
                    className="step-regen"
                    disabled={stepLoading}
                    onClick={() => void runBreakdown(false)}
                  >
                    {COPY.stone.methodBreakdownRegen}
                  </button>
                </div>
                <p className="editor-hint">{COPY.stone.methodBreakdownHint}</p>
              </>
            ) : (
              <p className="similar-empty">{COPY.stone.methodBreakdownEmpty}</p>
            )}
          </section>
        ) : null}

        <label className="editor-field">
          <span>批注（可选）</span>
          <input
            className="editor-input"
            value={note}
            placeholder={COPY.stone.notePlaceholder}
            aria-label={COPY.stone.notePlaceholder}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <label className="editor-field">
          <span>标签（可选）</span>
          <input
            className="editor-input"
            value={tags}
            placeholder={COPY.stone.tagsPlaceholder}
            aria-label={COPY.stone.tagsPlaceholder}
            onChange={(event) => setTags(event.target.value)}
          />
        </label>

        {hint ? (
          <div className="stone-form-hint" role="alert">
            <p>{hint}</p>
            {hint === COPY.stone.crisisHint && onSafety ? (
              <button type="button" className="text-button small" onClick={onSafety}>
                {COPY.stone.crisisAction}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
