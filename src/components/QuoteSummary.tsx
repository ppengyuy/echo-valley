import { useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';
import { generateQuoteSummary, type QuoteSummaryResult } from '../agent/llm';

export type QuoteTextChoice = 'original' | 'summary';

interface QuoteSummaryProps {
  /** 用户当前贴进来的那句话。 */
  text: string;
  /** 把用户当前选的版本、对应文本与整理来源告诉父组件；summary 不可用时只会给 'original'。 */
  onChoice: (choice: QuoteTextChoice, text: string, from?: 'zhida' | 'local') => void;
}

/**
 * 「原话总结」：用户贴进一句话后，停一下把它压成一句更清楚的说法。
 *
 * 优先用知乎直答，失败或没接上时退回本地提纯；两种都明确标注来源，
 * 都不是具体用户原话。不替用户做决定——原话与总结版并排，由用户点选收哪句进溪滩。
 */
export function QuoteSummary({ text, onChoice }: QuoteSummaryProps) {
  const trimmed = text.trim();
  const ready = trimmed.length >= 8;
  const [summary, setSummary] = useState<QuoteSummaryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [choice, setChoice] = useState<QuoteTextChoice>('original');
  const request = useRef(0);

  useEffect(() => {
    // 原句一改，旧的总结不再对应，回到原话并重新请求。
    setSummary(null);
    setChoice('original');
    onChoice('original', trimmed, undefined);
    setLoading(false);
    if (!ready) return;

    const token = request.current + 1;
    request.current = token;

    const timer = window.setTimeout(async () => {
      setLoading(true);
      const result = await generateQuoteSummary(trimmed).catch(() => null);
      if (request.current !== token) return;
      setSummary(result);
      setLoading(false);
    }, 700);

    return () => window.clearTimeout(timer);
  }, [trimmed, ready, onChoice]);

  const choose = (next: QuoteTextChoice) => {
    setChoice(next);
    onChoice(next, next === 'summary' && summary ? summary.text : trimmed, summary?.from);
  };

  if (!ready) return null;

  return (
    <section className="quote-summary" aria-live="polite">
      <p className="similar-lead">
        {summary
          ? summary.from === 'local'
            ? COPY.stone.summaryLocalLead
            : COPY.stone.summaryZhidaLead
          : COPY.stone.summaryLeadIdle}
      </p>

      {loading && !summary ? (
        <p className="similar-loading">{COPY.stone.summaryLoading}</p>
      ) : null}

      <p className="quote-summary-choose">{COPY.stone.summaryChooseLead}</p>
      <div className="quote-summary-choices">
        <button
          type="button"
          className={`quote-summary-card ${choice === 'original' ? 'is-on' : ''}`}
          aria-pressed={choice === 'original'}
          onClick={() => choose('original')}
        >
          <span className="quote-summary-tag">{COPY.stone.summaryOriginalLabel}</span>
          <span className="quote-summary-text">{trimmed}</span>
        </button>
        {summary ? (
          <button
            type="button"
            className={`quote-summary-card is-summary ${choice === 'summary' ? 'is-on' : ''}`}
            aria-pressed={choice === 'summary'}
            onClick={() => choose('summary')}
          >
            <span className="quote-summary-tag">
              {summary.from === 'local'
                ? COPY.stone.summaryLocalLabel
                : COPY.stone.summarySummaryLabel}
            </span>
            <span className="quote-summary-text">{summary.text}</span>
          </button>
        ) : (
          <p className="similar-empty">{COPY.stone.summaryEmpty}</p>
        )}
      </div>
    </section>
  );
}
