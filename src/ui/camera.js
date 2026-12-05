// Camera ownership state machine. This module is renderer-independent so the
// full state/event product can be checked without a browser.
export const CAMERA_STATES = Object.freeze(["default", "free", "returning"]);
export const CAMERA_EVENTS = Object.freeze(["ORBIT", "RESET", "CONTEXT", "DONE", "LOAD_FREE"]);

// Total transition table: every state x event pair is defined. DONE outside
// RETURNING is a malformed/late completion notification and is deliberately ignored.
export const cameraTransitions = Object.freeze({
  default: Object.freeze({ ORBIT: "free", RESET: "default", CONTEXT: "default", DONE: "default", LOAD_FREE: "free" }),
  free: Object.freeze({ ORBIT: "free", RESET: "returning", CONTEXT: "default", DONE: "free", LOAD_FREE: "free" }),
  returning: Object.freeze({ ORBIT: "free", RESET: "returning", CONTEXT: "default", DONE: "default", LOAD_FREE: "free" }),
});

export function transitionCameraState(state, event) {
  if (!Object.hasOwn(cameraTransitions, state)) throw new Error(`unknown camera state: ${state}`);
  if (!Object.hasOwn(cameraTransitions[state], event)) throw new Error(`unknown camera event: ${event}`);
  return cameraTransitions[state][event];
}

// Exactly one writer may own the camera transform in a state. The render loop
// uses this as the single ownership rule; dual writers are a defect, not a blend.
export function cameraWriter(state) {
  if (state === "default") return "default-camera";
  if (state === "free") return "orbit-controls";
  if (state === "returning") return "return-tween";
  throw new Error(`unknown camera state: ${state}`);
}

export function orbitControlMotion(controls) {
  const spin = controls?._sphericalDelta ? Math.hypot(controls._sphericalDelta.theta || 0, controls._sphericalDelta.phi || 0) : 0;
  const panVector = controls?._panOffset;
  const pan = panVector ? Math.hypot(panVector.x || 0, panVector.y || 0, panVector.z || 0) : 0;
  const zoom = Math.abs((controls?._scale ?? 1) - 1);
  return spin + pan + zoom;
}

export function clearOrbitControlMotion(controls) {
  if (controls?._sphericalDelta) {
    controls._sphericalDelta.theta = 0;
    controls._sphericalDelta.phi = 0;
  }
  controls?._panOffset?.set?.(0, 0, 0);
  if (controls && "_scale" in controls) controls._scale = 1;
}

const finiteOr = (value, fallback) => Number.isFinite(value) ? value : fallback;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export function parseCameraUrl(params) {
  if (!params || params.get("cam") !== "free") return null;
  const numberParam = (key, fallback) => {
    const raw = params.get(key);
    return raw == null || raw === "" ? fallback : finiteOr(Number(raw), fallback);
  };
  const azDeg = numberParam("az", 35);
  const elDeg = clamp(numberParam("el", 18), 2, 80);
  const distance = clamp(numberParam("dist", 4.4), 0.8, 12);
  return { azDeg, elDeg, distance };
}

// y-up offset used by three.js. az=0 places the camera on +X; positive azimuth
// moves toward +Z. Elevation is degrees above the water-parallel XZ plane.
export function freeOffsetFromSpec({ azDeg, elDeg, distance }) {
  const az = azDeg * Math.PI / 180, el = elDeg * Math.PI / 180;
  const flat = distance * Math.cos(el);
  return { x: flat * Math.cos(az), y: distance * Math.sin(el), z: flat * Math.sin(az) };
}
