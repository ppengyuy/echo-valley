import { useEffect, useState } from 'react';
import { COPY } from '../copy';
import { quoteSourceLabel, type Quote } from '../data/echoQuotes';
import {
  FEELING_LOCAL_FALLBACK,
  generateFeelingName,
  generateSimilarQuotes,
  llmConfigured,
  recentlyRateLimited,
} from '../agent/llm';
import { Modal } from './Modal';

export type CompanionMode = 'similar' | 'name';

interface CompanionModalProps {
  open: boolean;
  mode: CompanionMode;
  /** 从对话里带过来的那句用户原话。 */
  contextText: string;
  onClose: () => void;
}

/**
 * 山谷里的两种「找一点帮助」：
 * - similar：找同类，依据用户这句话走知乎直答筛相近处境；
 * - name：把模糊感受理一理，直答整理，不下诊断。
 */
export function CompanionModal({ open, mode, contextText, onClose }: CompanionModalProps) {
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  /** 找同类：直答按这句话筛出的片段；null 表示还在加载，[] 表示没有合适结果。 */
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [similarLoading, setSimilarLoading] = useState(false);

  const context = contextText.trim();

  // 每次打开 / 换模式都回到干净状态。
  useEffect(() => {
    if (!open) return;
    setDraft(context);
    setResult('');
    setLoading(false);
  }, [open, mode, context]);

  // 「找同类」：依据用户这句话去直答里筛相近处境，不铺本地默认原声。
  useEffect(() => {
    if (!open || mode !== 'similar') return;
    if (!context) {
      setQuotes([]);
      setSimilarLoading(false);
      return;
    }
    let cancelled = false;
    setSimilarLoading(true);
    setQuotes(null);
    void generateSimilarQuotes(context).then((found) => {
      if (cancelled) return;
      setQuotes(found ?? []);
      setSimilarLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, mode, context]);

  const available = llmConfigured() && !recentlyRateLimited();

  const run = async () => {
    if (loading) return;
    const text = draft.trim() || context;
    if (!text) return;
    setLoading(true);
    setResult('');
    try {
      const output = await generateFeelingName(text);
      setResult(output ?? FEELING_LOCAL_FALLBACK);
    } catch {
      setResult(FEELING_LOCAL_FALLBACK);
    } finally {
      setLoading(false);
    }
  };

  const title =
    mode === 'similar' ? COPY.companion.similarTitle : COPY.companion.nameTitle;

  return (
    <Modal open={open} title={title} onClose={onClose} label="companion" wide>
      {mode === 'similar' ? (
        <div className="companion-block">
          <p className="companion-lead">{COPY.companion.similarLead}</p>
          {similarLoading || quotes === null ? (
            <p className="companion-empty">{COPY.companion.similarLoading}</p>
          ) : quotes.length ? (
            <ul className="companion-quotes">
              {quotes.map((quote) => (
                <li key={quote.id} className="companion-quote">
                  <p className="companion-quote-text">{quote.text}</p>
                  <p className="companion-quote-source">{quoteSourceLabel(quote)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="companion-empty">{COPY.companion.similarEmpty}</p>
          )}
          <p className="companion-note">{COPY.companion.similarNote}</p>
        </div>
      ) : (
        <div className="companion-block">
          <p className="companion-lead">{COPY.companion.nameLead}</p>

          <textarea
            className="companion-input"
            value={draft}
            rows={3}
            aria-label={COPY.companion.nameLead}
            placeholder={COPY.companion.inputPlaceholder}
            onChange={(event) => setDraft(event.target.value)}
          />

          <div className="companion-actions">
            <button
              type="button"
              className="button primary"
              disabled={loading || !draft.trim()}
              onClick={() => void run()}
            >
              {loading ? COPY.companion.loading : COPY.companion.nameAction}
            </button>
            {!available ? (
              <span className="companion-offline">{COPY.companion.offline}</span>
            ) : null}
          </div>

          {result ? (
            <div className="companion-result" aria-live="polite">
              <p>{result}</p>
            </div>
          ) : null}

          <p className="companion-note">{COPY.companion.nameBoundary}</p>
        </div>
      )}
    </Modal>
  );
}
