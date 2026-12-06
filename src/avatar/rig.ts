import * as THREE from 'three';

/**
 * 刘看山 3D 模型——按官方三视图（正面 / 侧面 / 背面）一比一还原。
 *
 * 与旧版的关键差别：
 * - 侧面图上口鼻部从身体明显前凸，黑鼻子是最前端的圆球；旧版把鼻子嵌在脸上，是扁的。
 * - 耳朵是尖顶、圆底、有厚度的立体耳；旧版是薄片挤出。
 * - 身体用平滑着色（官方是哑光软陶，不是低多边形棱面）。
 * - 手臂是一根微微弯曲的黑管，末端三根小指；旧版是直圆柱加一个球。
 * - 尾巴在背面图里是身体下方中央的一颗白球，位置比旧版更靠下、更靠外。
 *
 * 坐标换算：沿用原图 648×1095 的像素量法，S 让耳尖到脚底正好 2.55 世界单位。
 * 全部用基础几何体搭，不依赖外部 GLB：`npm i && npm run dev` 就能跑，断网也有形象。
 */

export type ClickZone = 'nose' | 'eye' | 'ear' | 'tail' | 'head' | 'body';

export interface FoxRig {
  root: THREE.Group;
  /** 整体：呼吸、下沉、前倾都作用在它上面。 */
  body: THREE.Group;
  /** 五官（口鼻、眼、鼻、嘴）：歪头与注视作用在它上面。 */
  face: THREE.Group;
  /** face 的别名，语义化用。 */
  head: THREE.Group;
  eyeL: THREE.Mesh;
  eyeR: THREE.Mesh;
  earL: THREE.Group;
  earR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  tail: THREE.Group;
  /** 可点击部位：射线检测只对这些网格做。 */
  nose: THREE.Mesh;
  muzzle: THREE.Mesh;
  mouth: THREE.Mesh;
  clickTargets: THREE.Object3D[];
  /** 换装挂点：配饰都挂在它下面，跟随身体呼吸。 */
  outfit: THREE.Group;
  mats: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

const WHITE = 0xfaf9f5;
const BLACK = 0x1e1e1b;

/** 原图 → 世界坐标：耳尖到脚底 1068px 对应 2.55，中心线 y=544、x=324。 */
const S = 2.55 / 1068;
const Y = (px: number) => (544 - px) * S;
/** 以中轴为 0 的横向坐标。 */
const X = (px: number) => px * S;

/** 哑光软陶质感：高粗糙度、不做平面着色，让法线平滑过渡。 */
function clay(color: number, rough = 0.92) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function blob(r: number, sx = 1, sy = 1, sz = 1, seg = 20) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(10, Math.round(seg * 0.72)));
  g.scale(sx, sy, sz);
  return g;
}

/**
 * 身体侧影（正面量的半宽 px，行号 y）。从下往上给，Lathe 才会把法线朝外。
 * 上窄下宽、底部收圆——和官方正面图一致。
 */
const PROFILE: [number, number][] = [
  [0, 866],
  [120, 860],
  [182, 846],
  [216, 820],
  [232, 780],
  [236, 720],
  [236, 660],
  [236, 600],
  [236, 540],
  [234, 480],
  [228, 420],
  [224, 360],
  [220, 300],
  [212, 240],
  [186, 200],
  [140, 180],
  [70, 160],
  [30, 152],
  [0, 150],
];

export function buildFox(): FoxRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const take = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const white = clay(WHITE);
  const black = clay(BLACK, 0.58);
  mats.push(white, black);

  const clickTargets: THREE.Object3D[] = [];
  const mark = (obj: THREE.Object3D, zone: ClickZone) => {
    obj.userData.zone = zone;
    clickTargets.push(obj);
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  /* ---------- 身体：旋转体，平滑着色 ---------- */
  const points = PROFILE.map(([r, y]) => new THREE.Vector2(X(r), Y(y)));
  const shell = new THREE.Mesh(take(new THREE.LatheGeometry(points, 52)), white);
  shell.scale.z = 0.88; // 官方侧面比正面略窄，是那只的厚度感
  mark(shell, 'body');
  body.add(shell);

  /* ---------- 头部组：歪头时口鼻、鼻、眼、耳一起动 ---------- */
  const face = new THREE.Group();
  body.add(face);

  /* 口鼻部：侧面图里从身体前上方伸出的白色圆润凸起。
     它是鼻子的"底座"，也是正面图里鼻子两侧那圈白。 */
  const muzzle = new THREE.Mesh(take(blob(1, X(96), X(84), 0.27, 26)), white);
  muzzle.position.set(0, Y(356), 0.47);
  mark(muzzle, 'head');
  face.add(muzzle);

  /* 鼻子：官方是端正的黑圆球，位于口鼻部最前端、明显前凸。
     半径按正面图量到的 ~186px 直径，z 放到口鼻部外面。 */
  const nose = new THREE.Mesh(take(blob(1, X(86), X(84), X(80), 28)), black);
  nose.position.set(0, Y(372), 0.69);
  mark(nose, 'nose');
  face.add(nose);

  /* 嘴：官方正面没有嘴，只在吐字时从鼻子下方露出一点点。 */
  const mouth = new THREE.Mesh(take(blob(0.032, 1.6, 0.5, 0.4, 12)), black);
  mouth.position.set(0, Y(452), 0.52);
  mouth.visible = false;
  face.add(mouth);

  /* 眼睛：正面两颗小竖椭圆，位于鼻子两侧略偏上；侧面看只剩一颗。 */
  const makeEye = (side: number) => {
    const eye = new THREE.Mesh(take(blob(1, X(13), X(19), 0.05, 18)), black);
    eye.position.set(side * X(152), Y(314), 0.47);
    mark(eye, 'eye');
    face.add(eye);
    return eye;
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  /* 耳朵：尖顶圆底的立体锥，根部埋进头顶。
     用 Lathe 旋转轮廓，侧面看也是尖的，不是薄片。 */
  const makeEar = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * X(100), Y(158), -0.03);
    group.rotation.z = -side * 0.045;
    group.rotation.x = -0.12; // 微微向后，和官方侧面图一致

    // 轮廓：半径从底到尖递减，底部圆润
    const earProfile: [number, number][] = [
      [0.125, 0],
      [0.152, 0.03],
      [0.148, 0.075],
      [0.118, 0.145],
      [0.078, 0.215],
      [0.035, 0.275],
      [0.008, 0.305],
      [0, 0.315],
    ];
    const pts = earProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const ear = new THREE.Mesh(take(new THREE.LatheGeometry(pts, 18)), white);
    ear.scale.z = 0.78;
    mark(ear, 'ear');
    group.add(ear);
    face.add(group);
    return group;
  };
  const earL = makeEar(-1);
  const earR = makeEar(1);

  /* 手臂：一根微微弯曲的黑管，末端一个掌球 + 三根小指。
     官方侧面图里手臂是弯的，末端三指清晰可见。 */
  const armLen = Y(510) - Y(818);
  const makeArm = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * X(266), Y(508), 0.015);
    group.rotation.z = side * 0.05;

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.015, -armLen * 0.3, 0.025),
      new THREE.Vector3(side * 0.008, -armLen * 0.66, 0.012),
      new THREE.Vector3(0, -armLen * 0.93, 0.018),
    ]);
    const arm = new THREE.Mesh(take(new THREE.TubeGeometry(curve, 14, X(30), 9, false)), black);
    mark(arm, 'body');
    group.add(arm);

    // 掌球
    const paw = new THREE.Mesh(take(blob(X(36), 0.95, 1.05, 0.9, 14)), black);
    paw.position.set(0, -armLen * 0.96, 0.02);
    mark(paw, 'body');
    group.add(paw);

    // 三根小指：从掌球向下、略微张开
    for (let i = -1; i <= 1; i++) {
      const finger = new THREE.Mesh(take(blob(X(11), 0.9, 1.5, 0.9, 10)), black);
      finger.position.set(i * X(19), -armLen * 1.06 - (i === 0 ? 0.012 : 0), 0.03);
      finger.rotation.z = i * 0.22;
      mark(finger, 'body');
      group.add(finger);
    }

    body.add(group);
    return group;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  /* 腿脚：黑色圆柱 + 圆润脚掌，正面图脚掌朝前。 */
  for (const side of [-1, 1]) {
    const legTop = Y(858);
    const legBottom = Y(1030);
    const leg = new THREE.Mesh(
      take(new THREE.CylinderGeometry(X(32), X(33), legTop - legBottom, 12)),
      black,
    );
    leg.position.set(side * X(108), (legTop + legBottom) / 2, 0.01);
    mark(leg, 'body');
    body.add(leg);

    const foot = new THREE.Mesh(take(blob(X(50), 1.18, 0.66, 1.5, 16)), black);
    foot.position.set(side * X(108), Y(1042), 0.06);
    mark(foot, 'body');
    body.add(foot);
  }

  /* 尾巴：背面图里在身体下方中央偏后的一颗白球。 */
  const tail = new THREE.Group();
  tail.position.set(0, Y(706), -0.55);
  body.add(tail);
  const tailBall = new THREE.Mesh(take(blob(0.125, 1, 1.08, 0.92, 16)), white);
  mark(tailBall, 'tail');
  tail.add(tailBall);

  /* 换装挂点：跟随身体呼吸，配饰挂在这里。 */
  const outfit = new THREE.Group();
  body.add(outfit);

  return {
    root,
    body,
    face,
    head: face,
    eyeL,
    eyeR,
    earL,
    earR,
    armL,
    armR,
    tail,
    nose,
    muzzle,
    mouth,
    clickTargets,
    outfit,
    mats,
    geos,
  };
}

export function disposeRig(rig: FoxRig): void {
  rig.geos.forEach((g) => g.dispose());
  rig.mats.forEach((m) => m.dispose());
}
