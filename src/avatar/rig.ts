import * as THREE from 'three';

/**
 * 刘看山的低多边形模型。
 *
 * 造型不是「重新设计」，而是照着 `public/liukanshan.webp` 这张官方 2D 图量出来的：
 * 图片 648×1095，鼻子 186×196、眼睛 26×44、胳膊 82×308、身体最宽约 500，
 * 下面每个坐标都按同一比例换算，保证和平面图对得上：不改轮廓、不改配色、不改五官位置。
 *
 * 全部用基础几何体搭，不依赖外部 GLB：`npm i && npm run dev` 就能跑，断网也有形象。
 */

export interface FoxRig {
  root: THREE.Group;
  /** 整体：呼吸、下沉、前倾都作用在它上面。 */
  body: THREE.Group;
  /** 五官（眼、鼻、嘴）：做轻微的歪头与注视。 */
  face: THREE.Group;
  eyeL: THREE.Mesh;
  eyeR: THREE.Mesh;
  earL: THREE.Group;
  earR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  tail: THREE.Group;
  /** 平时不显示，只在吐字时张开一点点；不改变静态形象。 */
  mouth: THREE.Mesh;
  mats: THREE.Material[];
  geos: THREE.BufferGeometry[];
}

const WHITE = 0xf9f7f1;
const BLACK = 0x23231f;

/** 原图 → 世界坐标：耳尖到脚底 1068px 对应 2.55，中心线 y=544、x=324。 */
const S = 2.55 / 1068;
const Y = (px: number) => (544 - px) * S;
/** 以中轴为 0 的横向坐标（轮廓半径用）。 */
const X = (px: number) => px * S;
/** 原图绝对 x → 世界 x（耳朵这种不对称形状用）。 */

function mat(color: number, rough = 0.86) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, flatShading: true });
}

/** 白毛用 Lambert：没有高光，才是「哑光低反光」的软陶质感。 */
function softMat(color: number) {
  return new THREE.MeshLambertMaterial({ color, flatShading: true });
}

function blob(r: number, sx = 1, sy = 1, sz = 1, seg = 18) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(8, Math.round(seg * 0.7)));
  g.scale(sx, sy, sz);
  return g;
}

/**
 * 身体侧影。x 是原图里量到的半宽（px，已剔掉胳膊），y 是原图行号；
 * 从下往上给，Lathe 才会把法线朝外。
 */
const PROFILE: [number, number][] = [
  [0, 866],
  [120, 860],
  [180, 846],
  [215, 820],
  [232, 780],
  [236, 720],
  [236, 660],
  [236, 600],
  [236, 540],
  [234, 480],
  [228, 420],
  [225, 360],
  [221, 300],
  [213, 240],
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
  const white = softMat(WHITE);
  const black = mat(BLACK, 0.42);
  const skin = mat(BLACK, 0.5);
  mats.push(white, black, skin);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  /* ---------- 身体（Lathe 一转，得到和平面图一致的梨形轮廓） ---------- */
  const points = PROFILE.map(([r, y]) => new THREE.Vector2(X(r), Y(y)));
  const bodyMat = new THREE.MeshLambertMaterial({ color: WHITE });
  mats.push(bodyMat);
  const shell = new THREE.Mesh(take(new THREE.LatheGeometry(points, 44)), bodyMat);
  shell.scale.z = 0.9; // 侧面略扁，是官方那只的厚度感
  body.add(shell);

  /* ---------- 耳朵：直接照原图的耳形挤出，轮廓不会走样 ---------- */
  // 原图左耳：外沿 (158,150) → 耳尖 (180,18) → 内沿 (288,150)，底部往下埋进头顶
  const makeEar = (side: number) => {
    const group = new THREE.Group();
    const basePx = 223;
    const basePy = 150;
    group.position.set(side * X(101), Y(basePy), -0.02);
    group.rotation.z = -side * 0.02;

    const pts: [number, number][] = [
      [140, 150],
      [176, 10],
      [300, 150],
      [300, 300],
      [140, 300],
    ];
    const shape = new THREE.Shape();
    pts.forEach(([px, py], i) => {
      const lx = side * (basePx - px) * S;
      const ly = (basePy - py) * S;
      if (i === 0) shape.moveTo(lx, ly);
      else shape.lineTo(lx, ly);
    });
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.32,
      bevelEnabled: true,
      bevelSize: 0.035,
      bevelThickness: 0.035,
      bevelSegments: 2,
      curveSegments: 6,
    });
    geo.translate(0, 0, -0.12);
    const ear = new THREE.Mesh(take(geo), bodyMat);
    (ear.geometry as THREE.BufferGeometry).computeVertexNormals();
    mats.push(ear.material as THREE.Material);
    group.add(ear);
    body.add(group);
    return group;
  };
  const earL = makeEar(-1);
  const earR = makeEar(1);

  /* ---------- 五官：位置、大小都按原图量 ---------- */
  const face = new THREE.Group();
  body.add(face);

  // 眼睛：原图 26×44 的竖椭圆，中心 (±164px, 322px)
  const makeEye = (side: number) => {
    const eye = new THREE.Mesh(take(blob(1, X(14), X(23), 0.03, 16)), black);
    eye.position.set(side * X(164), Y(322), 0.345);
    face.add(eye);
    return eye;
  };
  const eyeL = makeEye(-1);
  const eyeR = makeEye(1);

  // 鼻子：原图 186×196，中心 (319px, 370px)，是这张脸的视觉中心
  const nose = new THREE.Mesh(take(blob(1, X(93), X(98), 0.17, 24)), black);
  nose.position.set(0, Y(370), 0.42);
  face.add(nose);

  // 嘴：原图正面没有嘴。这里只在吐字时张开一点点，静态时完全藏起来。
  const mouth = new THREE.Mesh(take(blob(0.035, 1.7, 0.5, 0.4, 10)), black);
  mouth.position.set(0, Y(452), 0.44);
  mouth.visible = false;
  face.add(mouth);

  /* ---------- 胳膊：原图 82×308，中心 x=±266px，y=664px ---------- */
  const armLen = Y(510) - Y(818);
  const makeArm = (side: number) => {
    const group = new THREE.Group();
    group.position.set(side * X(266), Y(510), 0.02);
    group.rotation.z = side * 0.06;
    const upper = new THREE.Mesh(take(new THREE.CylinderGeometry(X(35), X(32), armLen * 0.82, 12)), skin);
    upper.position.y = -armLen * 0.41;
    group.add(upper);
    const paw = new THREE.Mesh(take(blob(X(40), 0.95, 1.15, 0.85, 14)), skin);
    paw.position.set(0, -armLen * 0.86, 0.01);
    group.add(paw);
    body.add(group);
    return group;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  /* ---------- 腿：原图 858→1078，脚掌宽 124px ---------- */
  for (const side of [-1, 1]) {
    const legTop = Y(860);
    const legBottom = Y(1030);
    const leg = new THREE.Mesh(take(new THREE.CylinderGeometry(X(33), X(34), legTop - legBottom, 10)), skin);
    leg.position.set(side * X(108), (legTop + legBottom) / 2, 0.01);
    body.add(leg);

    const foot = new THREE.Mesh(take(blob(X(52), 1.16, 0.68, 1.45, 14)), skin);
    foot.position.set(side * X(108), Y(1042), 0.05);
    body.add(foot);
  }

  /* ---------- 尾巴：正面图看不见，只在身后留一个小团 ---------- */
  const tail = new THREE.Group();
  tail.position.set(0, Y(700), -0.48);
  body.add(tail);
  const tailBall = new THREE.Mesh(take(blob(0.11, 1, 1.15, 0.85, 12)), white);
  tail.add(tailBall);
  const tailTip = new THREE.Mesh(take(blob(0.055, 1, 1, 1, 10)), softMat(0xe7e3d7));
  tailTip.position.set(0, 0.02, -0.1);
  tail.add(tailTip);
  mats.push(tailTip.material as THREE.Material);

  return { root, body, face, eyeL, eyeR, earL, earR, armL, armR, tail, mouth, mats, geos };
}

export function disposeRig(rig: FoxRig): void {
  rig.geos.forEach((g) => g.dispose());
  rig.mats.forEach((m) => m.dispose());
}
