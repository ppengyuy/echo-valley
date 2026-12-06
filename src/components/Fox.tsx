import { useEffect, useRef, useState } from 'react';
import type { MoodKind } from '../types';

interface FoxProps {
  className?: string;
  /** 换一个数，就让刘看山轻轻点一下头（存入回音时用）。 */
  nodKey?: number;
  /** 换一个数，就让刘看山轻轻晃一下（拖完卡片、导出完成时用）。 */
  wagKey?: number;
  /** 用户在拖拽时，头微微偏向被拖的东西。 */
  tracking?: boolean;
  /** 页面安静很久时，微微垂头打盹。 */
  dozing?: boolean;
  /** 生成计划时轻轻起伏，替代转圈 spinner。 */
  walking?: boolean;
  /** 主展示位开启：可以点一下打招呼，有微动作和一句话回应。 */
  interactive?: boolean;
  /** 由当下状态轻轻带动的轻姿态档位；不打卡跳动画，也不惩罚。 */
  mood?: MoodKind;
}

/** 刘看山官方 3D 形象：透明底 WebP，一比一复刻自官方参考图。 */
const FOX_SRC = `${import.meta.env.BASE_URL}liukanshan.webp`;

/** 点它时轮流出的话，保持刘看山「不评判、不催促」的口吻。 */
const GREETINGS = ['嗯，我在。', '慢慢来，不着急。', '你说，我听着。', '今天也辛苦啦。'];

/**
 * 刘看山：知乎官方那只白色小狐狸的 3D 形象。
 * 保留原来的调用接口与微动作语义（点头、晃动、打盹、走路、注视），
 * 主展示位额外提供呼吸、光晕与点击互动；不使用时仍是纯装饰。
 */
export function Fox({
  className = '',
  nodKey,
  wagKey,
  tracking = false,
  dozing = false,
  walking = false,
  interactive = false,
  mood,
}: FoxProps) {
  const [nodding, setNodding] = useState(false);
  const [wagging, setWagging] = useState(false);
  const [reaction, setReaction] = useState<'nod' | 'wag' | null>(null);
  const [greeting, setGreeting] = useState<string | null>(null);
  const greetIndex = useRef(0);
  const timerRef = useRef(0);

  useEffect(() => {
    if (!nodKey) return;
    setNodding(true);
    const timer = window.setTimeout(() => setNodding(false), 1400);
    return () => window.clearTimeout(timer);
  }, [nodKey]);

  useEffect(() => {
    if (!wagKey) return;
    setWagging(true);
    const timer = window.setTimeout(() => setWagging(false), 1500);
    return () => window.clearTimeout(timer);
  }, [wagKey]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const greet = () => {
    if (!interactive) return;
    const next = GREETINGS[greetIndex.current % GREETINGS.length];
    greetIndex.current += 1;
    setGreeting(next);
    setReaction(greetIndex.current % 2 === 0 ? 'nod' : 'wag');
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setGreeting(null);
      setReaction(null);
    }, 1900);
  };

  const classes = `fox-svg ${className} ${tracking ? 'is-tracking' : ''} ${
    dozing ? 'is-dozing' : ''
  } ${nodding ? 'is-nodding' : ''} ${wagging ? 'is-wagging' : ''} ${
    walking ? 'is-walking' : ''
  } ${interactive ? 'is-interactive' : ''} ${
    reaction === 'nod' ? 'is-nodding' : reaction === 'wag' ? 'is-wagging' : ''
  } ${greeting ? 'is-greeting' : ''} ${mood ? `is-mood-${mood}` : ''}`;

  const inner = (
    <>
      {interactive ? (
        <>
          <span className="fox-aura" aria-hidden="true" />
          <span className="fox-sparkles" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="fox-bubble" role="status" aria-live="polite">
            {greeting}
          </span>
        </>
      ) : null}
      <img className="fox-img" src={FOX_SRC} alt="" draggable={false} />
    </>
  );

  if (interactive) {
    return (
      <button
        type="button"
        className={classes}
        onClick={greet}
        aria-label="和刘看山打个招呼"
        title="点一下，和刘看山打个招呼"
      >
        {inner}
      </button>
    );
  }

  return (
    <span className={classes} aria-hidden="true">
      {inner}
    </span>
  );
}
