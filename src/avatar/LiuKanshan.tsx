import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MoodKind } from '../types';
import type { VisualState } from './animator';

const Avatar3D = lazy(() => import('./Avatar3D').then((m) => ({ default: m.Avatar3D })));

export interface LiuKanshanProps {
  className?: string;
  nodKey?: number;
  wagKey?: number;
  tracking?: boolean;
  dozing?: boolean;
  walking?: boolean;
  interactive?: boolean;
  mood?: MoodKind;
  /** 正在吐字：嘴部按节奏开合。 */
  talking?: boolean;
}

/** 点它时轮流出的话，保持刘看山「不评判、不催促」的口吻。 */
const GREETINGS = ['嗯，我在。', '慢慢来，不着急。', '你说，我听着。', '今天也辛苦啦。'];

/** 心情 → 轻姿态。只做 2–3 档差别，不做夸张表演。 */
function toVisualState(mood: MoodKind | undefined, tracking: boolean, dozing: boolean, walking: boolean, talking: boolean): VisualState {
  if (dozing) return 'sleepy';
  if (talking) return 'listening';
  if (walking) return 'thinking';
  if (tracking) return 'listening';
  switch (mood) {
    case 'anxious':
    case 'tired':
      return 'comfort';
    case 'good':
    case 'proud':
    case 'light':
      return 'proud';
    default:
      return 'idle';
  }
}

let webglProbe: boolean | null = null;
function hasWebGL(): boolean {
  if (webglProbe !== null) return webglProbe;
  try {
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl2') || cv.getContext('webgl') || cv.getContext('experimental-webgl');
    webglProbe = !!gl;
  } catch {
    webglProbe = false;
  }
  return webglProbe;
}

class AvatarBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { dead: boolean }> {
  state = { dead: false };
  static getDerivedStateFromError() {
    return { dead: true };
  }
  componentDidCatch() {
    // 静默降级：3D 只是锦上添花，坏了也不能让页面报错
  }
  render() {
    return this.state.dead ? this.props.fallback : this.props.children;
  }
}

/**
 * 刘看山 3D 可动形象。
 *
 * 优先用 Three.js 渲染轻量模型（骨骼层级 + 状态机 + 口型三档），
 * 无 WebGL、模型加载失败、上下文丢失、组件异常时自动降级为原来的 2D 形象，
 * 界面不报错、不空窗。
 */
export function LiuKanshan({
  className = '',
  nodKey,
  wagKey,
  tracking = false,
  dozing = false,
  walking = false,
  interactive = false,
  mood,
  talking = false,
}: LiuKanshanProps) {
  const [failed, setFailed] = useState(false);
  const [greeting, setGreeting] = useState<string | null>(null);
  const [greetKey, setGreetKey] = useState(0);
  const greetIndex = useRef(0);
  const timerRef = useRef(0);

  const support = useMemo(() => hasWebGL(), []);
  const visual = toVisualState(mood, tracking, dozing, walking, talking);
  // 兜底不套 Fox 组件：调用方可能把它放在 <button> 里，Fox 的 interactive 会再套一层按钮。
  const fallback = (
    <img className="fox-img" src={`${import.meta.env.BASE_URL}liukanshan.webp`} alt="" draggable={false} />
  );

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const greet = () => {
    if (!interactive) return;
    const next = GREETINGS[greetIndex.current % GREETINGS.length];
    greetIndex.current += 1;
    setGreeting(next);
    setGreetKey((k) => k + 1);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setGreeting(null), 2100);
  };

  const use3d = support && !failed;
  const classes = `fox-svg kanshan-3d ${className} ${interactive ? 'is-interactive' : ''} ${
    greeting ? 'is-greeting' : ''
  } ${tracking ? 'is-tracking' : ''} ${dozing ? 'is-dozing' : ''} ${walking ? 'is-walking' : ''} ${
    nodKey ? 'is-nodding' : ''
  }`;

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
      {use3d ? (
        <AvatarBoundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <Avatar3D
              state={visual}
              talking={talking}
              nodKey={nodKey}
              wagKey={wagKey}
              tracking={tracking}
              dozing={dozing}
              walking={walking}
              greetKey={greetKey}
              onFail={() => setFailed(true)}
            />
          </Suspense>
        </AvatarBoundary>
      ) : (
        <img className="fox-img" src={`${import.meta.env.BASE_URL}liukanshan.webp`} alt="" draggable={false} />
      )}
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
