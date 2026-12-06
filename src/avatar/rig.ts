import * as THREE from 'three';

/**
 * 刘看山模型——按官方三视图（正面 / 侧面 / 背面）逐视图复刻。
 *
 * 三视图读出的几何规格（上一版做错、这版照着做的地方）：
 * - 侧视图：有一条水平伸出的白色口鼻（吻部），黑鼻子是套在吻部前端的黑色圆帽，
 *   不是贴在圆脸前的一颗球。这是识别度最高、上一版完全漏掉的结构。
 * - 正视图：身体是竖直水滴形（上略窄、下腹最宽、底部收圆），宽高比约 0.6；
 *   鼻子是横向椭圆、占脸宽近一半；两颗小竖眼在鼻子两侧略上方；
 *   两只长尖耳从头顶长出、中间是浅 V 凹；手臂在身体两侧微外张、末端三指。
 * - 背视图：尾巴是偏左的一颗白球，在身体下方；两耳与身体连成一体。
 *
 * 坐标：脚底约 y=-1.22，耳尖约 y=0.95。全部基础几何体搭建，不依赖外部 GLB。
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

const WHITE = 0xfbfaf6;
const BLACK = 0x1d1d1a;

function clay(color: number, rough = 0.92) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
}

function blob(r: number, sx = 1, sy = 1, sz = 1, seg = 24) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(10, Math.round(seg * 0.72)));
  g.scale(sx, sy, sz);
  return g;
}

/**
 * 身体侧影（半径 r，高度 y），从下往上给。
 * 官方是「宽顶胶囊」：顶部是宽的平顶（两耳从平顶两侧长出），
 * 不是收成尖的水滴。宽度几乎全程恒定，只在底部收圆。
 * 按官方正面图实测：身宽/身高 ≈ 0.69，最宽在下腹。
 */
const PROFILE: [number, number][] = [
  [0.000, -0.810],
  [0.180, -0.805],
  [0.260, -0.798],
  [0.323, -0.790],
  [0.399, -0.724],
  [0.436, -0.658],
  [0.450, -0.593],
  [0.455, -0.527],
  [0.455, -0.461],
  [0.455, -0.395],
  [0.455, -0.330],
  [0.455, -0.264],
  [0.453, -0.198],
  [0.450, -0.132],
  [0.444, -0.067],
  [0.439, -0.001],
  [0.430, 0.065],
  [0.425, 0.131],
  [0.416, 0.196],
  [0.408, 0.262],
  [0.395, 0.328],
  [0.400, 0.394],
  [0.410, 0.450],
  [0.405, 0.500],
  [0.375, 0.535],
  [0.300, 0.560],
  [0.180, 0.575],
  [0.000, 0.580],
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
  // 耳朵锥面法线朝斜上，顶部方向光照射角度不同会显灰；
  // 用略亮的白抵消，保证耳朵和身体看起来同色。
  const earWhite = clay(0xffffff, 0.98);
  mats.push(white, black, earWhite);

  const clickTargets: THREE.Object3D[] = [];
  const mark = (obj: THREE.Object3D, zone: ClickZone) => {
    obj.userData.zone = zone;
    clickTargets.push(obj);
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  /* ---------- 身体：竖直水滴，平滑着色 ---------- */
  const points = PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const shell = new THREE.Mesh(take(new THREE.LatheGeometry(points, 56)), white);
  shell.scale.z = 0.92;
  mark(shell, 'body');
  body.add(shell);

  const face = new THREE.Group();
  body.add(face);

  /* ---------- 口鼻（吻部）：侧视图里从脸前上方水平伸出的白色圆润凸起 ----------
     它是侧视图的第二识别点：从 z≈0.18 埋进身体，前端伸到 z≈0.66，
     黑鼻子像帽子一样套在前端。正面看它被鼻子挡住，所以不显眼。 */
  // 横向 x 必须略小于鼻子（0.218），否则正面会从鼻子下方露出一圈白边；
  // 侧面看的是 y-z 投影，z 保持够长就有「长吻部」的观感。
  const muzzle = new THREE.Mesh(take(blob(1, 0.205, 0.180, 0.265, 28)), white);
  muzzle.position.set(0, 0.205, 0.450);
  mark(muzzle, 'head');
  face.add(muzzle);

  /* 鼻子：正面看接近正圆的大黑球，套在吻部前端。 */
  const nose = new THREE.Mesh(take(blob(1, 0.205, 0.192, 0.150, 32)), black);
  nose.position.set(0, 0.205, 0.645);
  mark(nose, 'nose');
  face.add(nose);

  /* 嘴：官方无嘴，只在吐字时从鼻子下方露一点点。 */
  const mouth = new THREE.Mesh(take(blob(0.028, 1.5, 0.5, 0.4, 12)), black);
  mouth.position.set(0, -0.085, 0.485);
  mouth.visible = false;
  face.add(mouth);

  /* 眼睛：两颗小竖椭圆，在鼻子两侧略上方。侧面只看得到一颗。
     另加透明大点击代理——眼睛太小，直接用它射线检测不到。 */
  const makeEye = (side: number) => {
    const eye = new THREE.Mesh(take(blob(1, 0.032, 0.045, 0.024, 18)), black);
    eye.position.set(side * 0.330, 0.255, 0.355);
    face.add(eye);

    const hit = new THREE.Mesh(
      take(blob(0.085, 1, 1.2, 0.6, 10)),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    mats.push(hit.material as THREE.Material);
    hit.position.copy(eye.position);
    hit.position.z += 0.02;
    mark(hit, 'eye');
    face.add(hit);
    return eye;
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  /* 耳朵：长尖耳，根部宽、与头顶连成一体，中间留浅 V 凹。
     用 Lathe 旋转出尖顶圆底的立体耳，微微向外倾斜。 */
  const makeEar = (side: number) => {
    const group = new THREE.Group();
    // 官方耳从头顶两侧边缘长出，根部要落在身体顶缘（x≈±0.30）之外一点，
    // 否则下半截会被宽顶身体挡住，只剩一个小尖。
    group.position.set(side * 0.300, 0.545, 0.02);
    group.rotation.z = -side * 0.26;
    group.rotation.x = -0.03;

    // 官方耳是「扁平的圆角三角片」：前后面几乎平、边缘圆润，
    // 不是圆锥。用压扁的球+锥组合，保证正面看是长尖三角、受光均匀。
    const earProfile: [number, number][] = [
      [0.150, 0.00],
      [0.165, 0.055],
      [0.158, 0.130],
      [0.132, 0.225],
      [0.098, 0.325],
      [0.062, 0.415],
      [0.030, 0.480],
      [0.010, 0.505],
      [0.000, 0.515],
    ];
    const pts = earProfile.map(([r, h]) => new THREE.Vector2(r, h));
    const ear = new THREE.Mesh(take(new THREE.LatheGeometry(pts, 24)), earWhite);
    ear.scale.z = 0.68;
    mark(ear, 'ear');
    group.add(ear);
    face.add(group);
    return group;
  };
  const earL = makeEar(-1);
  const earR = makeEar(1);

  /* 手臂：弯曲的黑管，末端掌球 + 三根小指。正视图在身体两侧微外张。 */
  const armTop = 0.070;
  const armLen = 0.640;
  const makeArm = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * 0.430, armTop, 0.0);

    // 官方手臂贴着身体两侧下垂、几乎不外张，末端微向前、三指张开。
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.030, -armLen * 0.24, 0.020),
      new THREE.Vector3(side * 0.045, -armLen * 0.55, 0.020),
      new THREE.Vector3(side * 0.038, -armLen * 0.86, 0.045),
      new THREE.Vector3(side * 0.030, -armLen, 0.060),
    ]);
    const arm = new THREE.Mesh(take(new THREE.TubeGeometry(curve, 18, 0.033, 10, false)), black);
    mark(arm, 'body');
    group.add(arm);

    const paw = new THREE.Mesh(take(blob(0.042, 1, 1.05, 0.9, 14)), black);
    paw.position.set(side * 0.045, -armLen, 0.035);
    mark(paw, 'body');
    group.add(paw);

    for (let i = -1; i <= 1; i++) {
      const finger = new THREE.Mesh(take(blob(0.013, 0.9, 1.7, 0.9, 10)), black);
      finger.position.set(side * 0.045 + i * 0.024, -armLen - 0.034, 0.050);
      finger.rotation.z = i * 0.20;
      mark(finger, 'body');
      group.add(finger);
    }

    body.add(group);
    return group;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  /* 腿脚：黑圆柱 + 圆润脚掌，正视图间距约为身宽一半，脚掌朝前。 */
  for (const side of [-1, 1]) {
    const legTop = -0.790;
    const legBottom = -1.130;
    const leg = new THREE.Mesh(
      take(new THREE.CylinderGeometry(0.066, 0.068, legTop - legBottom, 14)),
      black,
    );
    leg.position.set(side * 0.215, (legTop + legBottom) / 2, 0.005);
    mark(leg, 'body');
    body.add(leg);

    const foot = new THREE.Mesh(take(blob(1, 0.095, 0.068, 0.135, 16)), black);
    foot.position.set(side * 0.215, -1.155, 0.055);
    mark(foot, 'body');
    body.add(foot);
  }

  /* 尾巴：背视图里正中的一颗白球，在身体后下方。 */
  const tail = new THREE.Group();
  tail.position.set(0.0, -0.480, -0.470);
  body.add(tail);
  const tailBall = new THREE.Mesh(take(blob(0.148, 1, 1.04, 0.94, 18)), white);
  mark(tailBall, 'tail');
  tail.add(tailBall);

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
