import type { FoxRig } from './rig';

/** 刘看山此刻处在哪种轻姿态里。由心情、输入状态与交互共同决定。 */
export type VisualState = 'idle' | 'listening' | 'thinking' | 'comfort' | 'proud' | 'sleepy';

interface Pose {
  /** 头部俯仰（负值抬头）。 */
  headPitch: number;
  /** 头部左右歪。 */
  headRoll: number;
  /** 身体前倾 / 后仰。 */
  bodyRoll: number;
  /** 身体下沉（坐得更低）。 */
  bodyDrop: number;
  /** 耳朵竖起程度：0 自然，1 完全立起，负值则向外塔拉。 */
  earPerk: number;
  /** 尾巴根部抬起。 */
  tailLift: number;
  /** 尾巴摆幅（呼吸式每秒摆几次的基准）。 */
  tailAmp: number;
  /** 手臂下垂角度增量（挥手时单独覆盖）。 */
  armDrop: number;
  /** 呼吸幅度。 */
  breath: number;
  /** 呼吸周期（秒）。 */
  breathCycle: number;
}

const POSES: Record<VisualState, Pose> = {
  // 平静陪伴：坐姿放松、眼神柔和
  idle: { headPitch: 0.02, headRoll: 0, bodyRoll: 0, bodyDrop: 0, earPerk: 0, tailLift: 0.02, tailAmp: 0.09, armDrop: 0, breath: 0.018, breathCycle: 4.6 },
  // 在听：头轻歪、耳朵微竖
  listening: { headPitch: -0.03, headRoll: -0.1, bodyRoll: -0.02, bodyDrop: -0.01, earPerk: 0.5, tailLift: 0.03, tailAmp: 0.12, armDrop: 0, breath: 0.014, breathCycle: 5.4 },
  // 思考：头微前倾、前爪轻抬、动作短暂停顿
  thinking: { headPitch: 0.1, headRoll: 0.06, bodyRoll: 0.02, bodyDrop: 0.01, earPerk: 0.28, tailLift: 0.01, tailAmp: 0.05, armDrop: -0.32, breath: 0.01, breathCycle: 6 },
  // 安慰：身体微前倾、尾巴轻摆、耳朵稍稍向后
  comfort: { headPitch: 0.07, headRoll: -0.05, bodyRoll: 0.05, bodyDrop: 0.02, earPerk: -0.18, tailLift: -0.02, tailAmp: 0.16, armDrop: 0.06, breath: 0.012, breathCycle: 6.2 },
  // 被认可：脑袋微抬、尾巴轻摇
  proud: { headPitch: -0.09, headRoll: 0.03, bodyRoll: -0.02, bodyDrop: -0.015, earPerk: 0.7, tailLift: 0.08, tailAmp: 0.24, armDrop: 0, breath: 0.016, breathCycle: 4.2 },
  // 打盹：垂头、耳朵放松、几乎不动
  sleepy: { headPitch: 0.22, headRoll: -0.14, bodyRoll: 0.06, bodyDrop: 0.05, earPerk: -0.6, tailLift: -0.04, tailAmp: 0.02, armDrop: 0.04, breath: 0.022, breathCycle: 7.4 },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** 与帧率无关的平滑：rate 越大跟得越快。 */
const damp = (a: number, b: number, rate: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-rate * dt));

export class FoxAnimator {
  private cur = { ...POSES.idle };
  private target: Pose = { ...POSES.idle };
  private state: VisualState = 'idle';
  private talking = false;
  private blinkLeft = 0;
  private nextBlink = 2 + Math.random() * 3;
  private nodLeft = 0;
  private waveLeft = 0;
  private wagLeft = 0;
  private pointer = { x: 0, y: 0 };
  private pointerOn = false;
  /** 1 = 正常幅度，0 = 几乎静止（深夜 / 减少动态效果时）。 */
  private scale = 1;
  private mouth = 0;

  constructor(private rig: FoxRig) {
    this.rig.face.rotation.set(0, 0, 0);
  }

  setState(next: VisualState): void {
    if (next === this.state) return;
    this.state = next;
    this.target = { ...POSES[next] };
  }

  getState(): VisualState {
    return this.state;
  }

  setTalking(on: boolean): void {
    this.talking = on;
  }

  /** 点一下：眨眼 + 歪头 + 轻挥前爪。 */
  greet(): void {
    this.blinkLeft = 0.34;
    this.waveLeft = 1.5;
    this.nodLeft = 0.9;
  }

  blink(): void {
    this.blinkLeft = 0.28;
  }

  nod(): void {
    this.nodLeft = 1.0;
  }

  wave(): void {
    this.waveLeft = 1.3;
  }

  wag(): void {
    this.wagLeft = 1.4;
  }

  setPointer(x: number, y: number, on: boolean): void {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointerOn = on;
  }

  setMotionScale(scale: number): void {
    this.scale = Math.max(0, Math.min(1, scale));
  }

  update(dt: number, time: number): void {
    const rig = this.rig;
    const step = Math.min(dt, 0.05);
    const s = this.scale;

    // 姿态本身用平滑过渡，切换像 Cross Fade，不会硬跳
    for (const key of Object.keys(this.target) as (keyof Pose)[]) {
      this.cur[key] = damp(this.cur[key], this.target[key], 4.5, step);
    }
    const p = this.cur;

    // 眨眼：先快闭，再慢一点睁开；偶尔连眨两下
    this.nextBlink -= step;
    if (this.nextBlink <= 0) {
      this.blinkLeft = 0.26;
      this.nextBlink = 2.6 + Math.random() * 4.4;
    }
    let blinkClose = 0;
    if (this.blinkLeft > 0) {
      this.blinkLeft -= step;
      const t = 1 - this.blinkLeft / 0.26;
      blinkClose = t < 0.45 ? t / 0.45 : Math.max(0, 1 - (t - 0.45) / 0.55);
    }
    const sleepClose = this.state === 'sleepy' ? 1 : 0;
    const eyeOpen = Math.max(0.06, 1 - Math.max(blinkClose, sleepClose) * 0.95);

    // 点头：一次 0.9s 的余弦
    let nodX = 0;
    if (this.nodLeft > 0) {
      this.nodLeft -= step;
      const t = 1 - this.nodLeft / 1.0;
      nodX = Math.sin(Math.PI * Math.min(1, t)) * 0.22;
    }

    // 挥手：抬起来、左右摆三次、放下
    let waveZ = 0;
    if (this.waveLeft > 0) {
      this.waveLeft -= step;
      const t = 1 - this.waveLeft / 1.5;
      const raise = t < 0.25 ? t / 0.25 : t > 0.78 ? (1 - t) / 0.22 : 1;
      waveZ = -raise * (1.05 + Math.sin(t * Math.PI * 6) * 0.22);
    }

    // 摇尾巴：在基准幅度上叠加一阵
    let wagBoost = 0;
    if (this.wagLeft > 0) {
      this.wagLeft -= step;
      wagBoost = Math.sin(Math.PI * (1 - this.wagLeft / 1.4)) * 0.5;
    }

    // 说话：嘴部三档近似开合，按文字节奏切换
    const talkTarget = this.talking
      ? 0.45 + 0.4 * Math.abs(Math.sin(time * 7.1) * Math.sin(time * 2.3))
      : 0;
    this.mouth = damp(this.mouth, talkTarget, 14, step);

    // 呼吸
    const breath = Math.sin((time / p.breathCycle) * Math.PI * 2) * p.breath * s;
    rig.body.position.y = p.bodyDrop * s + breath;
    rig.body.scale.set(1 + breath * 0.35, 1 + breath, 1 + breath * 0.35);
    rig.body.rotation.z = p.bodyRoll * s;
    // 点头带着整个身子轻轻一沉，比只转五官更像活物
    rig.body.rotation.x = (nodX * 0.6 + p.headPitch * 0.35) * s;

    // 五官：轻微歪头 + 注视
    const lookY = this.pointerOn ? clamp(this.pointer.x, -1, 1) * 0.3 * s : 0;
    const lookX = this.pointerOn ? clamp(this.pointer.y, -1, 1) * 0.12 * s : 0;
    rig.face.rotation.x = (p.headPitch + nodX * 0.6) * s + lookX;
    rig.face.rotation.z = p.headRoll * s;
    rig.face.rotation.y = lookY;
    rig.face.position.x = lookY * 0.12;

    // 眼睛（眨眼 = 纵向压扁成一条线）
    const eyeScaleY = 0.16 + 0.84 * eyeOpen;
    rig.eyeL.scale.y = eyeScaleY;
    rig.eyeR.scale.y = eyeScaleY;

    // 耳朵：竖起 = 向内收、抬高（根部基准角度与模型一致）
    const perk = p.earPerk * s;
    rig.earL.rotation.z = -0.02 - perk * 0.12;
    rig.earR.rotation.z = 0.02 + perk * 0.12;
    rig.earL.rotation.x = -perk * 0.2;
    rig.earR.rotation.x = -perk * 0.2;

    // 胳膊：垂着，挥手时抬起来
    const armBase = p.armDrop * s;
    rig.armL.rotation.z = -0.06 + armBase;
    rig.armR.rotation.z = 0.06 - armBase - waveZ * (0.9 * s + 0.1);
    rig.armL.rotation.x = -armBase * 0.6;
    rig.armR.rotation.x = -waveZ * 0.4;

    // 尾巴：一个小团慢慢摆
    const amp = (p.tailAmp + wagBoost * 0.5) * s;
    rig.tail.rotation.z = Math.sin(time * 1.6) * amp * 1.6;
    rig.tail.rotation.x = p.tailLift * s + Math.sin(time * 1.2) * amp;

    // 嘴：平时藏着，说话时按节奏张开
    const openness = this.mouth * s;
    rig.mouth.visible = openness > 0.03;
    rig.mouth.scale.y = 0.6 + openness * 2.6;
    rig.mouth.scale.x = 1.5 + openness * 0.3;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
