"use client";

/**
 * 真 3D d20 骰（2026-12-05 建，2026-12-16 重写为 d20 + 真物理）
 *
 * 用户令：「抄 Blender 那种前端骰子效果模型」「引入 cannon-es」「换成 d20 单骰」。
 * 借鉴 3d-dice/dice-box（MIT）的三条判据，但不换渲染引擎、不搬 WASM：
 *   ① 实体多面体网格：IcosahedronGeometry（正二十面体），不是 CanvasTexture 画方盒；
 *   ② PBR 材质：MeshPhysicalMaterial + RoomEnvironment 环境反射（Blender 光泽的来源）；
 *   ③ 多层灯光 + 软阴影：主方向光 + 半球补光 + PCFSoftShadowMap。
 *
 * 物理用 cannon-es：球体碰撞体近似 d20（二十面体接近球，滚动手感够且稳定），
 * 真抛掷 + 弹跳 + sleep 停稳。**物理只演过程**——玩家按停时点数已定，
 * 停稳后姿态 slerp 到「目标面朝上」，绝不推翻按停承诺（否则胜负由手速决定）。
 *
 * WebGL / 物理任一失败 → 回退 CSS 3D 单骰（d20 六面近似），绝不炸页。
 */

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const DICE_RADIUS = 1.15;

/** d20 面数：IcosahedronGeometry(detail=0) 恰好 20 个三角面 */
const D20_FACES = 20;

/**
 * d20 数字 atlas：5×4 网格，每格画一个数字 1-20。
 * IcosahedronGeometry 的 UV 是球面展开，直接贴 atlas 会错位；
 * 因此这里重算每面 3 个顶点的 UV，让第 i 面取 atlas 第 i 格。
 */
function makeNumberAtlas(): { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } {
  const cell = 128;
  const canvas = document.createElement("canvas");
  canvas.width = cell * 5;
  canvas.height = cell * 4;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let n = 1; n <= D20_FACES; n++) {
    const col = (n - 1) % 5;
    const row = Math.floor((n - 1) / 5);
    const x = col * cell;
    const y = row * cell;
    // 米黄底 + 朱红数字，宣纸朱墨主题；圆点让空白面也有骰子质感
    const g = ctx.createRadialGradient(x + cell / 2, y + cell / 2, 8, x + cell / 2, y + cell / 2, cell / 2);
    g.addColorStop(0, "#FBF3DF");
    g.addColorStop(1, "#E4D3AC");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, cell, cell);
    ctx.fillStyle = "#8E3528";
    ctx.font = "bold 62px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(n), x + cell / 2, y + cell / 2 + 4);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return { canvas, texture };
}

/** 重算二十面体 UV：第 i 个三角面整面映射到 atlas 第 (i mod 20) 格 */
function applyFaceAtlas(geometry: THREE.BufferGeometry) {
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  const faceCount = (geometry.getAttribute("position").count || 0) / 3;
  for (let face = 0; face < faceCount; face++) {
    const n = (face % D20_FACES) + 1;
    const col = (n - 1) % 5;
    const row = Math.floor((n - 1) / 5);
    // 三角面中心在格内，三个顶点取格内三角形，数字居中可读
    const u0 = (col + 0.16) / 5;
    const u1 = (col + 0.84) / 5;
    const v0 = 1 - (row + 0.16) / 4;
    const v1 = 1 - (row + 0.84) / 4;
    const corners = [
      [u0, v0],
      [u1, v0],
      [0.5 * (u0 + u1), v1],
    ];
    for (let k = 0; k < 3; k++) {
      uv.setXY(face * 3 + k, corners[k][0], corners[k][1]);
    }
  }
  uv.needsUpdate = true;
}

/**
 * 求让「目标数字那一面」朝上（并略朝相机）的姿态。
 * 物理只演抛掷过程；停稳后 slerp 到这个姿态，骰面数字即判定点数，
 * 不会出现「骰面 7、等式 12」的错位。点数在玩家按停时就定了，这里不重新随机。
 */
function faceUpQuaternion(geometry: THREE.BufferGeometry, target: number): THREE.Quaternion {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
  const face = Math.max(0, Math.min(D20_FACES - 1, Math.round(target) - 1));
  const a = new THREE.Vector3().fromBufferAttribute(pos, face * 3);
  const b = new THREE.Vector3().fromBufferAttribute(pos, face * 3 + 1);
  const c = new THREE.Vector3().fromBufferAttribute(pos, face * 3 + 2);
  const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  // 略朝相机的上方向：能看清数字，又保留「躺在骰盘上」的观感
  const desired = new THREE.Vector3(0, 0.78, 0.63).normalize();
  return new THREE.Quaternion().setFromUnitVectors(normal, desired);
}

interface DieRuntime {
  mesh: THREE.Mesh;
  body: any; // CANNON.Body，动态 import 避免类型耦合
}

export function DiceCubes3D({ rolling, d100, slowmo = false }: { rolling: boolean; d100: number; slowmo?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rollingRef = useRef(rolling);
  const targetRef = useRef(d100);
  const slowmoRef = useRef(slowmo);
  rollingRef.current = rolling;
  targetRef.current = d100;
  slowmoRef.current = slowmo;
  /** WebGL / 物理不可用 → 回退 CSS 3D，绝不炸页 */
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;

    (async () => {
      try {
        // 物理引擎客户端动态引入，构建期不进服务端 bundle
        const CANNON = await import("cannon-es");
        if (disposed) return;

        let renderer: THREE.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        } catch {
          setFailed(true);
          return;
        }
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.setSize(host.clientWidth || 240, host.clientHeight || 160);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.35;
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(36, (host.clientWidth || 240) / (host.clientHeight || 160), 0.1, 60);
        camera.position.set(0, 5.2, 7.4);
        camera.lookAt(0, 0.5, 0);

        // PBR 环境反射：Blender 那种光泽来自环境光探针，不是靠堆平行光
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envRT.texture;

        // 多层灯光（借鉴 dice-box lights.js：环境光 + 方向光 + 半球光）
        // 加 AmbientLight 是给无头/软渲染兜底：没有它 PMREM 在 swiftshader 下会把骰子压成一团黑影。
        scene.add(new THREE.AmbientLight(0xffffff, 1.15));
        scene.add(new THREE.HemisphereLight(0xfff6e2, 0x4a4335, 0.85));
        const key = new THREE.DirectionalLight(0xfff2d8, 2.8);
        key.position.set(3.2, 7.5, 4.2);
        key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024);
        (key.shadow.camera as THREE.OrthographicCamera).left = -6;
        (key.shadow.camera as THREE.OrthographicCamera).right = 6;
        (key.shadow.camera as THREE.OrthographicCamera).top = 6;
        (key.shadow.camera as THREE.OrthographicCamera).bottom = -6;
        key.shadow.bias = -0.0005;
        scene.add(key);
        const rim = new THREE.DirectionalLight(0xd8e2e8, 0.7);
        rim.position.set(-4.5, 3.2, -3.2);
        scene.add(rim);

        // 骰盘地面：只接影，不着色
        const ground = new THREE.Mesh(
          new THREE.CircleGeometry(5.4, 48),
          new THREE.ShadowMaterial({ opacity: 0.26 }),
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -DICE_RADIUS;
        ground.receiveShadow = true;
        scene.add(ground);

        // d20 网格 + PBR 材质 + atlas
        const atlas = makeNumberAtlas();
        const geometry = new THREE.IcosahedronGeometry(DICE_RADIUS, 0);
        applyFaceAtlas(geometry);
        const material = new THREE.MeshPhysicalMaterial({
          map: atlas.texture,
          // emissive 用同一张 atlas 做弱自发光：即便环境探针在软渲染下失效，
          // 米黄骰面与朱红数字仍然清晰（不会黑成一团），真机 GPU 上则叠加 PBR 光泽。
          emissive: new THREE.Color(0xffffff),
          emissiveMap: atlas.texture,
          emissiveIntensity: 0.42,
          roughness: 0.28,
          metalness: 0.05,
          clearcoat: 0.55,
          clearcoatRoughness: 0.22,
          envMapIntensity: 0.85,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.position.set(0, DICE_RADIUS, 0);
        scene.add(mesh);

        // cannon-es 物理世界：球体碰撞体近似 d20
        const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0) });
        world.allowSleep = true;
        const groundBody = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
        groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
        world.addBody(groundBody);
        const dieBody = new CANNON.Body({
          mass: 1,
          shape: new CANNON.Sphere(DICE_RADIUS * 0.94),
          linearDamping: 0.12,
          angularDamping: 0.16,
          sleepSpeedLimit: 0.25,
          sleepTimeLimit: 0.35,
        });
        dieBody.position.set(0, 3.4, 0);
        world.addBody(dieBody);

        // 骰盘四壁：防止滚出画面
        for (const [nx, nz, d] of [
          [1, 0, -3.2], [-1, 0, 3.2], [0, 1, -2.4], [0, -1, 2.4],
        ] as Array<[number, number, number]>) {
          const wall = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
          wall.position.set(nx !== 0 ? d : 0, 0, nz !== 0 ? d : 0);
          wall.quaternion.setFromVectors(new CANNON.Vec3(0, 0, 1), new CANNON.Vec3(-nx, 0, -nz));
          world.addBody(wall);
        }

        const throwDie = () => {
          dieBody.wakeUp();
          dieBody.position.set((Math.random() - 0.5) * 1.2, 3.6, (Math.random() - 0.5) * 0.8);
          dieBody.quaternion.setFromEuler(Math.random() * 6, Math.random() * 6, Math.random() * 6);
          dieBody.velocity.set((Math.random() - 0.5) * 3.5, 1.5 + Math.random() * 1.5, (Math.random() - 0.5) * 2.5);
          dieBody.angularVelocity.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
        };
        throwDie();

        // 目标姿态：停稳后把「玩家按停的目标数字」那一面转到朝上（略朝相机）。
        // 骰面数字 = 判定点数，等式与战报同源；物理只演过程，绝不重新掷骰。
        const settleQ = new THREE.Quaternion();
        let settling = false;
        let settleFrom: THREE.Quaternion | null = null;
        let settleT = 0;
        const SETTLE_DUR = 0.32;
        let wasRolling = true;

        let raf = 0;
        let prev = performance.now();
        const tick = () => {
          const now = performance.now();
          const dt = Math.min(0.05, (now - prev) / 1000);
          prev = now;
          if (rollingRef.current) {
            // 演示页慢放：只缩放物理步进，不改重力/初速，弹跳轨迹与游戏里同源
            world.step(1 / 60, slowmoRef.current ? dt * 0.28 : dt, 3);
            mesh.position.set(dieBody.position.x, dieBody.position.y, dieBody.position.z);
            mesh.quaternion.set(dieBody.quaternion.x, dieBody.quaternion.y, dieBody.quaternion.z, dieBody.quaternion.w);
            settling = false;
            settleFrom = null;
          } else {
            if (!settling) {
              settling = true;
              settleFrom = mesh.quaternion.clone();
              settleT = 0;
              // 按停时点数已定：停稳姿态对齐到该数字所在面，骰面与判定同源
              settleQ.copy(faceUpQuaternion(geometry, targetRef.current));
            }
            settleFrom = settleFrom || mesh.quaternion.clone();
            settleT = Math.min(1, settleT + dt / SETTLE_DUR);
            const k = 1 - Math.pow(1 - settleT, 3); // easeOutCubic
            mesh.quaternion.copy(settleFrom).slerp(settleQ, k);
            // 物理抛掷后骰子可能滚到边角；停稳阶段把位置也拉回画面中心，
            // 否则玩家看到的是「判定数字对但骰子缩在角落」。姿态与点数仍由目标面决定。
            const pull = Math.min(1, k * 1.8);
            mesh.position.x += (0 - mesh.position.x) * pull;
            mesh.position.z += (0 - mesh.position.z) * pull;
            mesh.position.y += (DICE_RADIUS - mesh.position.y) * pull;
          }
          renderer.render(scene, camera);
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);

        // rolling 翻转时重掷一次（新的一轮）
        const watcher = window.setInterval(() => {
          if (rollingRef.current !== wasRolling) {
            wasRolling = rollingRef.current;
            if (rollingRef.current) throwDie();
          }
        }, 60);

        cleanup = () => {
          window.clearInterval(watcher);
          cancelAnimationFrame(raf);
          geometry.dispose();
          material.dispose();
          atlas.texture.dispose();
          ground.geometry.dispose();
          (ground.material as THREE.Material).dispose();
          envRT.dispose();
          pmrem.dispose();
          renderer.dispose();
          if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
        };
      } catch {
        if (!disposed) setFailed(true);
      }
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return failed ? (
    <DiceDomDice rolling={rolling} d100={d100} />
  ) : (
    <div className="dice-cubes3d" ref={hostRef} aria-hidden="true">
      <span className="dice-slot-labels"><span>d20</span></span>
    </div>
  );
}

/** CSS 3D 兜底单骰（WebGL/物理不可用）：一枚会翻滚的多面近似，数字居中。 */
function DiceDomDice({ rolling, d100 }: { rolling: boolean; d100: number }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!rolling) return;
    const t = window.setInterval(() => setTick((v) => v + 1), 90);
    return () => window.clearInterval(t);
  }, [rolling]);
  const n = Math.max(1, Math.min(20, Math.round(d100)));
  return (
    <div className={`dice-toss${rolling ? " is-rolling" : " is-settled"}`} aria-hidden="true">
      <span className="dice-tray" />
      <div className={`die ${rolling ? "is-rolling" : "is-settled"} die-0`}>
        <span className="die-face front">{rolling ? ((tick * 7) % 20) + 1 : n}</span>
        <span className="die-face back">·</span>
        <span className="die-face right">·</span>
        <span className="die-face left">·</span>
        <span className="die-face top">·</span>
        <span className="die-face bottom">·</span>
      </div>
      <div className="dice-slot-labels"><span>d20</span></div>
    </div>
  );
}
