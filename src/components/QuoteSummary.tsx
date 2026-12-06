import { useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';
import { generateQuoteSummary, llmConfigured, recentlyRateLimited } from '../agent/llm';

export type QuoteTextChoice = 'original' | 'summary';

interface QuoteSummaryProps {
  /** 用户当前贴进来的那句话。 */
  text: string;
  /** 把用户当前选的版本与对应文本告诉父组件；summary 不可用时只会给 'original'。 */
  onChoice: (choice: QuoteTextChoice, text: string) => void;
}

/**
 * 「原话总结」：用户贴进一句话后，停一下让知乎直答把它压成一句更清楚的说法。
 *
 * 只呈现直答整理内容，明确标注「非具体用户原话」；不替用户做决定——
 * 原话与总结版并排，由用户点选用哪一句收进溪滩。失败就退回只有原话，不弹错。
 */
export function QuoteSummary({ text, onChoice }: QuoteSummaryProps) {
  const trimmed = text.trim();
  const ready = trimmed.length >= 8;
  const [summary, setSummary] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [choice, setChoice] = useState<QuoteTextChoice>('original');
  const request = useRef(0);

  useEffect(() => {
    // 原句一改，旧的总结不再对应，回到原话并重新请求。
    setSummary(null);
    setChoice('original');
    onChoice('original', trimmed);
    setLoading(false);
    if (!ready) return;
    if (!llmConfigured() || recentlyRateLimited()) return;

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
    onChoice(next, next === 'summary' && summary ? summary : trimmed);
  };

  if (!ready) return null;

  return (
    <section className="quote-summary" aria-live="polite">
      <p className="similar-lead">{COPY.stone.summaryZhidaLead}</p>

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
            <span className="quote-summary-tag">{COPY.stone.summarySummaryLabel}</span>
            <span className="quote-summary-text">{summary}</span>
          </button>
        ) : (
          <p className="similar-empty">{COPY.stone.summaryEmpty}</p>
        )}
      </div>
    </section>
  );
}
