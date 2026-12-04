import { DEG, quatToMat, matToEuler, eulerToQuat } from "./rot.js";

export const AHRS_DEFAULTS = { beta: 0.033, gate: 0.15 }; // best with an imperfect gyro (2% scale, 1.5 dps drift): docs/ahrs-experiment-imperfect.txt
const DT_MIN = 0.001, DT_MAX = 0.05;

// Madgwick IMU (gyro + accel) update. q: Float64Array(4) body->world, mutated.
export function madgwickStep(q, gx, gy, gz, ax, ay, az, dt, beta) {
  let [q0, q1, q2, q3] = q;
  let qd0 = 0.5 * (-q1 * gx - q2 * gy - q3 * gz);
  let qd1 = 0.5 * (q0 * gx + q2 * gz - q3 * gy);
  let qd2 = 0.5 * (q0 * gy - q1 * gz + q3 * gx);
  let qd3 = 0.5 * (q0 * gz + q1 * gy - q2 * gx);
  const an = Math.hypot(ax, ay, az);
  if (beta > 0 && an > 0) {
    ax /= an; ay /= an; az /= an;
    const _2q0 = 2 * q0, _2q1 = 2 * q1, _2q2 = 2 * q2, _2q3 = 2 * q3;
    const _4q0 = 4 * q0, _4q1 = 4 * q1, _4q2 = 4 * q2, _8q1 = 8 * q1, _8q2 = 8 * q2;
    const q0q0 = q0 * q0, q1q1 = q1 * q1, q2q2 = q2 * q2, q3q3 = q3 * q3;
    let s0 = _4q0 * q2q2 + _2q2 * ax + _4q0 * q1q1 - _2q1 * ay;
    let s1 = _4q1 * q3q3 - _2q3 * ax + 4 * q0q0 * q1 - _2q0 * ay - _4q1 + _8q1 * q1q1 + _8q1 * q2q2 + _4q1 * az;
    let s2 = 4 * q0q0 * q2 + _2q0 * ax + _4q2 * q3q3 - _2q3 * ay - _4q2 + _8q2 * q1q1 + _8q2 * q2q2 + _4q2 * az;
    let s3 = 4 * q1q1 * q3 - _2q1 * ax + 4 * q2q2 * q3 - _2q2 * ay;
    const sn = Math.hypot(s0, s1, s2, s3);
    if (sn > 0) { qd0 -= (beta * s0) / sn; qd1 -= (beta * s1) / sn; qd2 -= (beta * s2) / sn; qd3 -= (beta * s3) / sn; }
  }
  q0 += qd0 * dt; q1 += qd1 * dt; q2 += qd2 * dt; q3 += qd3 * dt;
  const n = Math.hypot(q0, q1, q2, q3);
  q[0] = q0 / n; q[1] = q1 / n; q[2] = q2 / n; q[3] = q3 / n;
}

function quatFromGravity(ax, ay, az) {
  const an = Math.hypot(ax, ay, az);
  return Float64Array.from(eulerToQuat(Math.asin(ax / an) / DEG, Math.atan2(ay, az) / DEG, 0));
}

// Board-frame columns (g, deg/s) + time -> attitude series.
export function runAhrs(t, b, { beta = AHRS_DEFAULTS.beta, gate = AHRS_DEFAULTS.gate } = {}) {
  const n = t.length;
  const q = quatFromGravity(b.ax[0], b.ay[0], b.az[0]);
  const quat = new Float32Array(4 * n), pitch = new Float32Array(n), roll = new Float32Array(n), yaw = new Float32Array(n);
  let yawPrev = 0, yawUnwrap = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const dt = Math.min(DT_MAX, Math.max(DT_MIN, t[i] - t[i - 1]));
      const am = Math.hypot(b.ax[i], b.ay[i], b.az[i]);
      const bi = gate != null && Math.abs(am - 1) > gate ? 0 : beta;
      madgwickStep(q, b.gx[i] * DEG, b.gy[i] * DEG, b.gz[i] * DEG, b.ax[i], b.ay[i], b.az[i], dt, bi);
    }
    quat.set(q, 4 * i);
    const e = matToEuler(quatToMat(q));
    pitch[i] = e.pitch; roll[i] = e.roll;
    let d = e.yaw - yawPrev; if (d > 180) d -= 360; if (d < -180) d += 360;
    yawUnwrap += i ? d : e.yaw; yawPrev = e.yaw; yaw[i] = yawUnwrap;
  }
  return { quat, pitch, roll, yaw };
}
