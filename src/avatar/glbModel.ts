import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * 官方刘看山 GLB（多视图生成，单一静态网格 + PBR 贴图）。
 * 负责：异步加载、居中、缩放到与动画骨架一致的坐标系。
 *
 * GLB 原始包围盒（node 自带 scale=2）：x±0.617 y±0.947 z±1.0，
 * y 是竖直轴、z 是前后（正 z 朝前，鼻子在 z≈1.0），正面朝相机，无需旋转。
 *
 * 手搓骨架坐标系：脚底≈-1.22，耳尖≈1.06，总高≈2.28。
 * 把 GLB 缩放并平移，使其贴合这个高度区间，动画/挂件/点击代理都可复用。
 */

const MODEL_URL = `${import.meta.env.BASE_URL}models/liukanshan.glb`;

// GLB 目标：让模型竖直高度填满骨架的 [-1.22, 1.06]
const RAW_HALF_HEIGHT = 0.9471720457077026;
const TARGET_CENTER_Y = -0.12;
const TARGET_HALF_HEIGHT = 1.04;
const SCALE = TARGET_HALF_HEIGHT / RAW_HALF_HEIGHT;

export interface GlbModel {
  /** 已居中缩放、可直接挂到骨架 face 组下的模型根节点。 */
  group: THREE.Group;
  dispose: () => void;
}

let cached: Promise<THREE.Group> | null = null;

/** 加载（同一页面只加载一次，缓存 promise）。 */
export function loadLiukanshan(): Promise<THREE.Group> {
  if (cached) return cached;
  cached = new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    // 压缩版 GLB 用了 EXT_meshopt_compression，必须注册解码器。
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.load(
      MODEL_URL,
      (gltf) => {
        const model = gltf.scene;
        // GLB 里的 node 自带 scale=2，Box3 已经算进去了
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const group = new THREE.Group();
        model.position.sub(center);
        group.add(model);
        group.scale.setScalar(SCALE);
        group.position.y = TARGET_CENTER_Y;
        resolve(group);
      },
      undefined,
      (err) => {
        cached = null;
        reject(err);
      },
    );
  });
  return cached;
}

/** 释放模型内所有几何与贴图。 */
export function disposeGlb(group: THREE.Group): void {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        if (!m) return;
        const anyMat = m as THREE.MeshStandardMaterial;
        anyMat.map?.dispose();
        anyMat.normalMap?.dispose();
        anyMat.metalnessMap?.dispose();
        anyMat.roughnessMap?.dispose();
        anyMat.aoMap?.dispose();
        m.dispose();
      });
    }
  });
}

/** 缩放系数，供点击代理/挂件换算坐标用。 */
export const GLB_SCALE = SCALE;
export const GLB_CENTER_Y = TARGET_CENTER_Y;
