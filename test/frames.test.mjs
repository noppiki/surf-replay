import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { eulerToQuat } from "../src/core/rot.js";
import { toThreeQuat } from "../src/ui/scene3d.js";

// Board mesh in three.js: nose +X, deck +Y, right rail +Z (world y = left maps to -Z).
const rightRail = new THREE.Vector3(0, 0, 0.26), nose = new THREE.Vector3(0.95, 0, 0);
const at = (p, r, y, v) => v.clone().applyQuaternion(toThreeQuat(eulerToQuat(p, r, y), 0));

test("roll +30 puts the right rail down on screen", () => { assert.ok(at(0, 30, 0, rightRail).y < -0.1); });
test("pitch +20 lifts the nose", () => { assert.ok(at(20, 0, 0, nose).y > 0.3); });
test("yaw +40 (left turn) swings the nose to the left (-Z)", () => { assert.ok(at(0, 0, 40, nose).z < -0.5); });
