// Writes the synthetic demo sessions (with ground-truth labels) into samples/.
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { synthSession } from "../src/core/synth.js";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../samples");
const syn = synthSession({ seed: 7, mountYawDeg: 180 });
writeFileSync(join(dir, "SYNTH01.CSV"), syn.csv);
writeFileSync(join(dir, "SYNTH01.labels.json"), JSON.stringify(syn.labels, null, 1));
writeFileSync(join(dir, "SYNTH01.memo.txt"),
  "合成データ（検証用）。実測ではありません。\n台本: 静止 → 座り → パドル 18s → テイクオフ → ライド 12s（ターン4）→ 座り → パドル 14s → テイクオフ → ライド 7s（ターン2）→ ワイプアウト → 座り\n装着: センサーを14°ピッチ・8°ロール傾けて固定、NOSE = -X（XIAO USB-C 端子側）、ジャイロのバイアス 2 °/s\n");
console.log("wrote samples/SYNTH01.*", syn.labels.length, "labels");
