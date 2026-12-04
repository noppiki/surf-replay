import * as THREE from "three";
import { halfWidth } from "./planform.js";
import { indexAt } from "../core/session.js";

// World frame (x nose-forward at yaw 0, y left, z up) -> three.js (y up): (x, y, z) -> (x, z, -y)
export const toThreeQuat = (q, k) => new THREE.Quaternion(q[k + 1], q[k + 3], -q[k + 2], q[k]);

const LEN = 1.9, WID = 0.52, THICK = 0.065;

function boardMesh() {
  const shape = new THREE.Shape();
  const N = 80;
  for (let k = 0; k <= N; k++) { const u = k / N; const x = (u - 0.5) * LEN, y = (WID / 2) * halfWidth(u); k ? shape.lineTo(x, y) : shape.moveTo(x, y); }
  for (let k = N; k >= 0; k--) { const u = k / N; shape.lineTo((u - 0.5) * LEN, -(WID / 2) * halfWidth(u)); }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 4, curveSegments: 8, steps: 1 });
  geo.translate(0, 0, -THICK / 2);
  geo.rotateX(-Math.PI / 2); // shape y -> -z, extrusion -> +y (deck up)
  // rocker: lift nose and tail
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / (LEN / 2); p.setY(i, p.getY(i) + 0.11 * Math.pow(Math.max(0, u), 2.4) + 0.05 * Math.pow(Math.max(0, -u), 2)); }
  geo.computeVertexNormals();
  const g = new THREE.Group();
  // deck: clear resin; bottom: tinted resin so a rolled board shows its underside
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xf7f8f2, roughness: 0.35 });
  const bottomMat = new THREE.MeshStandardMaterial({ color: 0x1e9a90, roughness: 0.4 });
  const mesh = new THREE.Mesh(geo, [deckMat, bottomMat]);
  const idx = geo.index ? geo.index.array : null;
  geo.clearGroups();
  const nrm = geo.attributes.normal, triCount = (idx ? idx.length : geo.attributes.position.count) / 3;
  let cur = -1, start = 0;
  for (let t = 0; t <= triCount; t++) {
    const m = t < triCount ? (nrm.getY(idx ? idx[3 * t] : 3 * t) > 0.2 ? 0 : 1) : -2;
    if (m !== cur) { if (cur >= 0) geo.addGroup(start * 3, (t - start) * 3, cur); cur = m; start = t; }
  }
  g.add(mesh);
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 35), new THREE.LineBasicMaterial({ color: 0x22302e })));
  // stringer
  const str = new THREE.Mesh(new THREE.BoxGeometry(LEN * 0.97, 0.004, 0.008), new THREE.MeshStandardMaterial({ color: 0x22302e }));
  str.position.y = THICK / 2 + 0.019; g.add(str);
  // resin nose patch so the nose is unmistakable
  const nose = new THREE.Mesh(new THREE.CircleGeometry(0.07, 3), new THREE.MeshStandardMaterial({ color: 0xd63a78, side: THREE.DoubleSide }));
  nose.rotation.x = -Math.PI / 2; nose.rotation.z = 0; nose.position.set(LEN * 0.33, THICK / 2 + 0.022 + 0.11 * Math.pow(0.66, 2.4), 0); g.add(nose);
  // fins (thruster)
  const finMat = new THREE.MeshStandardMaterial({ color: 0x22302e, roughness: 0.6 });
  for (const [x, z, s] of [[-LEN * 0.42, 0, 1], [-LEN * 0.36, 0.13, 0.85], [-LEN * 0.36, -0.13, 0.85]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.11 * s, 0.11 * s, 0.008), finMat);
    f.position.set(x, -THICK / 2 - 0.06 * s, z); g.add(f);
  }
  return g;
}

function tank() {
  // measured mode: still water slab with a survey grid (fixed: yaw drift shows against it)
  const g = new THREE.Group();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: 0x8fc7bd, transparent: true, opacity: 0.55, roughness: 0.15 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -0.09; g.add(water);
  const grid = new THREE.GridHelper(8, 32, 0x22302e, 0x5e7a73);
  grid.position.y = -0.088; grid.material.transparent = true; grid.material.opacity = 0.35; g.add(grid);
  // fixed heading reference: yaw 0 arrow
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(1.25, -0.085, 0), 0.5, 0x22302e, 0.12, 0.08);
  g.add(arrow);
  return g;
}

function ocean() {
  const geo = new THREE.PlaneGeometry(60, 60, 120, 120);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x3f9d95, roughness: 0.25, flatShading: true, transparent: true, opacity: 0.92 }));
  mesh.position.y = -0.12;
  const base = Float32Array.from(geo.attributes.position.array);
  mesh.userData.update = (time, center) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = base[3 * i] + center.x, z = base[3 * i + 2] + center.z;
      p.setY(i, 0.18 * Math.sin(0.55 * x - 1.3 * time) + 0.06 * Math.sin(0.9 * z + 0.4 * x - 0.8 * time));
    }
    p.needsUpdate = true; geo.computeVertexNormals();
    mesh.position.x = center.x; mesh.position.z = center.z;
  };
  return mesh;
}

export function createScene(container, store) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.setClearColor(0xeef2ec);
  container.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xeef2ec, 6, 30);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6f8f88, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(2, 4, 3); scene.add(sun);

  const board = boardMesh(); scene.add(board);
  const lab = tank(); scene.add(lab);
  const sea = ocean(); scene.add(sea);
  const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xd63a78, dashSize: 0.25, gapSize: 0.18 }));
  scene.add(trail);
  const stamp = document.createElement("div"); stamp.className = "stamp"; stamp.textContent = "推定軌跡（創作）"; container.append(stamp);

  let lastPath = null;
  function render() {
    const { session, analysis, time, mode } = store.get();
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const show = mode === "show" && analysis?.path;
    lab.visible = !show; sea.visible = !!show; trail.visible = !!show; stamp.hidden = !show;
    const att = analysis?.attitude;
    const i = session ? indexAt(session.t, time) : 0;
    if (att) board.quaternion.copy(toThreeQuat(att.quat, 4 * i)); else board.quaternion.identity();
    if (show) {
      const P = analysis.path;
      const pos = new THREE.Vector3(P.x[i], 0, -P.y[i]);
      board.position.copy(pos).setY(0.18 * Math.sin(0.55 * pos.x - 1.3 * time) * 0.6);
      sea.userData.update(time, pos);
      if (P !== lastPath) {
        const pts = []; for (let k = 0; k < session.n; k += 5) pts.push(new THREE.Vector3(P.x[k], 0.02, -P.y[k]));
        trail.geometry.setFromPoints(pts); trail.computeLineDistances(); lastPath = P;
      }
      stamp.textContent = `推定軌跡（創作）　推定速度 ${P.speed[i].toFixed(1)} m/s`;
      const yaw = att ? att.yaw[i] * Math.PI / 180 : 0;
      const back = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw)).multiplyScalar(4.2);
      camera.position.copy(pos).add(back).add(new THREE.Vector3(0, 1.9, 0)).add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.6));
      camera.lookAt(pos.x, 0.1, pos.z);
    } else {
      board.position.set(0, 0, 0);
      camera.position.set(-2.75, 0.95, 0.55); camera.lookAt(0.2, -0.05, 0);
    }
    renderer.render(scene, camera);
  }
  new ResizeObserver(render).observe(container);
  store.subscribe(render);
  return { render, renderer };
}
