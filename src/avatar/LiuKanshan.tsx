import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MoodKind } from '../types';
import type { VisualState } from './animator';
import type { ClickZone } from './rig';
import { OUTFITS } from './outfit';

const Avatar3D = lazy(() => import('./Avatar3D').then((m) => ({ default: m.Avatar3D })));

export interface LiuKanshanProps {
  className?: string;
  nodKey?: number;
  wagKey?: number;
  tracking?: boolean;
  walking?: boolean;
  /** 专注模式：动作压到很小，不打扰学习。 */
  focus?: boolean;
  interactive?: boolean;
  mood?: MoodKind;
  /** 正在吐字：嘴部按节奏开合。 */
  talking?: boolean;
}

/** 点到不同部位的轻声回应，保持刘看山「不评判、不催促」的口吻。 */
const ZONE_LINES: Record<ClickZone, string[]> = {
  nose: ['嗯？鼻子痒痒的。', '轻轻点了一下，我的鼻子。'],
  eye: ['被你发现了。', '我在看着呢。'],
  ear: ['耳朵还在。', '别揪太长呀。'],
  tail: ['尾巴给你摸。', '嘿嘿，怕痒。'],
  head: ['摸摸头，好啦。', '嗯，收到。'],
  body: ['嗯，我在。', '慢慢来，不着急。', '你说，我听着。', '今天也辛苦啦。'],
};

/** 心情 → 轻姿态。不做深夜打盹；只做 2–3 档差别，不夸张表演。 */
function toVisualState(mood: MoodKind | undefined, tracking: boolean, walking: boolean, talking: boolean): VisualState {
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
 * 点不同部位 → 各自的轻动作和回应；想换装 → 点一下造型按钮打开选择面板，明确选一套。
 * 无 WebGL、上下文丢失、组件异常时自动降级为 2D 形象。
 */
export function LiuKanshan({
  className = '',
  nodKey,
  wagKey,
  tracking = false,
  walking = false,
  focus = false,
  interactive = false,
  mood,
  talking = false,
}: LiuKanshanProps) {
  const [failed, setFailed] = useState(false);
  const [greeting, setGreeting] = useState<string | null>(null);
  const [greetKey, setGreetKey] = useState(0);
  const [outfitIndex, setOutfitIndex] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const greetIndex = useRef(0);
  const timerRef = useRef(0);

  const support = useMemo(() => hasWebGL(), []);
  const visual = toVisualState(mood, tracking, walking, talking);
  const fallback = (
    <img className="fox-img" src={`${import.meta.env.BASE_URL}liukanshan.webp`} alt="" draggable={false} />
  );

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const showLine = (line: string) => {
    setGreeting(line);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setGreeting(null), 2100);
  };

  // 3D 点部位：只做对应动作 + 气泡，不换装
  const onInteract = (zone: ClickZone, combo: boolean) => {
    if (combo) {
      showLine('连点五次！刘看山转了个圈～');
      return;
    }
    const lines = ZONE_LINES[zone];
    const line = lines[greetIndex.current % lines.length];
    greetIndex.current += 1;
    showLine(line);
  };

  // 2D 降级时点形象：轻招呼
  const greetFallback = () => {
    if (!interactive) return;
    const lines = ZONE_LINES.body;
    const line = lines[greetIndex.current % lines.length];
    greetIndex.current += 1;
    setGreetKey((k) => k + 1);
    showLine(line);
  };

  const chooseOutfit = (index: number) => {
    setOutfitIndex(index);
    setPickerOpen(false);
    showLine(`${OUTFITS[index].label} · 换好啦。`);
  };

  const use3d = support && !failed;
  const classes = `fox-svg kanshan-3d ${className} ${interactive ? 'is-interactive' : ''} ${
    greeting ? 'is-greeting' : ''
  } ${tracking ? 'is-tracking' : ''} ${walking ? 'is-walking' : ''} ${
    nodKey ? 'is-nodding' : ''
  }`;

  const stage = use3d ? (
    <AvatarBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <Avatar3D
          state={visual}
          talking={talking}
          nodKey={nodKey}
          wagKey={wagKey}
          tracking={tracking}
          walking={walking}
          focus={focus}
          greetKey={greetKey}
          outfitIndex={outfitIndex}
          onInteract={onInteract}
          onFail={() => setFailed(true)}
        />
      </Suspense>
    </AvatarBoundary>
  ) : (
    fallback
  );

  return (
    <span className={`fox-stage ${interactive ? 'is-interactive' : ''}`}>
      <span className={classes} aria-hidden="true">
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
        {stage}
      </span>

      {interactive ? (
        <>
          {!use3d ? (
            <button
              type="button"
              className="fox-tap"
              onClick={greetFallback}
              aria-label="和刘看山打个招呼"
              title="点一下打个招呼"
            />
          ) : null}
          <button
            type="button"
            className={`fox-outfit-btn ${pickerOpen ? 'is-open' : ''}`}
            onClick={() => setPickerOpen((v) => !v)}
            aria-label="给刘看山换装"
            aria-expanded={pickerOpen}
            title="给刘看山换装"
          >
            换装
          </button>
          {pickerOpen ? (
            <span className="fox-outfit-panel" role="group" aria-label="选择造型">
              <span className="fox-outfit-title">选个造型</span>
              {OUTFITS.map((o, i) => (
                <button
                  type="button"
                  key={o.id}
                  className={`fox-outfit-item ${i === outfitIndex ? 'is-active' : ''}`}
                  onClick={() => chooseOutfit(i)}
                  aria-pressed={i === outfitIndex}
                >
                  {o.label}
                </button>
              ))}
              <span className="fox-outfit-note">当前：{OUTFITS[outfitIndex].label}</span>
            </span>
          ) : null}
        </>
      ) : null}
    </span>
  );
}
