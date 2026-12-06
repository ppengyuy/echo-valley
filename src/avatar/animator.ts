import type { ClickZone, FoxRig } from './rig';

/** 刘看山此刻处在哪种轻姿态里。由心情、输入状态与交互共同决定。 */
export type VisualState = 'idle' | 'listening' | 'thinking' | 'comfort' | 'proud';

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
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** 与帧率无关的平滑：rate 越大跟得越快。 */
const damp = (a: number, b: number, rate: number, dt: number) =>
  lerp(a, b, 1 - Math.exp(-rate * dt));
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** 一次性小动作的剩余时间（秒）。 */
interface OneShots {
  blink: number;
  nod: number;
  wave: number;
  wag: number;
  /** 点鼻子：鼻子弹性压缩 + 歪头。 */
  boop: number;
  /** 摸头：耳朵抖 + 眯眼。 */
  pat: number;
  /** 拉耳朵：耳朵拉长再弹回。 */
  earPull: number;
  /** 摸尾巴：尾巴快速摇 + 身体轻扭。 */
  tailTouch: number;
  /** 无聊自玩：追尾巴 / 打哈欠，间隔随机触发。 */
  selfPlay: number;
  selfPlayKind: 'chase' | 'yawn';
}

export class FoxAnimator {
  private cur = { ...POSES.idle };
  private target: Pose = { ...POSES.idle };
  private state: VisualState = 'idle';
  private talking = false;
  private nextBlink = 2 + Math.random() * 3;
  private pointer = { x: 0, y: 0 };
  private pointerOn = false;
  /** 1 = 正常幅度，0 = 几乎静止（减少动态效果时）。 */
  private scale = 1;
  /** 专注模式：动作压到很小，只留呼吸与偶尔眨眼，不打扰学习。 */
  private focus = false;
  /** 连续点击计数：到第 5 次触发彩蛋。 */
  private clickCombo = 0;
  private comboTimer = 0;
  /** 距上次交互的秒数，用于触发无聊自玩。 */
  private idleSeconds = 0;
  private nextSelfPlay = 12 + Math.random() * 10;

  private one: OneShots = {
    blink: 0, nod: 0, wave: 0, wag: 0,
    boop: 0, pat: 0, earPull: 0, tailTouch: 0,
    selfPlay: 0, selfPlayKind: 'chase',
  };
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

  setFocus(on: boolean): void {
    this.focus = on;
  }

  /** 点一下：眨眼 + 歪头 + 轻挥前爪。 */
  greet(): void {
    this.one.blink = 0.34;
    this.one.wave = 1.5;
    this.one.nod = 0.9;
    this.touch();
  }

  blink(): void {
    this.one.blink = 0.28;
    this.touch();
  }

  nod(): void {
    this.one.nod = 1.0;
    this.touch();
  }

  wave(): void {
    this.one.wave = 1.3;
    this.touch();
  }

  wag(): void {
    this.one.wag = 1.4;
    this.touch();
  }

  /** 点身体任意位置：按部位给反馈，第 5 次触发彩蛋。返回是否触发了彩蛋。 */
  interact(zone: ClickZone): boolean {
    this.touch();
    this.clickCombo += 1;
    this.comboTimer = 1.6;
    if (this.clickCombo >= 5) {
      this.clickCombo = 0;
      this.one.selfPlay = 1.6;
      this.one.selfPlayKind = 'chase';
      this.one.wave = 1.3;
      return true;
    }
    switch (zone) {
      case 'nose':
        this.one.boop = 0.7;
        this.one.nod = 0.7;
        break;
      case 'eye':
        this.one.blink = 0.32;
        break;
      case 'ear':
        this.one.earPull = 0.85;
        break;
      case 'tail':
        this.one.tailTouch = 1.2;
        break;
      case 'head':
        this.one.pat = 0.9;
        this.one.blink = 0.4;
        break;
      default:
        this.one.nod = 0.55;
        this.one.wave = 0.7;
    }
    return false;
  }

  /** 记录一次用户交互，重置无聊计时。 */
  private touch(): void {
    this.idleSeconds = 0;
    this.nextSelfPlay = 12 + Math.random() * 10;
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
    // 专注模式把幅度压到 0.35，但保留呼吸——完全静止反而像卡住。
    const s = this.scale * (this.focus ? 0.35 : 1);

    // 姿态本身用平滑过渡，切换像 Cross Fade，不会硬跳
    for (const key of Object.keys(this.target) as (keyof Pose)[]) {
      this.cur[key] = damp(this.cur[key], this.target[key], 4.5, step);
    }
    const p = this.cur;

    // 交互计时
    if (this.comboTimer > 0) {
      this.comboTimer -= step;
      if (this.comboTimer <= 0) this.clickCombo = 0;
    }
    this.idleSeconds += step;
    if (this.idleSeconds > this.nextSelfPlay && this.one.selfPlay <= 0 && !this.focus) {
      this.one.selfPlay = 1.8;
      this.one.selfPlayKind = Math.random() < 0.5 ? 'chase' : 'yawn';
      this.nextSelfPlay = 14 + Math.random() * 12;
    }

    // 眨眼：先快闭，再慢一点睁开
    this.nextBlink -= step;
    if (this.nextBlink <= 0) {
      this.one.blink = 0.26;
      this.nextBlink = (this.focus ? 4 : 2.6) + Math.random() * 4.4;
    }
    let blinkClose = 0;
    if (this.one.blink > 0) {
      this.one.blink -= step;
      const t = 1 - this.one.blink / 0.34;
      blinkClose = t < 0.45 ? t / 0.45 : Math.max(0, 1 - (t - 0.45) / 0.55);
    }
    // 摸头 / 打哈欠：眼睛眯成一条缝
    let squint = 0;
    if (this.one.pat > 0) {
      this.one.pat -= step;
      squint = Math.sin(Math.PI * clamp(1 - this.one.pat / 0.9, 0, 1)) * 0.55;
    }
    if (this.one.selfPlay > 0 && this.one.selfPlayKind === 'yawn') {
      const t = 1 - this.one.selfPlay / 1.8;
      squint = Math.max(squint, Math.sin(Math.PI * clamp(t, 0, 1)) * 0.7);
    }

    const eyeOpen = Math.max(0.06, 1 - Math.max(blinkClose, squint) * 0.95);

    // 点头：一次 0.9s 的余弦
    let nodX = 0;
    if (this.one.nod > 0) {
      this.one.nod -= step;
      const t = 1 - this.one.nod / 1.0;
      nodX = Math.sin(Math.PI * clamp(t, 0, 1)) * 0.22;
    }

    // 挥手：抬起来、左右摆三次、放下
    let waveZ = 0;
    if (this.one.wave > 0) {
      this.one.wave -= step;
      const t = 1 - this.one.wave / 1.5;
      const raise = t < 0.25 ? t / 0.25 : t > 0.78 ? (1 - t) / 0.22 : 1;
      waveZ = -raise * (1.05 + Math.sin(t * Math.PI * 6) * 0.22);
    }

    // 摇尾巴：在基准幅度上叠加一阵
    let wagBoost = 0;
    if (this.one.wag > 0) {
      this.one.wag -= step;
      wagBoost = Math.sin(Math.PI * (1 - this.one.wag / 1.4)) * 0.5;
    }
    if (this.one.tailTouch > 0) {
      this.one.tailTouch -= step;
      wagBoost = Math.max(wagBoost, Math.sin(Math.PI * (1 - this.one.tailTouch / 1.2)) * 0.9);
    }

    // 点鼻子：鼻子弹性压缩（ squash & stretch）
    let noseSquash = 0;
    if (this.one.boop > 0) {
      this.one.boop -= step;
      const t = 1 - this.one.boop / 0.7;
      noseSquash = Math.sin(Math.PI * clamp(t, 0, 1)) * 0.28;
    }

    // 拉耳朵：先拉长再弹回
    let earStretch = 0;
    if (this.one.earPull > 0) {
      this.one.earPull -= step;
      const t = 1 - this.one.earPull / 0.85;
      earStretch = Math.sin(Math.PI * clamp(t, 0, 1)) * 0.32;
    }

    // 无聊自玩 / 彩蛋：追尾巴 = 身体左右扭 + 尾巴快摇
    let selfTwist = 0;
    if (this.one.selfPlay > 0) {
      this.one.selfPlay -= step;
      const t = 1 - this.one.selfPlay / 1.8;
      if (this.one.selfPlayKind === 'chase') {
        selfTwist = Math.sin(t * Math.PI * 4) * 0.12 * (1 - t);
        wagBoost = Math.max(wagBoost, 0.6 * (1 - t));
      }
    }

    // 说话：嘴部三档近似开合
    const talkTarget = this.talking
      ? 0.45 + 0.4 * Math.abs(Math.sin(time * 7.1) * Math.sin(time * 2.3))
      : 0;
    this.mouth = damp(this.mouth, talkTarget, 14, step);

    // 呼吸
    const breath = Math.sin((time / p.breathCycle) * Math.PI * 2) * p.breath * s;
    rig.body.position.y = p.bodyDrop * s + breath;
    rig.body.scale.set(1 + breath * 0.35, 1 + breath, 1 + breath * 0.35);
    rig.body.rotation.z = p.bodyRoll * s + selfTwist;
    rig.body.rotation.x = (nodX * 0.6 + p.headPitch * 0.35) * s;

    // 五官：轻微歪头 + 注视（点鼻子时多加一点歪）
    const lookY = this.pointerOn ? clamp(this.pointer.x, -1, 1) * 0.3 * s : 0;
    const lookX = this.pointerOn ? clamp(this.pointer.y, -1, 1) * 0.12 * s : 0;
    rig.face.rotation.x = (p.headPitch + nodX * 0.6) * s + lookX;
    rig.face.rotation.z = p.headRoll * s + selfTwist * 0.5 + noseSquash * 0.3;
    rig.face.rotation.y = lookY;
    rig.face.position.x = lookY * 0.12;

    // 眼睛（眨眼 = 纵向压扁成一条线）
    const eyeScaleY = 0.16 + 0.84 * eyeOpen;
    rig.eyeL.scale.y = eyeScaleY;
    rig.eyeR.scale.y = eyeScaleY;

    // 鼻子：点一下压扁回弹
    rig.nose.scale.set(1 + noseSquash * 0.5, 1 - noseSquash, 1 + noseSquash * 0.5);

    // 耳朵：竖起 + 拉长
    const perk = p.earPerk * s;
    const stretch = earStretch * s;
    rig.earL.rotation.z = -0.045 - perk * 0.12 + stretch * 0.18;
    rig.earR.rotation.z = 0.045 + perk * 0.12 - stretch * 0.18;
    rig.earL.rotation.x = -0.12 - perk * 0.2;
    rig.earR.rotation.x = -0.12 - perk * 0.2;
    rig.earL.scale.set(1 - stretch * 0.2, 1 + stretch, 1);
    rig.earR.scale.set(1 - stretch * 0.2, 1 + stretch, 1);

    // 胳膊：垂着，挥手时抬起来
    const armBase = p.armDrop * s;
    rig.armL.rotation.z = -0.05 + armBase;
    rig.armR.rotation.z = 0.05 - armBase - waveZ * (0.9 * s + 0.1);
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
