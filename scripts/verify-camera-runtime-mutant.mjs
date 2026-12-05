// Runtime proof that the executable camera writer matters: temporarily apply the
// free-writer mutant, run the freecamera e2e slice, and require the drag-motion
// runtime check to fail. The source file is always restored.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cameraPath = join(root, "src/ui/camera.js");
const original = readFileSync(cameraPath, "utf8");
const anchor = 'if (state === "free") return "orbit-controls";';
const mutant = original.replace(anchor, 'if (state === "free") return "default-camera";');
if (mutant === original) {
  console.error("STALE runtime mutant: cameraWriter anchor not found");
  process.exit(1);
}
const build = () => spawnSync(process.execPath, [join(root, "scripts/build.mjs")], { encoding: "utf8" });
writeFileSync(cameraPath, mutant);
let run;
try {
  const mutantBuild = build();
  if (mutantBuild.status !== 0) {
    console.error(`mutant build failed:\n${mutantBuild.stdout || ""}${mutantBuild.stderr || ""}`);
    process.exitCode = 1;
  } else {
    run = spawnSync(process.execPath, [join(root, "scripts/e2e.mjs"), "freecamera"], { encoding: "utf8", timeout: 120000 });
  }
} finally {
  writeFileSync(cameraPath, original);
  const restoreBuild = build();
  if (restoreBuild.status !== 0) {
    console.error(`restore build failed:\n${restoreBuild.stdout || ""}${restoreBuild.stderr || ""}`);
    process.exitCode = 1;
  }
}
if (process.exitCode) process.exit(process.exitCode);
const output = `${run.stdout || ""}\n${run.stderr || ""}`;
const motionFailed = /^FAIL\s+drag changes the camera transform/m.test(output);
console.log(motionFailed ? "CAUGHT  free-writer mutant changes real camera behavior" : "MISSED  free-writer mutant did not fail the drag-motion e2e check");
console.log(output.split("\n").filter((line) => line.includes("drag changes the camera transform") || line.includes("drag enters the free orbit state")).join("\n"));
process.exit(motionFailed ? 0 : 1);
