// Frames: sensor (s) -> board (b: x nose, y left/port, z up) -> world (w: z up, yaw relative).
// Quaternions are Hamilton [w, x, y, z], body->world.
export const DEG = Math.PI / 180;

export function quatToMat(q) {
  const [w, x, y, z] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}
// pitch: nose up +, roll: right rail down +, yaw: nose turning left + (deg)
export function matToEuler(R) {
  return {
    pitch: Math.asin(Math.max(-1, Math.min(1, R[2][0]))) / DEG,
    roll: Math.atan2(R[2][1], R[2][2]) / DEG,
    yaw: Math.atan2(R[1][0], R[0][0]) / DEG,
  };
}
// Inverse of matToEuler: R = Rz(yaw) * Ry(-pitch) * Rx(roll)
export function eulerToQuat(pitchDeg, rollDeg, yawDeg) {
  const h = (a) => (a * DEG) / 2;
  const qz = [Math.cos(h(yawDeg)), 0, 0, Math.sin(h(yawDeg))];
  const qy = [Math.cos(h(-pitchDeg)), 0, Math.sin(h(-pitchDeg)), 0];
  const qx = [Math.cos(h(rollDeg)), Math.sin(h(rollDeg)), 0, 0];
  return quatMul(quatMul(qz, qy), qx);
}
export function quatMul(a, b) {
  return [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
}
export const matVec = (M, v) => [0, 1, 2].map((r) => M[r][0] * v[0] + M[r][1] * v[1] + M[r][2] * v[2]);
export const transpose = (M) => [0, 1, 2].map((r) => [0, 1, 2].map((c) => M[c][r]));
export const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
