import * as THREE from "three";
import { halfWidth } from "./planform.js";
import { indexAt } from "../core/session.js";
import { breakingMask, peelHeightScale, windowedCurlScale, CURL_SCALE_MIN } from "../core/curl.js";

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

const SHOW_VARIANT = "curl";

function eventEnergy(events, time, kinds, fade = 1.5) {
  let v = 0;
  for (const ev of events || []) {
    if (!kinds.includes(ev.kind)) continue;
    const d = time < ev.t0 ? ev.t0 - time : time > ev.t1 ? time - ev.t1 : 0;
    v = Math.max(v, Math.max(0, 1 - d / fade));
  }
  return v;
}

function pickRide(events, time) {
  const rides = (events || []).filter((e) => e.kind === "ride");
  if (!rides.length) return null;
  return rides.find((e) => time >= e.t0 - 2.2 && time <= e.t1 + 5.0)
    || rides.find((e) => time < e.t0 && e.t0 - time < 8)
    || [...rides].reverse().find((e) => time > e.t1 && time - e.t1 < 8)
    || null;
}

function rideFrame(events, session, P, att, time) {
  const ride = pickRide(events, time);
  if (!ride || !session || !P) return null;
  const i0 = indexAt(session.t, ride.t0);
  const yaw = (att?.yaw?.[i0] || 0) * Math.PI / 180;
  return {
    ride,
    t0: ride.t0,
    x0: P.x[i0], z0: -P.y[i0],
    fx: Math.cos(yaw), fz: -Math.sin(yaw),
    sx: Math.sin(yaw), sz: Math.cos(yaw),
    speed: 3.25,
    height: 1.62,
  };
}

function waveCoords(x, z, time, frame) {
  const rx = x - frame.x0, rz = z - frame.z0;
  const along = rx * frame.fx + rz * frame.fz;
  const lateral = rx * frame.sx + rz * frame.sz;
  const crest = frame.speed * (time - frame.t0) - 1.4;
  return { d: along - crest, lateral, along };
}

const sech2 = (x) => { const c = Math.cosh(x); return 1 / (c * c); };
const clamp01 = (x) => Math.max(0, Math.min(1, x));

function waveHeightWorld(x, z, time, frame, wipeout = 0) {
  const small = 0.045 * Math.sin(0.36 * x - 0.82 * time) + 0.026 * Math.sin(0.74 * z + 0.19 * x - 0.53 * time);
  if (!frame) return small;
  const { d, lateral } = waveCoords(x, z, time, frame);
  const rel = lateral - (frame.breakLat ?? 0);
  const width = d >= 0 ? 2.35 : 3.55;
  const dynamicHeight = 0.88 + 0.20 * (frame.curlScale ?? CURL_SCALE_MIN);
  const face = frame.height * dynamicHeight * peelHeightScale(rel) * sech2(d / width);
  const chop = 0.014 * Math.sin(2.1 * x + 1.3 * z + 2.7 * time) + 0.011 * Math.sin(1.6 * z - 2.2 * time);
  const chaos = wipeout * 0.08 * Math.sin(4.2 * x + 3.1 * z + 5.5 * time);
  return small + face + chop + chaos;
}

function waveNormalWorld(x, z, time, frame, wipeout = 0) {
  const e = 0.09;
  const dx = (waveHeightWorld(x + e, z, time, frame, wipeout) - waveHeightWorld(x - e, z, time, frame, wipeout)) / (2 * e);
  const dz = (waveHeightWorld(x, z + e, time, frame, wipeout) - waveHeightWorld(x, z - e, time, frame, wipeout)) / (2 * e);
  return new THREE.Vector3(-dx, 1, -dz).normalize();
}

function ocean() {
  const geo = new THREE.PlaneGeometry(62, 62, 120, 120);
  geo.rotateX(-Math.PI / 2);
  const colors = new Float32Array(geo.attributes.position.count * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.24, transparent: true, opacity: 0.96 }));
  mesh.position.y = -0.12;
  const base = Float32Array.from(geo.attributes.position.array);
  mesh.userData.update = (time, center, frame, wipeout) => {
    const p = geo.attributes.position;
    const c = geo.attributes.color;
    const H = frame?.height || 1;
    for (let i = 0; i < p.count; i++) {
      const x = base[3 * i] + center.x, z = base[3 * i + 2] + center.z;
      const h = waveHeightWorld(x, z, time, frame, wipeout);
      p.setY(i, h);
      const q = frame ? clamp01(h / (H * 0.95)) : 0.18;
      const wc = frame ? waveCoords(x, z, time, frame) : null;
      const rel = wc ? wc.lateral - (frame.breakLat ?? 0) : 0;
      const foamy = frame ? clamp01(1 - Math.abs(wc.d + 0.25) / 0.8) * breakingMask(rel) : 0;
      c.setXYZ(i,
        0.055 + 0.18 * q + 0.26 * foamy,
        0.31 + 0.31 * q + 0.28 * foamy,
        0.32 + 0.25 * q + 0.28 * foamy,
      );
    }
    p.needsUpdate = true; c.needsUpdate = true; geo.computeVertexNormals();
    mesh.position.x = center.x; mesh.position.z = center.z;
  };
  return mesh;
}

function foamPatchTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
  g.addColorStop(0, "rgba(255,255,255,.88)");
  g.addColorStop(0.56, "rgba(255,255,255,.5)");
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
  const N = 520;
  const geo = foamPatchGeometry(11, 31);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: foamPatchTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  mesh.userData.update = (time, frame, boardPos, strength, heightAt) => {
    mesh.visible = !!frame && strength > 0.025;
    mat.opacity = 0.48 * strength;
    if (!mesh.visible) return;
    const phase = frame.speed * (time - frame.t0) - 1.4;
    const brx = boardPos.x - frame.x0, brz = boardPos.z - frame.z0;
    const boardLat = brx * frame.sx + brz * frame.sz;
    for (let k = 0; k < N; k++) {
      const lateral = boardLat - 4.2 + rand(k, 4) * 7.0;
      const mask = breakingMask(lateral - boardLat);
      const behind = Math.pow(rand(k, 5), 1.8) * 2.8;
      const d = 0.12 - behind + (rand(k, 6) - 0.5) * 0.3;
      const along = phase + d;
      const x = frame.x0 + frame.fx * along + frame.sx * lateral;
      const z = frame.z0 + frame.fz * along + frame.sz * lateral;
      const lip = behind < 0.35 ? 1.25 : 1;
      dummy.position.set(x, heightAt(x, z) + 0.038 + 0.025 * rand(k, 8), z);
      dummy.rotation.set(0, Math.atan2(frame.sz, frame.sx) + (rand(k, 9) - 0.5) * 0.32, 0);
      dummy.scale.set((0.045 + 0.12 * rand(k, 10)) * lip * mask, 1, (0.018 + 0.065 * rand(k, 11)) * mask);
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}

function foamTrailMesh() {
  const N = 560;
  const geo = foamPatchGeometry(10, 41);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: foamPatchTexture(), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  mesh.userData.update = (session, P, time, strength, heightAt) => {
    mesh.visible = strength > 0.025;
    mat.opacity = 0.36 * strength;
    if (!mesh.visible) return;
    for (let k = 0; k < N; k++) {
      const age = 0.08 + 4.4 * Math.pow(rand(k, 1), 0.78);
      const tt = time - age;
      if (tt < session.t[0]) {
        dummy.position.set(0, -10, 0); dummy.scale.setScalar(0);
      } else {
        const ii = indexAt(session.t, tt);
        const inext = Math.min(session.n - 1, ii + 3);
        let dx = P.x[inext] - P.x[ii], dz = -(P.y[inext] - P.y[ii]);
        const len = Math.hypot(dx, dz) || 1;
        dx /= len; dz /= len;
        const spread = 0.07 + age * 0.1;
        const lateral = (rand(k, 2) - 0.5) * spread * 2;
        const back = (rand(k, 3) - 0.5) * 0.34;
        const x = P.x[ii] - dx * back - dz * lateral;
        const z = -P.y[ii] - dz * back + dx * lateral;
        dummy.position.set(x, heightAt(x, z) + 0.035 + 0.012 * rand(k, 4), z);
        dummy.rotation.set(0, Math.atan2(-dz, dx) + (rand(k, 5) - 0.5) * 0.4, 0);
        dummy.scale.set(0.024 + 0.06 * rand(k, 6) + age * 0.008, 1, 0.01 + 0.028 * rand(k, 7));
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(k, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}


function curlLipMesh() {
  const NU = 18, NV = 72;
  const positions = new Float32Array((NU + 1) * (NV + 1) * 3);
  const colors = new Float32Array((NU + 1) * (NV + 1) * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const idx = [];
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  geo.setIndex(idx);
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const u = i / NU, n = (j * (NU + 1) + i) * 3;
    const foam = Math.max(u < 0.12 ? (1 - u / 0.12) * 0.35 : 0, u > 0.48 ? (u - 0.48) / 0.52 : 0);
    colors[n] = 0.10 + 0.78 * foam; colors[n + 1] = 0.42 + 0.52 * foam; colors[n + 2] = 0.46 + 0.48 * foam;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.32, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.userData.update = (time, frame, boardPos, strength, curlScale = CURL_SCALE_MIN) => {
    mesh.visible = !!frame && strength > 0.03;
    mat.opacity = 0.42 * Math.min(1, strength + 0.10);
    if (!mesh.visible) return;
    const phase = frame.speed * (time - frame.t0) - 1.4;
    const brx = boardPos.x - frame.x0, brz = boardPos.z - frame.z0;
    const boardLat = brx * frame.sx + brz * frame.sz;
    for (let j = 0; j <= NV; j++) {
      const q = j / NV * 2 - 1;
      const lateral = boardLat + q * 8.4;
      const rel = lateral - boardLat;
      const endFade = Math.pow(Math.max(0, Math.cos(q * Math.PI / 2)), 1.6);
      const localCurl = strength * curlScale * breakingMask(rel) * endFade;
      for (let i = 0; i <= NU; i++) {
        const u = i / NU;
        const throwOut = (0.10 + 0.56 * Math.pow(u, 1.25)) * localCurl;
        const ripple = 0.045 * localCurl * Math.sin(lateral * 1.7 + u * 4.2 + time * 1.25);
        const dd = 0.03 + throwOut + ripple;
        const along = phase + dd + 0.035 * Math.sin(lateral * 0.63 + time * 0.8);
        const x = frame.x0 + frame.fx * along + frame.sx * lateral;
        const z = frame.z0 + frame.fz * along + frame.sz * lateral;
        const crestH = frame.height * (0.88 + 0.20 * curlScale) * peelHeightScale(rel);
        const small = 0.045 * Math.sin(0.36 * x - 0.82 * time) + 0.026 * Math.sin(0.74 * z + 0.19 * x - 0.53 * time);
        const sheetLift = (0.13 * Math.sin(Math.PI * u) - 0.34 * u * u) * localCurl;
        const y = -0.12 + small + crestH + sheetLift + 0.018 * localCurl * Math.sin(lateral * 2.3 + u * 5.1);
        const n = (j * (NU + 1) + i) * 3;
        positions[n] = x; positions[n + 1] = y; positions[n + 2] = z;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return mesh;
}

function noisyRingGeometry() {
  const geo = new THREE.RingGeometry(0.78, 1, 72, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const a = Math.atan2(y, x);
    const wobble = 1 + 0.055 * Math.sin(3 * a + 0.4) + 0.035 * Math.sin(7 * a + 1.2);
    pos.setXY(i, x * wobble, y * wobble);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function contactFoamMesh() {
  const shadowGeo = new THREE.CircleGeometry(1, 40);
  shadowGeo.rotateX(-Math.PI / 2);
  const ringGeo = noisyRingGeometry();
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x07555a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Group();
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  const foam = new THREE.Mesh(ringGeo, foamMat);
  shadow.scale.set(1.08, 1, 1.16);
  foam.position.y = 0.006;
  mesh.add(shadow, foam);
  mesh.userData.update = (pos, yaw, heightAt, strength) => {
    mesh.visible = strength > 0.02;
    shadowMat.opacity = 0.32 * strength;
    foamMat.opacity = 0.48 * strength;
    if (!mesh.visible) return;
    const back = 0.12;
    const x = pos.x - Math.cos(yaw) * back;
    const z = pos.z + Math.sin(yaw) * back;
    mesh.position.set(x, heightAt(x, z) + 0.026, z);
    mesh.rotation.set(0, yaw, 0);
    mesh.scale.set(1.05, 1, 0.40);
  };
  return mesh;
}

function lipSprayPoints() {
  const N = 170;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(N * 3);
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.052, map: sprayTexture(), transparent: true, opacity: 0, depthWrite: false, alphaTest: 0.03 });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.update = (time, frame, boardPos, strength, curlScale, heightAt) => {
    points.visible = !!frame && strength > 0.03;
    mat.opacity = 0.36 * strength;
    if (!points.visible) return;
    const phase = frame.speed * (time - frame.t0) - 1.4;
    const brx = boardPos.x - frame.x0, brz = boardPos.z - frame.z0;
    const boardLat = brx * frame.sx + brz * frame.sz;
    for (let k = 0; k < N; k++) {
      const lateral = boardLat - 3.8 + 3.6 * rand(k, 71) + 0.06 * Math.sin(time * 2.1 + k);
      const mask = breakingMask(lateral - boardLat);
      if (mask < 0.04) {
        positions[3 * k] = 0; positions[3 * k + 1] = -20; positions[3 * k + 2] = 0;
        continue;
      }
      const along = phase + 0.12 + (0.15 + 0.68 * rand(k, 72)) * curlScale;
      const x = frame.x0 + frame.fx * along + frame.sx * lateral;
      const z = frame.z0 + frame.fz * along + frame.sz * lateral;
      const lift = (0.035 + 0.34 * rand(k, 73)) * curlScale * mask;
      positions[3 * k] = x;
      positions[3 * k + 1] = heightAt(x, z) + lift + 0.025 * Math.sin(time * 5.0 + k);
      positions[3 * k + 2] = z;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return points;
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
  const N = 130;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(N * 3);
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.085, map: sprayTexture(), transparent: true, opacity: 0, depthWrite: false, alphaTest: 0.03 });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.update = (center, forward, side, time, ride, wipeout, turn) => {
    const strength = Math.max(ride * (0.25 + 0.75 * turn), wipeout);
    points.visible = strength > 0.025;
    mat.opacity = 0.72 * strength;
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
        const back = 0.08 + 1.35 * a, lateral = (b - 0.5) * (0.18 + 0.75 * a);
        x = center.x - forward.x * back + side.x * lateral;
        z = center.z - forward.z * back + side.z * lateral;
        y = center.y - 0.04 + 0.42 * c * Math.max(0.15, 1 - back / 1.6) + 0.035 * Math.sin(time * 7 + k);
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
  scene.fog = new THREE.Fog(0xeef2ec, 7, 34);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 200);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x537a77, 1.45));
  const sun = new THREE.DirectionalLight(0xffffff, 1.7); sun.position.set(2, 4, 3); scene.add(sun);

  const board = boardMesh(); scene.add(board);
  const lab = tank(); scene.add(lab);
  const sea = ocean(); scene.add(sea);
  const crestFoam = crestFoamMesh(); crestFoam.renderOrder = 3; scene.add(crestFoam);
  const foamTrail = foamTrailMesh(); foamTrail.renderOrder = 3; scene.add(foamTrail);
  const curlLip = curlLipMesh(); curlLip.renderOrder = 2; scene.add(curlLip);
  const contactFoam = contactFoamMesh(); contactFoam.renderOrder = 3; scene.add(contactFoam);
  const lipSpray = lipSprayPoints(); lipSpray.renderOrder = 4; scene.add(lipSpray);
  const spray = sprayPoints(); spray.renderOrder = 4; scene.add(spray);
  const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xd63a78, dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.12 }));
  scene.add(trail);
  const stamp = document.createElement("div"); stamp.className = "stamp stamp-chip"; stamp.hidden = true; container.append(stamp);

  let lastPath = null;
  function render() {
    const { session, analysis, events, time, mode } = store.get();
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const show = mode === "show" && analysis?.path;
    lab.visible = !show; sea.visible = !!show; trail.visible = !!show && SHOW_VARIANT === "flow"; stamp.hidden = !show;
    const att = analysis?.attitude;
    const i = session ? indexAt(session.t, time) : 0;
    if (att) board.quaternion.copy(toThreeQuat(att.quat, 4 * i)); else board.quaternion.identity();
    if (show) {
      const P = analysis.path;
      const pos = new THREE.Vector3(P.x[i], 0, -P.y[i]);
      const yaw = att ? att.yaw[i] * Math.PI / 180 : 0;
      const ride = Math.max(eventEnergy(events, time, ["ride"]), 0.65 * eventEnergy(events, time, ["takeoff"]));
      const wipeout = eventEnergy(events, time, ["wipeout"], 1.2);
      const frame = rideFrame(events, session, P, att, time);
      let curlScale = CURL_SCALE_MIN;
      if (frame) {
        const brx = pos.x - frame.x0, brz = pos.z - frame.z0;
        frame.breakLat = brx * frame.sx + brz * frame.sz;
        const board = analysis.board;
        const curl = windowedCurlScale({
          t: session.t, speed: P.speed, pitch: att.pitch, roll: att.roll,
          gx: board.gx, gy: board.gy, gz: board.gz,
        }, i);
        curlScale = curl.scale;
        frame.curlScale = curlScale;
        window.__curlDebug = { time, scale: curl.scale, intensity: curl.intensity, input: curl.input, components: curl.components };
      } else {
        window.__curlDebug = { time, scale: 0, intensity: 0, input: null, components: null };
      }
      const heightAt = (x, z) => waveHeightWorld(x, z, time, frame, wipeout) + sea.position.y;
      const surfaceY = heightAt(pos.x, pos.z);
      const normal = waveNormalWorld(pos.x, pos.z, time, frame, wipeout);
      const clearance = 0.052;
      board.position.set(pos.x + normal.x * clearance, surfaceY + normal.y * clearance, pos.z + normal.z * clearance);
      sea.userData.update(time, pos, frame, wipeout);
      if (P !== lastPath) {
        const pts = []; for (let k = 0; k < session.n; k += 5) pts.push(new THREE.Vector3(P.x[k], 0.09, -P.y[k]));
        trail.geometry.setFromPoints(pts); trail.computeLineDistances(); lastPath = P;
      }
      const boardForward = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const boardSide = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const turn = att ? clamp01(Math.abs(att.roll[i] || 0) / 34) : 0;
      const lipStrength = Math.max(0, ride * (1 - 0.90 * wipeout));
      crestFoam.userData.update(time, frame, pos, Math.max(ride * 0.88, wipeout), heightAt);
      curlLip.userData.update(time, frame, pos, lipStrength, curlScale);
      contactFoam.userData.update(pos, yaw, heightAt, Math.max(0.48, ride * 0.65) * (1 - 0.75 * wipeout));
      lipSpray.userData.update(time, frame, pos, lipStrength, curlScale, heightAt);
      stamp.textContent = `創作: 位置・波・泡  ${P.speed[i].toFixed(1)} m/s`;
      foamTrail.userData.update(session, P, time, Math.max(ride * 0.82, wipeout), heightAt);
      spray.userData.update(board.position, boardForward, boardSide, time, ride, wipeout, turn);
      const fx = frame?.fx ?? Math.cos(yaw), fz = frame?.fz ?? -Math.sin(yaw);
      const sx = frame?.sx ?? Math.sin(yaw), sz = frame?.sz ?? Math.cos(yaw);
      camera.position.set(
        pos.x + fx * 2.65 + sx * 2.95,
        board.position.y + 1.02,
        pos.z + fz * 2.65 + sz * 2.95,
      );
      camera.lookAt(pos.x - fx * 0.48, board.position.y + 0.04, pos.z - fz * 0.48);
    } else {
      board.position.set(0, 0, 0);
      crestFoam.visible = foamTrail.visible = spray.visible = curlLip.visible = contactFoam.visible = lipSpray.visible = false;
      camera.position.set(-2.75, 0.95, 0.55); camera.lookAt(0.2, -0.05, 0);
    }
    renderer.render(scene, camera);
  }
  new ResizeObserver(render).observe(container);
  store.subscribe(render);
  return { render, renderer };
}
