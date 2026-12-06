import { useEffect, useState } from 'react';
import { COPY } from '../copy';
import { generateLightReading } from '../agent/llm';
import { LIGHT_READINGS } from '../data/lightReadings';
import { Modal } from './Modal';

interface LightReadingModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 「翻一页闲书」：累了、不想学也刷不动短视频时，读一小段没压力的文字。
 *
 * 和九个练习一样用一个独立弹窗，关掉就停；优先用知乎直答写一段新的，
 * 模型不可用时从本地闲书片段里取一段，断网也能看。
 * 这里不记录读过什么，也没有连续奖励。
 */
export function LightReadingModal({ open, onClose }: LightReadingModalProps) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [index, setIndex] = useState(0);

  const load = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const generated = await generateLightReading().catch(() => null);
      setText(generated ?? LIGHT_READINGS[index % LIGHT_READINGS.length]);
      setIndex((value) => value + 1);
    } finally {
      setLoading(false);
    }
  };

  // 打开就先把第一页摆出来，不用先点一次「开始」。
  useEffect(() => {
    if (!open || text || loading) return;
    void load();
    // 只在打开且还没有内容时翻第一页
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal
      open={open}
      title="翻一页闲书"
      onClose={onClose}
      label="light-reading"
      footer={
        <>
          <button type="button" className="button ghost" onClick={onClose}>
            先收起来
          </button>
          <button type="button" className="button primary" onClick={() => void load()} disabled={loading}>
            {loading ? COPY.lightReading.loading : COPY.lightReading.next}
          </button>
        </>
      }
    >
      <div className="light-reading">
        <p className="light-reading-intro">{COPY.lightReading.intro}</p>

        <article className="light-reading-card" aria-live="polite" aria-busy={loading}>
          {text ? (
            <p>{text}</p>
          ) : (
            <p className="light-reading-placeholder">{loading ? COPY.lightReading.loading : '走到书架前，随手抽一本。'}</p>
          )}
        </article>

        <p className="light-reading-note">{COPY.lightReading.note}</p>
      </div>
    </Modal>
  );
}
