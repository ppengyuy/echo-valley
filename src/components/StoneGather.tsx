import { useCallback, useEffect, useRef, useState } from 'react';
import type { MoodKind, Stone } from '../types';
import { COPY } from '../copy';
import { Fox } from './Fox';
import {
  authorizeUrl,
  clearZhihuToken,
  getZhihuToken,
  loadStoneCandidates,
  oauthReady,
  type CandidateResult,
} from '../agent/zhihuOpen';

interface StoneGatherProps {
  stones: Stone[];
  /** 最近一条回音自己标的状态；没有就按平稳给。 */
  mood: MoodKind | null;
  /** 把这句话预填进「捡到一句话」弹窗。 */
  onPick: (text: string, source: string) => void;
  /** 自己写一句：空弹窗。 */
  onWrite: () => void;
  /** 去「回音与石子」看已经收着的。 */
  onOpenStones: () => void;
  onBack: () => void;
}

const MOOD_LABEL: Record<MoodKind, string> = {
  anxious: '紧绷',
  tired: '疲惫',
  calm: '平稳',
  good: '还好',
  light: '轻快',
  proud: '有成就感',
};

const FROM_LABEL = {
  favorite: '你的知乎收藏',
  search: '知乎站内',
  local: '山谷备着的一句',
} as const;

/** 收进溪滩时写进「来自哪里」的短来源，不带作者、不带链接。 */
const FROM_SOURCE = {
  favorite: '知乎收藏',
  search: '知乎站内',
  local: '山谷备着',
} as const;

/**
 * 捡到一句话：和「静一下心」并列的一级去处。
 *
 * 一次只递三句，可以换一批；点「收进溪滩」才进弹窗，由用户自己确认类型和批注。
 * 这里的句子不署名、不附链接，也不替代任何专业帮助。
 */
export function StoneGather({ stones, mood, onPick, onWrite, onOpenStones, onBack }: StoneGatherProps) {
  const [result, setResult] = useState<CandidateResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(() => Boolean(getZhihuToken()));
  const [authNote, setAuthNote] = useState('');
  const usedRef = useRef<string[]>([]);
  const requestRef = useRef(0);

  const refresh = useCallback(
    async (reset = false) => {
      if (reset) usedRef.current = [];
      const token = requestRef.current + 1;
      requestRef.current = token;
      setLoading(true);
      const next = await loadStoneCandidates({ mood, count: 3, used: usedRef.current }).catch(
        () => null,
      );
      if (requestRef.current !== token) return;
      if (next) usedRef.current = [...usedRef.current, ...next.items.map((item) => item.text)];
      setResult(next);
      setLoading(false);
    },
    [mood],
  );

  useEffect(() => {
    void refresh(true);
  }, [refresh]);

  // 从知乎授权页跳回来时同步连接状态，避免顶部入口还显示未连接。
  useEffect(() => {
    const sync = () => setConnected(Boolean(getZhihuToken()));
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, []);

  const connect = () => {
    const url = authorizeUrl();
    if (!url) {
      setAuthNote('还没有配置知乎的 App ID 与回调地址，先在本地看看备着的句子。');
      return;
    }
    setAuthNote(COPY.stone.gatherAuthLocalNote);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const disconnect = () => {
    clearZhihuToken();
    setConnected(false);
    setAuthNote('已经断开，本次会话不再读你的知乎收藏。');
    void refresh(true);
  };

  const source = result?.source ?? 'local';

  return (
    <section className="panel calm-panel gather-panel" aria-labelledby="gather-title">
      <div className="panel-head calm-head">
        <div>
          <p className="eyebrow">
            <span className="eyebrow-line" aria-hidden="true" />
            {COPY.stone.gatherEyebrow}
          </p>
          <h2 id="gather-title">{COPY.stone.gatherTitle}</h2>
        </div>
        <div className="calm-head-right">
          <button type="button" className="text-button small" onClick={onBack}>
            ← 回到山谷
          </button>
          <Fox className="calm-fox" />
        </div>
      </div>

      <p className="calm-intro">{COPY.stone.gatherIntro}</p>

      <section className="gather-oauth-hero" aria-label="知乎账号连接">
        <div className="gather-oauth-hero-copy">
          <h3>连上知乎，先从你的收藏里挑一句</h3>
          <p>
            {connected
              ? '已经连上知乎，这一批优先从你自己的收藏里挑。授权只在本次会话有效，关掉页面就断开。'
              : '不连也能用；连上后优先读你收藏过的话，授权只在本次会话有效，不写进备份。'}
          </p>
          {authNote ? <p className="gather-oauth-note">{authNote}</p> : null}
        </div>
        <div className="gather-oauth-hero-action">
          {connected ? (
            <button type="button" className="text-button small" onClick={disconnect}>
              断开连接
            </button>
          ) : (
            <button type="button" className="button primary" onClick={connect} disabled={!oauthReady()}>
              用知乎账号连接
            </button>
          )}
          {!oauthReady() ? <span className="gather-oauth-hint">还没配置 App ID 与回调地址。</span> : null}
        </div>
      </section>

      <div className="gather-bar">
        <p className={`gather-source is-${source}`}>
          <span className="gather-source-dot" aria-hidden="true" />
          {loading ? COPY.stone.gatherLoading : result?.notice ?? COPY.stone.gatherIntro}
        </p>
        {mood ? <span className="gather-mood">此刻：{MOOD_LABEL[mood]}</span> : null}
      </div>

      {loading && !result ? (
        <div className="gather-cards" aria-live="polite">
          {[0, 1, 2].map((index) => (
            <article key={index} className="gather-card is-loading" aria-hidden="true">
              <p className="gather-text">· · ·</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="gather-cards" aria-live="polite">
          {(result?.items ?? []).map((item) => (
            <article key={item.id} className="gather-card">
              <p className="gather-text">{item.text}</p>
              <div className="gather-card-foot">
                <span className="gather-from">{FROM_LABEL[item.from]}</span>
                <button
                  type="button"
                  className="gather-take"
                  onClick={() => onPick(item.text, FROM_SOURCE[item.from])}
                >
                  收进溪滩
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="gather-actions">
        <button type="button" className="button ghost" disabled={loading} onClick={() => void refresh(false)}>
          {COPY.stone.gatherAnother}
        </button>
        <button type="button" className="button primary" onClick={onWrite}>
          {COPY.stone.gatherWriteOwn}
        </button>
        {stones.length ? (
          <button type="button" className="button ghost" onClick={onOpenStones}>
            {COPY.stone.gatherOpenStones.replace('{n}', String(stones.length))}
          </button>
        ) : null}
      </div>

      <section className="gather-auth" aria-labelledby="gather-auth-title">
        <h3 id="gather-auth-title">{COPY.stone.gatherAuthTitle}</h3>
        <p>{COPY.stone.gatherAuthBody}</p>
        {oauthReady() ? (
          <p className="gather-auth-note">当前授权未校验 state，仅适合黑客松临时联调；演示结束后请轮换测试密钥。</p>
        ) : null}
      </section>
    </section>
  );
}
