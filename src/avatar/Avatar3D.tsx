import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { buildFox, disposeRig, type FoxRig, type ClickZone } from './rig';
import { FoxAnimator, type VisualState } from './animator';
import { applyOutfit, disposeOutfit } from './outfit';
import { loadLiukanshan, disposeGlb } from './glbModel';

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
  /** 生成计划中：轻微起伏。 */
  walking?: boolean;
  /** 专注模式：动作压到很小，不打扰学习。 */
  focus?: boolean;
  /** 渲染不出来时（无 WebGL、上下文丢失）交给调用方降级。 */
  onFail?: () => void;
  /** 换一个数：眨眼 + 歪头 + 轻挥前爪。 */
  greetKey?: number;
  /** 当前造型索引（0 = 本来样子），由上层选择后传入。 */
  outfitIndex?: number;
  /** 点到部位时回调，交给上层显示气泡。 */
  onInteract?: (zone: ClickZone, combo: boolean) => void;
}

/**
 * 根据 GLB 命中点的局部坐标（居中后、缩放前的模型坐标）判断部位。
 * 实测：鼻子 z≈0.95~1.0、y≈0.3~0.5；耳朵 y>0.5；眼睛 y≈0.3~0.45 两侧；身体 z≈0.3~0.4。
 */
function zoneFromLocal(lx: number, ly: number, lz: number): ClickZone {
  // 吻部前端（z 最大）是鼻子，优先判定
  if (lz > 0.86 && ly > 0.10) return 'nose';
  // 头顶两侧：local y 高且 z 较小的是耳朵
  if (ly > 0.55) return 'ear';
  // 眼睛：鼻子两侧、与鼻子同高附近、略微偏 x
  if (ly > 0.28 && ly < 0.58 && Math.abs(lx) > 0.10) return 'eye';
  if (lz > 0.80 && ly > 0.10) return 'nose';
  return 'body';
}

/** 主展示位的 3D 刘看山：GLB 官方模型 + 骨架驱动的整体动作。 */
export function Avatar3D({
  state, talking, nodKey, wagKey, tracking, walking, focus,
  onFail, greetKey, outfitIndex = 0, onInteract,
}: Avatar3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const animatorRef = useRef<FoxAnimator | null>(null);
  const rigRef = useRef<FoxRig | null>(null);
  const outfitGroupRef = useRef<THREE.Group | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  // 每帧要读的最新状态，都放在 ref 里，避免重建场景
  const live = useRef({ state, talking, walking, tracking, focus });
  live.current = { state, talking, walking, tracking, focus };
  const interactRef = useRef(onInteract);
  interactRef.current = onInteract;
  const outfitRef = useRef(outfitIndex);
  outfitRef.current = outfitIndex;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'default' });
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
    rigRef.current = rig;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearAlpha(0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40);
    camera.position.set(0, -0.06, 7.1);
    camera.lookAt(0, -0.06, 0);

    // 柔和环境光 + 一盏方向光
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd8ddd4, 1.5));
    const key = new THREE.DirectionalLight(0xfff8ee, 1.35);
    key.position.set(1.6, 2.6, 3.2);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe9f2, 0.6);
    fill.position.set(-2, 1.2, 1.4);
    scene.add(fill);

    rig.root.scale.setScalar(0.98);
    scene.add(rig.root);

    if (import.meta.env.DEV) {
      (window as unknown as { __kanshan?: { rig: FoxRig; scene: THREE.Scene; camera: THREE.PerspectiveCamera } }).__kanshan = { rig, scene, camera };
    }

    // 一小片地面软影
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

    /* ---------- 加载官方 GLB：隐藏手搓可见几何，用 GLB 作为主体 ---------- */
    let glbGroup: THREE.Group | null = null;
    let disposed = false;
    loadLiukanshan()
      .then((group) => {
        if (disposed) {
          disposeGlb(group);
          return;
        }
        glbGroup = group;
        // 隐藏手搓可见几何（保留骨架与 outfit 挂件）；GLB 挂到 face 下跟随点头/注视。
        rig.body.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          // 保留造型挂件子树
          let p: THREE.Object3D | null = obj;
          while (p) {
            if (p === rig.outfit) return;
            p = p.parent;
          }
          obj.visible = false;
        });
        rig.face.add(group);
        // 造型若已选，重新挂一次（outfit 挂件保持可见）
        if (outfitRef.current > 0) {
          if (outfitGroupRef.current) {
            disposeOutfit(outfitGroupRef.current);
            outfitGroupRef.current = null;
          }
          outfitGroupRef.current = applyOutfit(rig, outfitRef.current);
        }
      })
      .catch((err) => {
        if (import.meta.env.DEV) console.warn('[kanshan] GLB 加载失败，使用手搓模型降级', err);
        // 加载失败：手搓几何保持可见，动画照常
      });

    if (outfitRef.current > 0 && !glbGroup) {
      outfitGroupRef.current = applyOutfit(rig, outfitRef.current);
    }

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const applyScale = () => {
      animator.setMotionScale(reduceQuery.matches ? 0.3 : 1);
    };
    applyScale();
    reduceQuery.addEventListener?.('change', applyScale);

    const resize = () => {
      const w = host.clientWidth || 128;
      const h = host.clientHeight || 166;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = w / h < 0.72 ? 7.1 : 6.6;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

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

    /* ---------- 点击部位检测：优先射 GLB，按命中点局部坐标判断 ---------- */
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdc, camera);
      let zone: ClickZone = 'body';
      if (glbGroup) {
        const hits = raycaster.intersectObject(glbGroup, true);
        if (hits.length) {
          const local = glbGroup.worldToLocal(hits[0].point.clone());
          zone = zoneFromLocal(local.x, local.y, local.z);
        }
      } else {
        const hits = raycaster.intersectObjects(rig.clickTargets, false);
        if (hits.length) zone = hits[0].object.userData.zone as ClickZone;
      }
      const combo = animator.interact(zone);
      interactRef.current?.(zone, combo);
    };
    canvas.addEventListener('click', onClick);

    let pageVisible = document.visibilityState === 'visible';
    let onScreen = true;
    const onVisibility = () => { pageVisible = document.visibilityState === 'visible'; };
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
      animator.setState(s.state);
      animator.setTalking(s.talking);
      animator.setFocus(!!s.focus);
      rig.root.position.y = s.walking ? Math.sin(clock * 3.4) * 0.035 : 0;
      animator.update(dt, clock);
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointer);
      canvas.removeEventListener('click', onClick);
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost as EventListener);
      reduceQuery.removeEventListener?.('change', applyScale);
      ro.disconnect();
      io.disconnect();
      animatorRef.current = null;
      if (outfitGroupRef.current) {
        disposeOutfit(outfitGroupRef.current);
        outfitGroupRef.current = null;
      }
      if (glbGroup) disposeGlb(glbGroup);
      disposeRig(rig);
      rigRef.current = null;
      shadowTex.dispose();
      (shadow.material as THREE.Material).dispose();
      shadow.geometry.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { animatorRef.current?.setState(state); }, [state]);
  useEffect(() => { a11ySetFocus(animatorRef.current, focus); }, [focus]);
  useEffect(() => { if (nodKey) animatorRef.current?.nod(); }, [nodKey]);
  useEffect(() => { if (wagKey) animatorRef.current?.wag(); }, [wagKey]);
  useEffect(() => { if (greetKey) animatorRef.current?.greet(); }, [greetKey]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    if (outfitGroupRef.current) {
      disposeOutfit(outfitGroupRef.current);
      outfitGroupRef.current = null;
    }
    if (outfitIndex > 0) outfitGroupRef.current = applyOutfit(rig, outfitIndex);
  }, [outfitIndex]);

  useEffect(() => () => animatorRef.current?.setTalking(false), []);

  return <div ref={hostRef} className="kanshan-canvas" aria-hidden="true" />;
}

function a11ySetFocus(a: FoxAnimator | null, on: boolean | undefined): void {
  a?.setFocus(!!on);
}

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
