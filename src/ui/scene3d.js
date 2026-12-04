import * as THREE from "three";
import { halfWidth } from "./planform.js";
import { indexAt } from "../core/session.js";

// World frame (x nose-forward at yaw 0, y left, z up) -> three.js (y up): (x, y, z) -> (x, z, -y)
export const toThreeQuat = (q, k) => new THREE.Quaternion(q[k + 1], q[k + 3], -q[k + 2], q[k]);

const LEN = 1.9, WID = 0.52, THICK = 0.065;
const rand = (k, salt) => {
  const x = Math.sin(k * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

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

function waterHeight(x, z, time, center, forward, side, ride, wipeout) {
  const rx = x - center.x, rz = z - center.z;
  const along = rx * forward.x + rz * forward.z;
  const lateral = rx * side.x + rz * side.z;
  const swell = 0.09 * Math.sin(0.5 * x - 1.15 * time) + 0.045 * Math.sin(0.85 * z + 0.32 * x - 0.7 * time);
  const crestAmp = 0.85 * ride + 0.3 * wipeout;
  const d = along + 1.05;
  const width = d > 0 ? 0.7 : 1.25;
  const crest = crestAmp * Math.exp(-Math.pow(d / width, 2)) * Math.exp(-Math.pow(lateral / 4.6, 2));
  return swell + crest;
}

function ocean() {
  const geo = new THREE.PlaneGeometry(44, 44, 140, 140);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x3f9d95, roughness: 0.2, transparent: true, opacity: 0.94 }));
  mesh.position.y = -0.12;
  const base = Float32Array.from(geo.attributes.position.array);
  mesh.userData.update = (time, center, forward, side, ride, wipeout) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = base[3 * i] + center.x, z = base[3 * i + 2] + center.z;
      p.setY(i, waterHeight(x, z, time, center, forward, side, ride, wipeout));
    }
    p.needsUpdate = true; geo.computeVertexNormals();
    mesh.position.x = center.x; mesh.position.z = center.z;
  };
  return mesh;
}


function eventEnergy(events, time, kinds, fade = 1.5) {
  let v = 0;
  for (const ev of events || []) {
    if (!kinds.includes(ev.kind)) continue;
    const d = time < ev.t0 ? ev.t0 - time : time > ev.t1 ? time - ev.t1 : 0;
    v = Math.max(v, Math.max(0, 1 - d / fade));
  }
  return v;
}


function foamPatchTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
  g.addColorStop(0, "rgba(255,255,255,.86)");
  g.addColorStop(0.58, "rgba(255,255,255,.52)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.globalCompositeOperation = "destination-out";
  for (let k = 0; k < 18; k++) {
    ctx.beginPath();
    ctx.arc(8 + 48 * rand(k, 21), 8 + 48 * rand(k, 22), 2 + 5 * rand(k, 23), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0,0,0,${0.08 + 0.16 * rand(k, 24)})`;
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

function foamPatchGeometry(segments, salt) {
  const geo = new THREE.CircleGeometry(1, segments);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    if (Math.hypot(x, y) > 0.1) {
      const r = 0.78 + 0.34 * rand(i, salt);
      pos.setXY(i, x * r, y * r);
    }
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function crestFoamMesh() {
  const N = 620;
  const geo = foamPatchGeometry(11, 31);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: foamPatchTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  mesh.userData.update = (center, forward, side, time, strength, heightAt) => {
    mesh.visible = strength > 0.025;
    mat.opacity = 0.4 * strength;
    if (!mesh.visible) return;
    for (let k = 0; k < N; k++) {
      const lateral = -4.2 + 8.4 * rand(k, 4);
      const breaking = Math.exp(-Math.pow((lateral + 0.9) / 2.7, 2));
      if (rand(k, 6) > breaking + 0.08) {
        dummy.position.set(center.x, -10, center.z); dummy.scale.setScalar(0);
      } else {
        const crestLine = -1.04 - 0.24 * Math.pow(lateral / 4.2, 2) + 0.07 * Math.sin(lateral * 1.1 + time * 1.2);
        const along = crestLine + (rand(k, 5) - 0.5) * 0.48;
        const lateralJitter = lateral + (rand(k, 7) - 0.5) * 0.22;
        const x = center.x + forward.x * along + side.x * lateralJitter;
        const z = center.z + forward.z * along + side.z * lateralJitter;
        dummy.position.set(x, heightAt(x, z) + 0.045 + 0.018 * rand(k, 8), z);
        dummy.rotation.set(0, rand(k, 9) * Math.PI, 0);
        dummy.scale.set(0.024 + 0.072 * rand(k, 10), 1, 0.012 + 0.042 * rand(k, 11));
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}

function foamTrailMesh() {
  const N = 520;
  const geo = foamPatchGeometry(10, 41);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: foamPatchTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  mesh.userData.update = (session, P, time, strength, heightAt) => {
    mesh.visible = strength > 0.025;
    mat.opacity = 0.32 * strength;
    if (!mesh.visible) return;
    for (let k = 0; k < N; k++) {
      const age = 0.08 + 3.8 * Math.pow(rand(k, 1), 0.78);
      const tt = time - age;
      if (tt < session.t[0]) {
        dummy.position.set(0, -10, 0); dummy.scale.setScalar(0);
      } else {
        const ii = indexAt(session.t, tt);
        const inext = Math.min(session.n - 1, ii + 3);
        let dx = P.x[inext] - P.x[ii], dz = -(P.y[inext] - P.y[ii]);
        const len = Math.hypot(dx, dz) || 1;
        dx /= len; dz /= len;
        const spread = 0.07 + age * 0.09;
        const lateral = (rand(k, 2) - 0.5) * spread * 2;
        const back = (rand(k, 3) - 0.5) * 0.28;
        const x = P.x[ii] - dx * back - dz * lateral;
        const z = -P.y[ii] - dz * back + dx * lateral;
        dummy.position.set(x, heightAt(x, z) + 0.04 + 0.012 * rand(k, 4), z);
        dummy.rotation.set(0, Math.atan2(-dz, dx) + (rand(k, 5) - 0.5) * 0.55, 0);
        dummy.scale.set(0.02 + 0.052 * rand(k, 6) + age * 0.006, 1, 0.009 + 0.026 * rand(k, 7));
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}

function sprayTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.45, "rgba(255,255,255,.72)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function sprayPoints() {
  const N = 110;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(N * 3);
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.095, map: sprayTexture(), transparent: true, opacity: 0, depthWrite: false, alphaTest: 0.03 });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.update = (center, forward, side, time, ride, wipeout) => {
    const strength = Math.max(ride * 0.75, wipeout);
    points.visible = strength > 0.025;
    mat.opacity = 0.76 * strength;
    if (!points.visible) return;
    for (let k = 0; k < N; k++) {
      const a = rand(k, 1), b = rand(k, 2), c = rand(k, 3);
      let x, y, z;
      if (wipeout > ride * 0.75) {
        const ang = a * Math.PI * 2 + time * (0.4 + b), r = 0.25 + 1.15 * b;
        x = center.x + Math.cos(ang) * r;
        z = center.z + Math.sin(ang) * r;
        y = center.y - 0.04 + 0.62 * c * strength + 0.05 * Math.sin(time * 5 + k);
      } else {
        const back = 0.15 + 1.55 * a, lateral = (b - 0.5) * (0.28 + 0.9 * a);
        x = center.x - forward.x * back + side.x * lateral;
        z = center.z - forward.z * back + side.z * lateral;
        y = center.y - 0.06 + 0.46 * c * Math.max(0.15, 1 - back / 1.8) + 0.035 * Math.sin(time * 7 + k);
      }
      positions[3 * k] = x; positions[3 * k + 1] = y; positions[3 * k + 2] = z;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return points;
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
  const crestFoam = crestFoamMesh(); crestFoam.renderOrder = 3; scene.add(crestFoam);
  const foamTrail = foamTrailMesh(); foamTrail.renderOrder = 3; scene.add(foamTrail);
  const spray = sprayPoints(); spray.renderOrder = 4; scene.add(spray);
  const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xd63a78, dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.28 }));
  scene.add(trail);
  const stamp = document.createElement("div"); stamp.className = "stamp"; stamp.textContent = "推定軌跡（創作）"; container.append(stamp);

  let lastPath = null;
  function render() {
    const { session, analysis, events, time, mode } = store.get();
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
      const yaw = att ? att.yaw[i] * Math.PI / 180 : 0;
      const ride = Math.max(eventEnergy(events, time, ["ride"]), 0.65 * eventEnergy(events, time, ["takeoff"]));
      const wipeout = eventEnergy(events, time, ["wipeout"], 1.2);
      const pathYaw = yaw;
      const forward = new THREE.Vector3(Math.cos(pathYaw), 0, -Math.sin(pathYaw));
      const side = new THREE.Vector3(Math.sin(pathYaw), 0, Math.cos(pathYaw));
      const heightAt = (x, z) => waterHeight(x, z, time, pos, forward, side, ride, wipeout) + sea.position.y;
      board.position.copy(pos).setY(heightAt(pos.x, pos.z) + 0.06 + 0.018 * Math.sin(time * 2.1 + pos.x * 0.13));
      sea.userData.update(time, pos, forward, side, ride, wipeout);
      if (P !== lastPath) {
        const pts = []; for (let k = 0; k < session.n; k += 5) pts.push(new THREE.Vector3(P.x[k], 0.09, -P.y[k]));
        trail.geometry.setFromPoints(pts); trail.computeLineDistances(); lastPath = P;
      }
      stamp.textContent = `推定軌跡・波・泡（創作）　推定速度 ${P.speed[i].toFixed(1)} m/s`;
      crestFoam.userData.update(pos, forward, side, time, Math.max(ride, wipeout * 0.9), heightAt);
      foamTrail.userData.update(session, P, time, Math.max(ride * 0.8, wipeout), heightAt);
      spray.userData.update(board.position, forward, side, time, ride, wipeout);
      const ahead = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(2.1 - 0.2 * ride);
      const cameraSide = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(2.7 - 0.2 * ride);
      camera.position.copy(pos).add(ahead).add(cameraSide).add(new THREE.Vector3(0, 1.3, 0));
      camera.lookAt(board.position.x - Math.cos(yaw) * 0.55, board.position.y + 0.1, board.position.z + Math.sin(yaw) * 0.55);
    } else {
      board.position.set(0, 0, 0);
      crestFoam.visible = foamTrail.visible = spray.visible = false;
      camera.position.set(-2.75, 0.95, 0.55); camera.lookAt(0.2, -0.05, 0);
    }
    renderer.render(scene, camera);
  }
  new ResizeObserver(render).observe(container);
  store.subscribe(render);
  return { render, renderer };
}
