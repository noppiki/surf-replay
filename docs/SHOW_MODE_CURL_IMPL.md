# 演出モード B案（崩れるカール）本実装レポート

## Step0: `/reframe` → `/sharpen` 変換後指示（作業正本）

**この Step0 は、この修正ラウンド（2026-12-05 02:25 JST の orchestrator gate 指摘後）に書いたものである。** 前ラウンドの再構成文ではなく、今回実際に作業した正本としてここに残す。

### `/reframe` で固定する用語

1. **perceptual dynamic range**: 数値が違うだけでなく、並べた静止画で初見の人が一瞥して区別できる出力幅。
2. **coupled control input**: 速度だけ・傾斜だけでは大きくせず、速度と傾斜がそろった時に強くなる合成入力。各入力については単調性を保つ。
3. **bounded monotonic transfer function**: 上限・下限を持ち、どの入力を増やしても出力が減らない対応付け。
4. **finite-window estimator**: 再帰的な描画状態を持たず、記録済み系列の有限窓から毎回再計算する平滑化。
5. **directional contact cue**: 面の上に置いた楕円やリングではなく、進行方向に沿ったレール泡・航跡筋で接触を示す手がかり。
6. **negative visual evidence**: 「リングが無い」こと自体を画像で確認する証拠。数値やコードだけで済ませない。

### `/sharpen` で固定する判断

- 一流の実装者なら、scale の表を見て納得するのではなく、**低/中/高入力の静止画を同じレイアウトで並べ、ラベルを隠しても大小が読めるか**を先に確認する。
- 最も生の素材は、前回のモンタージュではなく、現在の `SYNTH01.CSV` から計算した `speed/pitch/roll/gyro`、その時刻の `window.__curlDebug`、実際の描画画像である。
- 使う方法は、結合型の有界単調マッピング、有限窓平滑化、spread を直接 assert する node:test、headless Chrome の同条件キャプチャ、ラベル付きモンタージュである。
- 実装者以外に正しさを示すものは、21件の node:test、FSM 検証、build/e2e、`curl-metrics.json`、低/中/高モンタージュである。
- 実験で決められるのは結合強さ・出力レンジ・接地泡の形。自然寄りかどうか、どの程度の泡量が好みかは実験だけでは決まらないのでオーナー判断に残す。

### 変換後指示（この修正ラウンドで実際に従ったもの）

1. 同じブランチ `feat/show-mode-breaking-curl` で、gate 指摘の2点だけを直す。push・merge・deploy・外部送信はしない。
2. カール大きさの対応付けを、低速・浅傾斜では明確に小さく、高速・急傾斜では明確に大きくなる perceptual dynamic range を持つ形へ変える。形状自体は自然寄りで控えめなままにする。
3. 対応付けは `src/core/curl.js` の純関数に保ち、min/max bounds、単調性、有限窓平滑化を維持する。角速度は速度・傾斜の代わりではなく、動いている/レールが入っているライドを増幅する補助入力にする。
4. 低/中/高の合成入力について、出力 spread が選択した閾値以上であることを assert する。閾値と理由をテストとレポートに書く。
5. `SYNTH01.CSV` の低/中/高入力の少なくとも3時刻で画像を撮り、scale・speed・tilt をラベルした新しいモンタージュを作る。
6. ボード周囲のリング状 ripple / 楕円 halo は残さない。進行方向に沿った rail spray / wake streak に置き換えるか、接地が読めるなら除去する。bottom-turn proxy の画像で ring-shaped ripple が読めないことを確認する。
7. 既存の `npm test`、`npm run verify:fsm`、`npm run build`、`npm run e2e` を壊さない。
8. 変更結果、scale 実測値、証拠画像、残る弱点をこのレポートへ追記し、ローカルコミットだけを作る。

### ブリーフ原文から意味が変わる点

- 大きな変更ではないが、「速度と傾斜に応じて単調」を、速度単独・傾斜単独で最大に近づく additive mapping ではなく、速度×傾斜の coupled mapping として具体化した。各入力を増やした場合の出力は依然として非減少である。
- 角速度は独立した主入力ではなく、速度または傾斜が存在するときだけ効く増幅項に下げた。ワイプアウトの巨大な角速度だけでカールが張り出すことを避けるためである。

## 実装

主な変更ファイル:

- `src/core/curl.js`: カール大きさの純関数、有限窓平滑化、breaking mask、ピール方向の波高スケール。
- `test/curl.test.mjs`: 上下限、単調性、純関数性、有限窓平滑化、低/中/高入力 spread のテスト。
- `src/ui/scene3d.js`: height-field 波面、ボード接地、peel 方向の波高、breaking-mask 付き泡・リップ、進行方向に沿った接地 wake、デバッグ値出力。

### カール大きさの対応付け

`curlScaleFromImu` は次の 3入力だけを使う。

| 入力 | 意味 | なぜ「速さ」「急さ」を表すとみなしたか |
|---|---|---|
| `speed` | 演出モードがライド区間から推定する前進速度 [m/s] | 実測位置は無いが、演出内で波を追い越す速さを決める唯一の前進量。物理速度ではなく創作速度であることを UI に明示している。 |
| `tiltDeg` | `sqrt(pitch^2 + roll^2)` [deg] | ピッチ/ロールは実測姿勢であり、ボードが斜面に対して強く倒れている程度を表す。 |
| `angularRateDegS` | ボード座標系ジャイロ `sqrt(gx^2+gy^2+gz^2)` [deg/s] | ターンや不安定さの強さを表す実測の運動量。ただし今回の修正では独立した主入力ではなく、速度・傾斜があるライドを増幅する補助入力として使う。 |

正規化後は additive ではなく coupled に合成する。

```text
speedN = clamp01((speed - 1.0) / (6.5 - 1.0))
tiltN  = clamp01((tiltDeg - 3.0) / (35.0 - 3.0))
rateN  = clamp01((angularRateDegS - 10.0) / (90.0 - 10.0))
coupled  = sqrt(speedN * tiltN)
maneuver = rateN * (0.55*speedN + 0.45*tiltN)
raw      = clamp01(0.72*coupled + 0.28*maneuver)
intensity = raw^1.3
scale = 0.25 + (1.25 - 0.25) * intensity
```

範囲は `[0.25, 1.25]`。`coupled` と `maneuver` は各正規化入力について非減少なので、どの入力を増やしても scale は減らない。速度だけが高く姿勢が浅い trim は中低域に残り、速度と傾斜がそろう bottom/top turn で大きくなる。角速度だけでは大きくならない。

spread テストは次の合成入力を使う。

| input | speed [m/s] | tilt [deg] | angular rate [deg/s] | scale |
|---|---:|---:|---:|---:|
| low | 2.7 | 5 | 23 | 0.306 |
| mid | 5.7 | 11 | 38 | 0.544 |
| high | 6.1 | 33 | 52 | 1.008 |

`high-low = 0.702` であり、テスト閾値は `0.55` にした。理由は、出力レンジ幅 `1.25-0.25=1.0` の半分を超える変化であり、lip throw が scale に線形なので並置画像で「少し違う」ではなく別サイズとして読める差だからである。mid は low より 0.10 以上、high は mid より 0.25 以上大きいことも assert している。

### 波と接地

- 波面は `waveHeightWorld(x,z,time,frame,wipeout)` に集約した。
- ピークからショルダーへの低下には `peelHeightScale(rel)` を使う。
- 波高には `0.88 + 0.20*curlScale` を掛け、カール大きさと連動させる。
- ボード位置は `waveHeightWorld` の高さに、有限差分で求めた法線方向のクリアランス `0.052` を足す。実測姿勢 quaternion は変えていない。
- 前回のリング状泡と楕円 halo は除去した。接地手がかりは、ボードの進行方向へ yaw を合わせた細長い rail spray / wake streak に置き換えた。中央の円・楕円は使っていない。
- 白波・リップしぶきは `breakingMask(rel)` で減衰し、ショルダー側には出ない。ボード航跡泡は別系統で、ライド後方の白い筋として残る。
- lip throw は scale に比例して前へ張り出す。今回の修正では張り出し係数を `0.66` から `0.82` に上げ、lip spray の高さレンジも `0.34` から `0.42` に広げた。形状は半透明・端減衰・揺らぎ付きの薄いシートのままである。

## 検証結果

| 検証 | 結果 |
|---|---|
| `npm test` | PASS。21/21。カール上下限・単調性・純関数性・有限窓平滑化・低/中/高 spread を含む。 |
| `npm run verify:fsm` | PASS。到達可能状態 455、全入力列 depth 8 で 488280 sequences、random 20000×240。全不変条件成立。8変種すべて検出。 |
| `npm run build` | PASS。`dist/app.js`, `dist/samples.js` を生成。 |
| `npm run e2e` | PASS。`ALL PASS`。創作ラベル文言、右下チップ 133×16/right 10px/bottom 10px、正確モード非表示、390px 横スクロール無し、page error 無しを含む。 |
| fps | SwiftShader 0.7 fps、実 GPU 59.7 fps（Apple M4 / ANGLE Metal）。`docs/show-mode-curl/impl-fps.json`。 |

## カール scale 実測

`window.__curlDebug` を同じ時刻で記録した。完全な値は `docs/show-mode-curl/curl-metrics.json`。

| 時刻 | scale | speed [m/s] | tilt [deg] | angular rate [deg/s] | 解釈 |
|---|---:|---:|---:|---:|---|
| low input 29.7s | 0.354 | 2.89 | 7.80 | 23.71 | 低速・浅傾斜。カールは明確に小さい。 |
| mid input 34.5s | 0.824 | 6.27 | 23.15 | 42.69 | 高速で中程度の傾斜。中サイズ。 |
| high input 34.0s | 1.008 | 6.13 | 32.94 | 51.49 | 高速・急傾斜。明確に大きい。 |
| reference 32.0s | 0.543 | 5.67 | 10.98 | 38.26 | 速度はあるが傾斜が浅く、high より小さい。 |
| bottom-turn proxy 31.0s | 0.906 | 4.83 | 35.10 | 52.03 | 強い傾斜で大きい。 |
| trim 35.0s | 0.519 | 6.31 | 8.88 | 38.27 | 速いが姿勢が浅いため中低域に留まる。 |

新しい低/中/高モンタージュ:

- `docs/show-mode-curl/curl-scale-low-mid-high-montage.png`
- raw 画像: `docs/show-mode-curl/impl-low-29_7.png`, `docs/show-mode-curl/impl-mid-34_5.png`, `docs/show-mode-curl/impl-high-34_0.png`
- bottom-turn proxy の ring 無し確認: `docs/show-mode-curl/impl-bottom-turn-proxy.png`
- 作業用 raw 一式: `/Users/odakatoshikatsu/SurfIMU/curl-captures/round2/`

![curl scale low/mid/high](show-mode-curl/curl-scale-low-mid-high-montage.png)

## 受け入れ条件の目視判定

| 条件 | 判定 | 根拠 |
|---|---|---|
| 1. ボードを波面に置く | PASS | bottom/top-turn proxy ではボードがフェイス上に接して見える。中心高さは波面関数と法線から決まる。接地手がかりはリングではなく進行方向の wake streak になった。 |
| 2. 波高を一様にしない | PASS | after 画像ではピーク付近が高く、ショルダー方向でフェイスが落ちる。 |
| 3. 白波・リップしぶきは崩れ区間だけ | PASS | crest foam と lip spray は `breakingMask` でショルダー側に出ない。画像上もボード後方/崩れ側に泡が集中する。 |
| 4. 自然寄りで弱めのカール | PASS | サイズ差は広げたが、形状は硬い筒ではなく半透明・端減衰・揺らぎ付きの薄いシートのままである。 |
| 5. 速度と傾斜でカール大きさを決める | PASS | low 0.354 / mid 0.824 / high 1.008 が数値と画像で分かれる。合成入力の spread 0.702 > 0.55 をテストで固定した。 |
| 6. 創作ラベルは右下 | PASS | 右下の小さいチップに固定。e2e が寸法と位置、正確モードでの非表示を確認している。 |
| gate 指摘1: curl size差が一見して分かるか | PASS | 低入力ではほぼ巻かず、中入力では中程度、高入力では明確な lip spray と張り出しが出る。 |
| gate 指摘2: bottom-turn の ring-shaped ripple が無いか | PASS | `impl-bottom-turn-proxy.png` に円/楕円リングは見えない。残る泡は進行方向に沿った筋である。 |
| 初見で波の斜面に乗っていると読めるか | PASS（条件付き） | bottom/top-turn proxy では斜面・崩れ後方・進行方向の関係が読める。低速で穏やかな静止画では斜面性は弱めである。 |

## 形式検証の適用判定

**新規の形式検証対象は無し**と判定した。

理由:

- 今回の変更は演出レンダリングと、有限窓入力から値を再計算する表示パラメータ対応付けである。
- detector FSM、`segmentWindows()`、観測アルファベット、P閾値、プロトコル、並行性、外部状態との順序整合性は変更していない。
- `windowedCurlScale` は平滑化を含むが、再帰的な hidden state を持たない。状態遷移系ではなく、同じ配列と index から再計算できる有限窓関数であるため、状態機械検証ではなく単調性・上下限・平滑化・spread の性質テストを適用した。
- 既存 detector FSM には影響しないはずだが、回帰として `npm run verify:fsm` を実行し、全不変条件成立と 8変種検出を確認した。

## 残る弱点

1. 低速で浅い区間では wake streak がかなり薄く、静止画では接触感が弱い。
2. 泡パッチはランダム形状だが、俯角では筋状/点状の周期感が残る。写実流体ではない。
3. ワイプアウトでは実測姿勢が大きく倒れるため、創作位置が連続したままだとボードだけが不自然に立って見える瞬間がある。
4. `speed` は実測速度ではなくライド区間から作った演出速度である。実セッションでの速度感は未較正。
5. 高入力側は実測例で 1.0 前後に集中する。上限 1.25 は theoretical bound であり、通常ライドではあまり使われていない。
6. SwiftShader の fps は CPU ラスタライズのため低い。実 GPU では 59.7 fps だが、低性能実機では別途測定が必要である。

## オーナーに決めてほしい点

1. 低速・浅傾斜時の wake streak を現状の控えめな強さでよいか。強くすると接地は読みやすいが、静かな波でも泡が目立つ。
2. coupled mapping の感覚が実セッションでも自然か。特に「速いが浅い trim を中低域にする」判断は、速度だけでカールを大きくしたい好みと衝突しうる。
3. 高入力側を現状の 1.0 前後に留めるか、上限 1.25 まで使ってさらに劇的にするか。自然寄り・弱めを優先するなら現状寄りである。
4. wipeout 中のカール数値を大きく残すか。現在は乱れの強さとして残し、表示上のリップは抑えている。完全にカールを消す方針にもできる。
