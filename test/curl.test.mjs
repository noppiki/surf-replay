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

test("curlScaleFromImu is pure", () => {
  const input = { speed: 5.4, tiltDeg: 27, angularRateDegS: 61 };
  assert.deepEqual(curlScaleFromImu(input), curlScaleFromImu(input));
});

test("windowedCurlScale smooths an isolated gyro spike without hidden renderer state", () => {
  const n = 201;
  const t = Float64Array.from({ length: n }, (_, i) => i * 0.01);
  const speed = Float32Array.from({ length: n }, () => 1);
  const pitch = new Float32Array(n);
  const roll = new Float32Array(n);
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const gz = new Float32Array(n);
  const mid = 100;
  gz[mid] = 220;
  const args = { t, speed, pitch, roll, gx, gy, gz };
  const smoothed = windowedCurlScale(args, mid, 0.35);
  const raw = curlScaleFromImu({ speed: 1, tiltDeg: 0, angularRateDegS: 220 });
  assert.ok(smoothed.scale < raw.scale - 0.05, `windowed ${smoothed.scale} below raw spike ${raw.scale}`);
  assert.deepEqual(windowedCurlScale(args, mid, 0.35), smoothed, "same samples in, same value out");
});
