import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildFox, disposeRig, type FoxRig } from './rig';
import { FoxAnimator, type VisualState } from './animator';

export interface Avatar3DProps {
  state: VisualState;
  /** 正在生成文字：嘴部自然开合。 */
  talking: boolean;
  /** 换一个数点一次头。 */
  nodKey?: number;
  /** 换一个数摇一次尾巴。 */
  wagKey?: number;
  /** 鼠标在页面上移动时，头轻轻跟着偏。 */
  tracking?: boolean;
  /** 页面安静很久：垂头打盹。 */
  dozing?: boolean;
  /** 生成计划中：轻微起伏。 */
  walking?: boolean;
  /** 渲染不出来时（无 WebGL、上下文丢失）交给调用方降级。 */
  onFail?: () => void;
  /** 换一个数：眨眼 + 歪头 + 轻挥前爪。 */
  greetKey?: number;
}

/** 主展示位的 3D 刘看山：透明画布 + 柔和光照，动作由状态机驱动。 */
export function Avatar3D({ state, talking, nodKey, wagKey, tracking, dozing, walking, onFail, greetKey }: Avatar3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const animatorRef = useRef<FoxAnimator | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  // 每帧要读的最新状态，都放在 ref 里，避免重建场景
  const live = useRef({ state, talking, dozing, walking, tracking });
  live.current = { state, talking, dozing, walking, tracking };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' });
    } catch (err) {
      if (import.meta.env.DEV) console.warn('[kanshan] WebGL 初始化失败，降级 2D', err);
      failRef.current?.();
      return;
    }

    let rig: FoxRig;
    try {
      rig = buildFox();
    } catch (err) {
      if (import.meta.env.DEV) console.warn('[kanshan] 模型构建失败，降级 2D', err);
      renderer.dispose();
      failRef.current?.();
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearAlpha(0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 40);
    camera.position.set(0, -0.06, 7.4);
    camera.lookAt(0, -0.06, 0);

    // 柔和环境光 + 一盏方向光，不做实时阴影，低配机器也带得动
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd8ddd4, 1.35));
    const key = new THREE.DirectionalLight(0xfff8ee, 1.15);
    key.position.set(1.6, 2.6, 3.2);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe9f2, 0.45);
    fill.position.set(-2, 1.2, 1.4);
    scene.add(fill);

    rig.root.scale.setScalar(0.98);
    scene.add(rig.root);
    if (import.meta.env.DEV) {
      (window as unknown as { __kanshan?: { rig: FoxRig; scene: THREE.Scene } }).__kanshan = { rig, scene };
    }

    // 一小片地面软影，让它「坐」在那儿，而不是飘着
    const shadowTex = makeShadowTexture();
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.72, 24),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, -0.92, 0);
    scene.add(shadow);

    const animator = new FoxAnimator(rig);
    animatorRef.current = animator;
    animator.setState(state);
    animator.setTalking(talking);
    if (dozing) animator.setState('sleepy');

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const applyScale = () => {
      const hour = new Date().getHours();
      const night = hour >= 23 || hour < 6;
      const base = reduceQuery.matches ? 0.3 : 1;
      animator.setMotionScale(night ? base * 0.45 : base);
    };
    applyScale();
    reduceQuery.addEventListener?.('change', applyScale);

    // 尺寸跟随容器
    const resize = () => {
      const w = host.clientWidth || 128;
      const h = host.clientHeight || 166;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // 竖屏时稍微退后一点，避免耳朵被裁
      camera.position.z = w / h < 0.72 ? 7.1 : 6.6;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    // 指针注视
    const onPointer = (e: PointerEvent) => {
      if (!live.current.tracking) {
        animator.setPointer(0, 0, false);
        return;
      }
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      animator.setPointer((e.clientX / w) * 2 - 1, -((e.clientY / h) * 2 - 1), true);
    };
    window.addEventListener('pointermove', onPointer, { passive: true });

    // 不可见时停帧，省电。
    // 「页面被切到后台」和「画布滚出视口」是两件事，分开记，
    // 否则切一次标签页就会把「滚出去了」覆盖成可见，离屏还在空转渲染。
    let pageVisible = document.visibilityState === 'visible';
    let onScreen = true;
    const onVisibility = () => {
      pageVisible = document.visibilityState === 'visible';
    };
    document.addEventListener('visibilitychange', onVisibility);
    const io = new IntersectionObserver((entries) => {
      onScreen = entries.some((en) => en.isIntersecting);
    });
    io.observe(host);

    const onLost = (e: Event) => {
      e.preventDefault();
      failRef.current?.();
    };
    canvas.addEventListener('webglcontextlost', onLost as EventListener);

    let raf = 0;
    let last = performance.now();
    let clock = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.06);
      last = now;
      if (!pageVisible || !onScreen) return;
      clock += dt;

      const s = live.current;
      const nextState: VisualState = s.dozing || s.state === 'sleepy' ? 'sleepy' : s.state;
      animator.setState(nextState);
      animator.setTalking(s.talking);
      // 生成计划时轻轻起伏，替代转圈
      rig.root.position.y = s.walking ? Math.sin(clock * 3.4) * 0.035 : 0;
      animator.update(dt, clock);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost as EventListener);
      reduceQuery.removeEventListener?.('change', applyScale);
      ro.disconnect();
      io.disconnect();
      animatorRef.current = null;
      disposeRig(rig);
      shadowTex.dispose();
      (shadow.material as THREE.Material).dispose();
      shadow.geometry.dispose();
      renderer.dispose();
      // 只 dispose 不释放上下文的话，来回切面板会把浏览器的 WebGL 上下文用光，
      // 后面再进来就只剩降级图。
      renderer.forceContextLoss();
      canvas.remove();
    };
    // 只初始化一次；状态变化走 ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const a = animatorRef.current;
    if (!a) return;
    a.setState(state);
  }, [state]);

  useEffect(() => {
    if (!nodKey) return;
    animatorRef.current?.nod();
  }, [nodKey]);

  useEffect(() => {
    if (!wagKey) return;
    animatorRef.current?.wag();
  }, [wagKey]);

  useEffect(() => {
    if (!greetKey) return;
    animatorRef.current?.greet();
  }, [greetKey]);

  useEffect(() => () => animatorRef.current?.setTalking(false), []);

  return <div ref={hostRef} className="kanshan-canvas" aria-hidden="true" />;
}

/** 用一张径向渐变当接触阴影，省掉 shadowMap。 */
function makeShadowTexture(): THREE.Texture {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(46,58,52,0.55)');
    g.addColorStop(0.55, 'rgba(46,58,52,0.22)');
    g.addColorStop(1, 'rgba(46,58,52,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
