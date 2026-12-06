import { useEffect, useRef, useState } from 'react';
import type { Echo } from '../types';
import { Modal } from './Modal';
import { generateEchoThread, llmConfigured, recentlyRateLimited } from '../agent/llm';

interface EchoThreadProps {
  open: boolean;
  echoes: Echo[];
  onClose: () => void;
}

/** 攒够几条才值得一起看；少了硬看只会看出噪声。 */
const MIN_ECHOES = 5;

/**
 * 回音聚类：只陈述「最近常出现的情形」，不贴性格标签、不下结论。
 *
 * 用户主动点才跑；一条都不自动生成，也不落库。
 */
export function EchoThread({ open, echoes, onClose }: EchoThreadProps) {
  const [line, setLine] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  const active = echoes.filter((echo) => !echo.archived);
  const enough = active.length >= MIN_ECHOES;

  useEffect(() => {
    if (!open) return;
    setLine('');
    setNote('');
    setLoading(false);
  }, [open]);

  /** 模型不可用时：只把标签和条数摆出来，不做任何解释。 */
  const localLine = () => {
    const tags = new Map<string, number>();
    active.forEach((echo) => {
      (echo.tag ?? '').split(/[,，\s]+/).filter(Boolean).forEach((tag) => {
        tags.set(tag, (tags.get(tag) ?? 0) + 1);
      });
    });
    const top = [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);
    if (!top.length) return `最近 ${active.length} 条回音，大多没有加标签，看不出同一条线。`;
    return `最近 ${active.length} 条回音里，${top
      .map(([tag, count]) => `${count} 条标着「${tag}」`)
      .join('，')}。`;
  };

  const run = async () => {
    if (!enough) return;
    const texts = active.map((echo) => echo.text);
    if (!llmConfigured() || recentlyRateLimited()) {
      setLine(localLine());
      setNote('模型这会儿没接上，先把条数摆在这里。');
      return;
    }
    const token = request.current + 1;
    request.current = token;
    setLoading(true);
    setNote('');
    const generated = await generateEchoThread(texts).catch(() => null);
    if (request.current !== token) return;
    setLoading(false);
    if (generated) {
      setLine(generated);
    } else {
      setLine(localLine());
      setNote(
        recentlyRateLimited()
          ? '知乎直答这会儿排到限流了，先把条数摆在这里；过一分钟再点一次。'
          : '这次没看出同一条线，先把条数摆在这里。',
      );
    }
  };

  return (
    <Modal
      open={open}
      title="最近这些回音，有没有一条线"
      onClose={onClose}
      label="echo-thread"
      footer={
        <>
          <span className="modal-foot-note">只是把重复出现的情形说出来，不是结论。</span>
          <button type="button" className="button primary" onClick={onClose}>
            知道了
          </button>
        </>
      }
    >
      <div className="echo-thread">
        {enough ? (
          <p className="echo-thread-lead">
            最近攒了 {active.length} 条自己的话。要不要看看里面有没有反复出现的同一件事？
          </p>
        ) : (
          <p className="echo-thread-lead">
            现在只有 {active.length} 条回音。再攒几条（{MIN_ECHOES} 条以上）再看，才看得出是不是真的一条线。
          </p>
        )}

        {enough ? (
          <div className="week-review-actions">
            <button type="button" className="button ghost" onClick={() => void run()} disabled={loading}>
              {loading ? '正在看……' : line ? '再看一遍' : '看看有没有一条线'}
            </button>
            {note ? <span className="week-review-note">{note}</span> : null}
          </div>
        ) : null}

        {line ? (
          <div className="week-review-body" aria-live="polite">
            <p>{line}</p>
          </div>
        ) : null}

        <p className="echo-thread-boundary">
          这里不判断你是什么样的人，也不给建议。要是不像你，划掉就好。
        </p>
      </div>
    </Modal>
  );
}
