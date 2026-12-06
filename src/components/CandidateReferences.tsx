import { COPY } from '../copy';
import { quoteSourceLabel, type Quote } from '../data/echoQuotes';

interface CandidateReferencesProps {
  references?: Quote[];
}

/**
 * 「参考一点经验」的素材披露：告诉用户这一批不是凭空生成的，
 * 而是参考了哪几条知乎真实处境；每条都带来源口径，真实原声还能点开核验。
 */
export function CandidateReferences({ references }: CandidateReferencesProps) {
  if (!references?.length) return null;

  return (
    <details className="candidate-references">
      <summary>
        {COPY.candidate.references.replace('{count}', String(references.length))}
      </summary>
      <ul>
        {references.map((quote) => (
          <li key={quote.id}>
            <p className="candidate-reference-text">{quote.text}</p>
            <p className="candidate-reference-source">
              {quoteSourceLabel(quote)}
              {quote.source?.url ? (
                <a
                  href={quote.source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="candidate-reference-link"
                >
                  {COPY.quietSourceLink}
                </a>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
      <p className="candidate-reference-note">{COPY.candidate.referencesNote}</p>
    </details>
  );
}
