import { useEffect, useRef, useState } from 'react';
import { COPY } from '../copy';
import { generateEchoesForQuote, llmConfigured, recentlyRateLimited } from '../agent/llm';

interface SimilarEchoesProps {
  /** 用户当前写下的那句话。 */
  text: string;
}

/**
 * 「同频回声」：围绕用户写下的那句话，用知乎直答生成几条同类念头。
 *
 * 只呈现直答整理内容，明确标注「非具体用户原话」，不掺入任何真实原声，
 * 也不附具体回答链接。用户写完一句、停顿一下才请求，不逐字触发。
 */
export function SimilarEchoes({ text }: SimilarEchoesProps) {
  const trimmed = text.trim();
  const ready = trimmed.length >= 8;
  const [lines, setLines] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const seen = useRef<string[]>([]);
  const request = useRef(0);

  useEffect(() => {
    // 原句一改，旧的那几条就不再对应当前这句话，先清掉。
    setLines([]);
    setLoading(false);
    if (!ready) return;
    if (!llmConfigured() || recentlyRateLimited()) return;

    const token = request.current + 1;
    request.current = token;

    // 停一下再请求，避免每敲一个字都打一次模型。
    const timer = window.setTimeout(async () => {
      setLoading(true);
      const result = await generateEchoesForQuote(trimmed, seen.current).catch(() => null);
      if (request.current !== token) return;
      if (result?.length) seen.current = [...seen.current, ...result].slice(-60);
      setLines(result ?? []);
      setLoading(false);
    }, 700);

    return () => window.clearTimeout(timer);
  }, [trimmed, ready]);

  if (!ready) return null;

  return (
    <section className="similar-echoes" aria-live="polite">
      <p className="similar-lead">{COPY.stone.similarZhidaLead}</p>

      {loading && !lines.length ? (
        <p className="similar-loading">{COPY.stone.similarLoading}</p>
      ) : lines.length ? (
        <ul className="similar-list">
          {lines.map((line) => (
            <li key={line} className="similar-card is-zhida">
              <p className="similar-text">{line}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="similar-empty">{COPY.stone.similarEmpty}</p>
      )}
    </section>
  );
}
