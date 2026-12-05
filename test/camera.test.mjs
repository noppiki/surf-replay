import { test } from "node:test";
import assert from "node:assert/strict";
import { CAMERA_EVENTS, CAMERA_STATES, cameraTransitions, cameraWriter, clearOrbitControlMotion, freeOffsetFromSpec, orbitControlMotion, parseCameraUrl, transitionCameraState } from "../src/ui/camera.js";

test("camera state table is total and exhaustive across every state x event", () => {
  for (const state of CAMERA_STATES) {
    assert.deepEqual(Object.keys(cameraTransitions[state]).sort(), [...CAMERA_EVENTS].sort(), `${state} defines every event`);
    for (const event of CAMERA_EVENTS) {
      const next = transitionCameraState(state, event);
      assert.ok(CAMERA_STATES.includes(next), `${state} --${event}--> ${next}`);
      assert.match(cameraWriter(next), /^(default-camera|orbit-controls|return-tween)$/);
    }
  }
});

test("camera ownership is exclusive in every state", () => {
  assert.equal(cameraWriter("default"), "default-camera");
  assert.equal(cameraWriter("free"), "orbit-controls");
  assert.equal(cameraWriter("returning"), "return-tween");
  assert.equal(new Set(CAMERA_STATES.map(cameraWriter)).size, CAMERA_STATES.length);
});

test("context changes reset to the default camera", () => {
  for (const state of CAMERA_STATES) assert.equal(transitionCameraState(state, "CONTEXT"), "default");
});

test("orbit input enters free and cancels an in-progress return", () => {
  assert.equal(transitionCameraState("default", "ORBIT"), "free");
  assert.equal(transitionCameraState("returning", "ORBIT"), "free");
});

test("reset starts a return only from free and completion lands in default", () => {
  assert.equal(transitionCameraState("free", "RESET"), "returning");
  assert.equal(transitionCameraState("returning", "DONE"), "default");
  assert.equal(transitionCameraState("default", "RESET"), "default");
});

test("camera URL parser clamps reproducible free-view specs", () => {
  assert.equal(parseCameraUrl(new URLSearchParams("mode=show")), null);
  assert.deepEqual(parseCameraUrl(new URLSearchParams("cam=free&az=120&el=25&dist=5")), { azDeg: 120, elDeg: 25, distance: 5 });
  assert.deepEqual(parseCameraUrl(new URLSearchParams("cam=free&az=x&el=-20&dist=99")), { azDeg: 35, elDeg: 2, distance: 12 });
  assert.deepEqual(parseCameraUrl(new URLSearchParams("cam=free")), { azDeg: 35, elDeg: 18, distance: 4.4 });
});

test("free-view spherical offset is y-up and preserves distance", () => {
  const o = freeOffsetFromSpec({ azDeg: 0, elDeg: 0, distance: 3 });
  assert.ok(Math.abs(o.x - 3) < 1e-12 && Math.abs(o.y) < 1e-12 && Math.abs(o.z) < 1e-12);
  const q = freeOffsetFromSpec({ azDeg: 120, elDeg: 25, distance: 5 });
  assert.ok(Math.abs(Math.hypot(q.x, q.y, q.z) - 5) < 1e-12);
});

test("clearing orbit control motion removes rotate, pan, and zoom inertia", () => {
  const controls = { _sphericalDelta: { theta: 0.2, phi: -0.1 }, _panOffset: { x: 0.3, y: 0, z: 0.4, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, _scale: 1.2 };
  assert.ok(orbitControlMotion(controls) > 0);
  clearOrbitControlMotion(controls);
  assert.equal(orbitControlMotion(controls), 0);
  assert.equal(controls._scale, 1);
});
