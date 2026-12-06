import * as THREE from 'three';
import type { FoxRig } from './rig';

/**
 * 刘看山的换装：点身体任意位置循环切换，没有额外入口。
 * 配饰全部用基础几何体现搭、挂在 rig.outfit 下，跟随身体呼吸。
 * 只改颜色/几何，不动模型本体；切装时先清空再重建，避免残留。
 */

export interface Outfit {
  id: string;
  /** 气泡里显示的名字。 */
  label: string;
}

export const OUTFITS: Outfit[] = [
  { id: 'none', label: '本来样子' },
  { id: 'scarf', label: '红围巾' },
  { id: 'glasses', label: '圆框眼镜' },
  { id: 'bow', label: '小蝴蝶结' },
  { id: 'graduation', label: '学士帽' },
  { id: 'earmuffs', label: '毛绒耳罩' },
];

/** 当前装扮索引：模块级，页面内记住，刷新归零（和"只存内存"的约定一致）。 */
let current = 0;
export function nextOutfitIndex(): number {
  current = (current + 1) % OUTFITS.length;
  return current;
}
export function currentOutfit(): Outfit {
  return OUTFITS[current];
}

const RED = 0xc8453b;
const DARK = 0x22201d;
const GOLD = 0xd8a13a;
const PINK = 0xd97a8e;

/**
 * 按索引换装。返回新挂点（旧的几何/材质已释放）。
 * 调用方负责把返回的 group 加回 rig.body，并在下次换装前 dispose 它。
 */
export function buildOutfit(index: number, _rig: FoxRig): THREE.Group {
  const group = new THREE.Group();
  const id = OUTFITS[index]?.id ?? 'none';
  const Y = (px: number) => (544 - px) * (2.55 / 1068);
  const X = (px: number) => px * (2.55 / 1068);

  const mat = (color: number, rough = 0.8) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });

  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rotX = 0, rotZ = 0) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rotX;
    mesh.rotation.z = rotZ;
    group.add(mesh);
    return mesh;
  };

  if (id === 'scarf') {
    // 红围巾：脖子处一圈环 + 垂下来的一小截
    const red = mat(RED, 0.85);
    add(new THREE.TorusGeometry(X(150), X(34), 10, 28), red, 0, Y(206), 0.06, Math.PI / 2 - 0.18);
    add(new THREE.BoxGeometry(X(48), X(150), X(26)), red, X(70), Y(280), 0.34, 0, -0.12);
  } else if (id === 'glasses') {
    // 圆框眼镜：两个环 + 鼻梁
    const dark = mat(DARK, 0.5);
    for (const side of [-1, 1]) {
      add(new THREE.TorusGeometry(X(50), X(9), 8, 22), dark, side * X(152), Y(314), 0.515);
    }
    add(new THREE.BoxGeometry(X(70), X(9), X(9)), dark, 0, Y(314), 0.515);
  } else if (id === 'bow') {
    // 蝴蝶结：头顶两只对称的翼 + 中间结
    const pink = mat(PINK, 0.75);
    const y = Y(140);
    for (const side of [-1, 1]) {
      const wing = add(new THREE.SphereGeometry(0.085, 12, 10), pink, side * 0.1, y, 0.06);
      wing.scale.set(1.3, 0.85, 0.55);
      wing.rotation.z = side * 0.25;
    }
    add(new THREE.SphereGeometry(0.04, 10, 8), mat(GOLD, 0.6), 0, y, 0.09);
  } else if (id === 'graduation') {
    // 学士帽：头顶方板 + 下面一圈 + 流苏
    const dark = mat(DARK, 0.72);
    add(new THREE.BoxGeometry(0.44, 0.045, 0.44), dark, 0, Y(120), 0.02, 0, 0);
    add(new THREE.CylinderGeometry(0.16, 0.18, 0.09, 20), dark, 0, Y(148), 0.02);
    add(new THREE.SphereGeometry(0.022, 8, 8), mat(GOLD, 0.5), 0.2, Y(124), 0.06);
  } else if (id === 'earmuffs') {
    // 毛绒耳罩：两个绒球 + 头带
    const fluffy = mat(0xe3b9c6, 0.98);
    for (const side of [-1, 1]) {
      const puff = add(new THREE.SphereGeometry(0.13, 14, 12), fluffy, side * 0.28, Y(210), 0.02);
      puff.scale.set(0.85, 1.1, 0.9);
    }
    const band = add(new THREE.TorusGeometry(0.29, 0.022, 8, 22, Math.PI), mat(0xc99aa8, 0.85), 0, Y(184), 0.02);
    band.rotation.z = 0;
  }

  // GLB 官方模型的头比手搓骨架更宽更高，配饰整体放大一档以贴合。
  // 围绕身体中心（y≈0）缩放，头饰更高、围巾更宽，位置同步外扩。
  group.scale.setScalar(1.12);
  group.position.y = -0.06;
  return group;
}

/** 释放一整套配饰的几何与材质。 */
export function disposeOutfit(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const m = obj.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m.dispose();
    }
  });
  group.removeFromParent();
}

/** 给 rig 挂上当前装扮，返回挂点以便下次替换。 */
export function applyOutfit(rig: FoxRig, index: number): THREE.Group {
  const group = buildOutfit(index, rig);
  rig.outfit.add(group);
  return group;
}
