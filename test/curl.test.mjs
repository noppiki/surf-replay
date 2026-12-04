import { test } from "node:test";
import assert from "node:assert/strict";
import { CURL_SCALE_MAX, CURL_SCALE_MIN, curlScaleFromImu, windowedCurlScale } from "../src/core/curl.js";

test("curlScaleFromImu is bounded for extreme inputs", () => {
  for (const speed of [-10, 0, 1, 4, 6.5, 30]) {
    for (const tiltDeg of [-20, 0, 8, 35, 120]) {
      for (const angularRateDegS of [-50, 0, 30, 90, 500]) {
        const r = curlScaleFromImu({ speed, tiltDeg, angularRateDegS });
        assert.ok(Number.isFinite(r.scale));
        assert.ok(r.scale >= CURL_SCALE_MIN && r.scale <= CURL_SCALE_MAX, `${r.scale} within bounds`);
        assert.ok(r.intensity >= 0 && r.intensity <= 1);
      }
    }
  }
});

test("curlScaleFromImu is non-decreasing in each IMU-derived magnitude", () => {
  const base = { speed: 3.5, tiltDeg: 16, angularRateDegS: 45 };
  for (const key of ["speed", "tiltDeg", "angularRateDegS"]) {
    let prev = -Infinity;
    for (const add of [0, 0.25, 1, 3, 10, 100]) {
      const input = { ...base, [key]: base[key] + add };
      const scale = curlScaleFromImu(input).scale;
      assert.ok(scale + 1e-12 >= prev, `${key}: ${scale} >= ${prev}`);
      prev = scale;
    }
  }
});

test("curlScaleFromImu has a perceptible low/mid/high dynamic range", () => {
  const low = curlScaleFromImu({ speed: 2.7, tiltDeg: 5, angularRateDegS: 23 });
  const mid = curlScaleFromImu({ speed: 5.7, tiltDeg: 11, angularRateDegS: 38 });
  const high = curlScaleFromImu({ speed: 6.1, tiltDeg: 33, angularRateDegS: 52 });
  // 0.55 is over half of the configured output span (CURL_SCALE_MAX - CURL_SCALE_MIN = 1.0).
  // Because lip throw scales linearly with this value, that spread is large enough to read
  // as a different size rather than a minor brightness/geometry variation in side-by-side stills.
  assert.ok(high.scale - low.scale >= 0.55, `spread ${high.scale - low.scale}`);
  assert.ok(mid.scale > low.scale + 0.10, `mid ${mid.scale} clearly above low ${low.scale}`);
  assert.ok(high.scale > mid.scale + 0.25, `high ${high.scale} clearly above mid ${mid.scale}`);
});

test("curlScaleFromImu is pure", () => {
  const input = { speed: 5.4, tiltDeg: 27, angularRateDegS: 61 };
  assert.deepEqual(curlScaleFromImu(input), curlScaleFromImu(input));
});

test("windowedCurlScale smooths an isolated gyro spike without hidden renderer state", () => {
  const n = 201;
  const t = Float64Array.from({ length: n }, (_, i) => i * 0.01);
  const speed = Float32Array.from({ length: n }, () => 3.5);
  const pitch = new Float32Array(n);
  const roll = Float32Array.from({ length: n }, () => 12);
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const gz = new Float32Array(n);
  const mid = 100;
  gz[mid] = 220;
  const args = { t, speed, pitch, roll, gx, gy, gz };
  const smoothed = windowedCurlScale(args, mid, 0.35);
  const raw = curlScaleFromImu({ speed: 3.5, tiltDeg: 12, angularRateDegS: 220 });
  assert.ok(smoothed.scale < raw.scale - 0.05, `windowed ${smoothed.scale} below raw spike ${raw.scale}`);
  assert.deepEqual(windowedCurlScale(args, mid, 0.35), smoothed, "same samples in, same value out");
});
