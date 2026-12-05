import { useEffect, useState } from 'react';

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
}

/** 刘看山官方 3D 形象：透明底 WebP，一比一复刻自官方参考图。 */
const FOX_SRC = `${import.meta.env.BASE_URL}liukanshan.webp`;

/**
 * 刘看山：知乎官方那只白色小狐狸的 3D 形象。
 * 保留原来的调用接口与微动作语义（点头、晃动、打盹、走路、注视），
 * 只是把原来的 SVG 简笔换成透明底图片，动效改由整体 transform 承担。
 */
export function Fox({
  className = '',
  nodKey,
  wagKey,
  tracking = false,
  dozing = false,
  walking = false,
}: FoxProps) {
  const [nodding, setNodding] = useState(false);
  const [wagging, setWagging] = useState(false);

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

  return (
    <span
      className={`fox-svg ${className} ${tracking ? 'is-tracking' : ''} ${
        dozing ? 'is-dozing' : ''
      } ${nodding ? 'is-nodding' : ''} ${wagging ? 'is-wagging' : ''} ${
        walking ? 'is-walking' : ''
      }`}
      aria-hidden="true"
    >
      <img className="fox-img" src={FOX_SRC} alt="" draggable={false} />
    </span>
  );
}
