import { indexAt } from "./session.js";

export const CURL_SCALE_MIN = 0.25;
export const CURL_SCALE_MAX = 1.25;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const clamp01 = (x) => clamp(x, 0, 1);
const norm = (x, lo, hi) => clamp01((x - lo) / (hi - lo));

// Pure mapping from IMU-derived ride intensity to curl size.
// speed: invented show-mode speed estimate [m/s]
// tiltDeg: magnitude of measured board inclination sqrt(pitch^2 + roll^2) [deg]
// angularRateDegS: magnitude of bias-corrected measured gyro rate [deg/s]
// Every input is a magnitude and every input is non-decreasing in its effect.
export function curlScaleFromImu({ speed, tiltDeg, angularRateDegS }) {
  const speedN = norm(speed, 1.0, 6.5);
  const tiltN = norm(tiltDeg, 3.0, 35.0);
  const rateN = norm(angularRateDegS, 10.0, 90.0);
  const coupled = Math.sqrt(speedN * tiltN);
  const maneuver = rateN * (0.55 * speedN + 0.45 * tiltN);
  const raw = clamp01(0.72 * coupled + 0.28 * maneuver);
  const intensity = Math.pow(raw, 1.3);
  const scale = CURL_SCALE_MIN + (CURL_SCALE_MAX - CURL_SCALE_MIN) * intensity;
  return { scale, intensity, components: { speedN, tiltN, rateN, coupled, maneuver } };
}

// Finite-window smoothing: a pure function of the recorded samples, with no recursive renderer state.
export function windowedCurlScale({ t, speed, pitch, roll, gx, gy, gz }, centerIndex, halfWindowSec = 0.35) {
  const time = t[centerIndex];
  const i0 = indexAt(t, Math.max(t[0], time - halfWindowSec));
  const i1 = indexAt(t, Math.min(t[t.length - 1], time + halfWindowSec));
  let n = 0, sp = 0, ti = 0, rate = 0;
  for (let i = i0; i <= i1; i++) {
    sp += speed[i] || 0;
    ti += Math.hypot(pitch[i] || 0, roll[i] || 0);
    rate += Math.hypot(gx[i] || 0, gy[i] || 0, gz[i] || 0);
    n++;
  }
  const input = { speed: sp / n, tiltDeg: ti / n, angularRateDegS: rate / n };
  return { ...curlScaleFromImu(input), input, window: [i0, i1] };
}

// rel < 0 is the already-broken side behind the rider; rel > 0 is the unbroken shoulder ahead.
export function smoothstep(edge0, edge1, x) {
  const q = clamp01((x - edge0) / (edge1 - edge0));
  return q * q * (3 - 2 * q);
}

export function breakingMask(rel) {
  return 1 - smoothstep(0.8, 3.2, rel);
}

// Highest near the breaking peak, lower toward the shoulder, and partly collapsed farther behind.
export function peelHeightScale(rel) {
  const peak = Math.exp(-Math.pow((rel + 1.5) / 3.0, 2));
  const shoulderDrop = smoothstep(0.2, 6.5, rel);
  return clamp(0.55 + 0.45 * peak - 0.25 * shoulderDrop, 0.38, 1.0);
}
