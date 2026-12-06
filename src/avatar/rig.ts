import * as THREE from 'three';

/**
 * 刘看山 3D 模型——按官方三视图（正面 / 侧面 / 背面）复刻。
 *
 * 官方最关键、最容易被做错的三点：
 * 1. 身体是「上窄下宽、底部收圆」的水滴形，不是直筒。
 * 2. 鼻子是占据脸中央的巨大黑球，从侧面看明显前凸；眼睛被挤到两侧，很小。
 * 3. 手臂是弯曲的黑管，末端三指；耳朵是长尖耳，中间留 V 形凹。
 *
 * 比例来自官方三视图实测（角色总高约 425px，耳尖到脚底）：
 *   耳朵 ≈ 100px(0.60) / 身体 ≈ 240px(1.44) / 腿 ≈ 85px(0.51)，总高映射 2.55。
 * 全部用基础几何体搭，不依赖外部 GLB。
 */

export type ClickZone = 'nose' | 'eye' | 'ear' | 'tail' | 'head' | 'body';

export interface FoxRig {
  root: THREE.Group;
  body: THREE.Group;
  face: THREE.Group;
  head: THREE.Group;
  eyeL: THREE.Mesh;
  eyeR: THREE.Mesh;
  earL: THREE.Group;
  earR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  tail: THREE.Group;
  nose: THREE.Mesh;
  muzzle: THREE.Mesh;
  mouth: THREE.Mesh;
  clickTargets: THREE.Object3D[];
  outfit: THREE.Group;
  mats: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

const WHITE = 0xf9f8f3;
const BLACK = 0x1c1c19;

/** 哑光软陶质感：高粗糙度、平滑法线，不做平面着色。 */
function clay(color: number, rough = 0.92) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function blob(r: number, sx = 1, sy = 1, sz = 1, seg = 24) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(10, Math.round(seg * 0.72)));
  g.scale(sx, sy, sz);
  return g;
}

/**
 * 身体侧影（半径 r，高度 y），从下往上给，Lathe 才会把法线朝外。
 * 官方正面：底部收圆 → 下腹最宽 → 向上缓慢收窄 → 肩 → 头顶窄。
 */
const PROFILE: [number, number][] = [
  [0.00, -0.780],
  [0.20, -0.775],
  [0.32, -0.745],
  [0.42, -0.690],
  [0.48, -0.600],
  [0.515, -0.480],
  [0.520, -0.360],
  [0.505, -0.220],
  [0.475, -0.080],
  [0.435, 0.060],
  [0.380, 0.180],
  [0.300, 0.290],
  [0.205, 0.380],
  [0.110, 0.445],
  [0.000, 0.475],
];

export function buildFox(): FoxRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const take = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const white = clay(WHITE);
  const black = clay(BLACK, 0.62);
  mats.push(white, black);

  const clickTargets: THREE.Object3D[] = [];
  const mark = (obj: THREE.Object3D, zone: ClickZone) => {
    obj.userData.zone = zone;
    clickTargets.push(obj);
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  /* ---------- 身体：上窄下宽的水滴形，平滑着色 ---------- */
  const points = PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const shell = new THREE.Mesh(take(new THREE.LatheGeometry(points, 56)), white);
  shell.scale.z = 0.82; // 官方侧面比正面略窄，是那只的厚度感
  mark(shell, 'body');
  body.add(shell);

  /* ---------- 头部组：歪头时口鼻、鼻、眼、耳一起动 ---------- */
  const face = new THREE.Group();
  face.position.y = -0.04;
  body.add(face);

  /* 口鼻部：侧面图里从身体前上方伸出的白色圆润凸起，是鼻子的底座。 */
  const muzzle = new THREE.Mesh(take(blob(1, 0.235, 0.205, 0.235, 26)), white);
  muzzle.position.set(0, 0.015, 0.30);
  mark(muzzle, 'head');
  face.add(muzzle);

  /* 鼻子：官方识别度最高的特征——占据脸中央的巨大黑球，明显前凸。
     半径 0.235 ≈ 身体最宽半宽 0.52 的 45%，正面看直径接近身体宽的一半。 */
  const nose = new THREE.Mesh(take(blob(1, 0.235, 0.225, 0.225, 32)), black);
  nose.position.set(0, 0.055, 0.470);
  mark(nose, 'nose');
  face.add(nose);

  /* 嘴：官方正面没有嘴，只在吐字时从鼻子下方露出一点点。 */
  const mouth = new THREE.Mesh(take(blob(0.03, 1.5, 0.5, 0.4, 12)), black);
  mouth.position.set(0, -0.155, 0.40);
  mouth.visible = false;
  face.add(mouth);

  /* 眼睛：两颗小竖椭圆，被大鼻子挤到两侧略偏上；侧面看只剩一颗。
     z 必须放到口鼻部表面之外，否则会被白色球体挡住看不见。
     另加一个透明的大点击代理，眼睛太小直接用它检测不到。 */
  const makeEye = (side: number) => {
    const eye = new THREE.Mesh(take(blob(1, 0.032, 0.044, 0.026, 18)), black);
    eye.position.set(side * 0.325, 0.185, 0.470);
    face.add(eye);

    const hit = new THREE.Mesh(
      take(blob(0.09, 1, 1.2, 0.5, 10)),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    mats.push(hit.material as THREE.Material);
    hit.position.copy(eye.position);
    hit.position.z += 0.01;
    mark(hit, 'eye');
    face.add(hit);
    return eye;
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  /* 耳朵：尖顶、圆底、有厚度的立体锥，根部埋进头顶；两只之间留 V 形凹。 */
  const makeEar = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * 0.235, 0.400, -0.02);
    group.rotation.z = -side * 0.10;
    group.rotation.x = -0.10;

    const earProfile: [number, number][] = [
      [0.150, 0.00],
      [0.163, 0.045],
      [0.150, 0.115],
      [0.118, 0.215],
      [0.078, 0.330],
      [0.038, 0.455],
      [0.012, 0.560],
      [0.000, 0.600],
    ];
    const pts = earProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const ear = new THREE.Mesh(take(new THREE.LatheGeometry(pts, 20)), white);
    ear.scale.z = 0.72;
    mark(ear, 'ear');
    group.add(ear);
    face.add(group);
    return group;
  };
  const earL = makeEar(-1);
  const earR = makeEar(1);

  /* 手臂：一根弯曲的黑管，末端掌球 + 三根小指。
     官方侧面图里手臂外张再内收，末端三指清晰可见。 */
  const armTop = 0.075;
  const armBottom = -0.660;
  const armLen = armTop - armBottom;
  const makeArm = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * 0.415, armTop, 0.0);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.055, -armLen * 0.26, 0.02),
      new THREE.Vector3(side * 0.072, -armLen * 0.58, 0.01),
      new THREE.Vector3(side * 0.040, -armLen * 0.88, 0.03),
      new THREE.Vector3(side * 0.012, -armLen, 0.04),
    ]);
    const arm = new THREE.Mesh(take(new THREE.TubeGeometry(curve, 18, 0.036, 10, false)), black);
    mark(arm, 'body');
    group.add(arm);

    const paw = new THREE.Mesh(take(blob(0.045, 1, 1.05, 0.9, 14)), black);
    paw.position.set(side * 0.012, -armLen, 0.04);
    mark(paw, 'body');
    group.add(paw);

    for (let i = -1; i <= 1; i++) {
      const finger = new THREE.Mesh(take(blob(0.014, 0.9, 1.7, 0.9, 10)), black);
      finger.position.set(side * 0.012 + i * 0.026, -armLen - 0.036, 0.055);
      finger.rotation.z = i * 0.20;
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
    const legTop = -0.760;
    const legBottom = -1.180;
    const leg = new THREE.Mesh(
      take(new THREE.CylinderGeometry(0.055, 0.057, legTop - legBottom, 14)),
      black,
    );
    leg.position.set(side * 0.185, (legTop + legBottom) / 2, 0.01);
    mark(leg, 'body');
    body.add(leg);

    const foot = new THREE.Mesh(take(blob(1, 0.086, 0.058, 0.125, 16)), black);
    foot.position.set(side * 0.185, -1.205, 0.055);
    mark(foot, 'body');
    body.add(foot);
  }

  /* 尾巴：背面图里在身体后下方中央的一颗白球。 */
  const tail = new THREE.Group();
  tail.position.set(0, -0.560, -0.475);
  body.add(tail);
  const tailBall = new THREE.Mesh(take(blob(0.145, 1, 1.05, 0.92, 18)), white);
  mark(tailBall, 'tail');
  tail.add(tailBall);

  /* 换装挂点：跟随身体呼吸，配饰挂在这里。 */
  const outfit = new THREE.Group();
  body.add(outfit);

  return {
    root, body, face, head: face,
    eyeL, eyeR, earL, earR, armL, armR, tail,
    nose, muzzle, mouth, clickTargets, outfit, mats, geos,
  };
}

export function disposeRig(rig: FoxRig): void {
  rig.geos.forEach((g) => g.dispose());
  rig.mats.forEach((m) => m.dispose());
}
