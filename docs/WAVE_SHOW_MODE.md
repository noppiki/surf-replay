# Wave-riding show mode report

## 変換後指示（/reframe → /sharpen の出力）

演出モードを、平らな海面の上で板が揺れているだけの表示から、ライド区間では波の斜面に乗っているように見える表示へ変える。ボードの実測姿勢は残し、波・カメラ・水しぶき・航跡は実測ではない演出であると画面上で区別する。ライド中は波のフェイスとリップ、ホワイトウォーター、ボードの後ろの泡跡を表示し、テイクオフでは波へ入る感じ、ワイプアウトでは泡に巻かれる感じが分かるようにする。パドル中や静止中は主張しすぎない。合成ダミーデータのライド中・パドル中・ワイプアウト中を file:// の実ページで操作し、デスクトップとモバイルのスクリーンショットを目視してから公開 URL でも同じ操作を確認する。

### 判断の根拠（reframe/sharpen の要点）

- これは物理シミュレーションではなく、**visual storytelling** と **provenance-preserving exaggeration** である。位置が創作である既存の前提を壊さず、見た目の説得力だけを上げる。
- 現在の問題は波の高さや泡より先に、画面内に「波の斜面」「進行方向」「板が抜いてきた水」という手がかりが無いことである。板の揺れだけではライドの因果が読めない。
- 一流の実装はまず視覚の役割を分ける。波のフェイスは板を支える大形状、リップと泡は速度感、航跡は通過履歴、カメラは臨場感を担う。全部を同じ強さで出さない。
- 実験で決める点は、波の大きさ・カメラ距離・泡の量である。スクリーンショットを見て調整する。色味や演出の好みはオーナー判断なので、既存の色票を使う範囲で決める。

### 原文から意味が変わる点

- 「波に乗ってる演出」を物理的な波高モデルではなく、映像として波に乗っていると分かる procedural mesh と泡の演出として実装する。
- 実測姿勢そのものは変えない。変えるのは show mode の海面、カメラ、泡、板の高さと演出用の補助線だけである。

## 形式検証の適用判定

**対象外。** この変更は show mode の描画、海面 mesh、カメラ、泡の可視化を扱う。イベント検出 FSM、観測アルファベット、閾値、通信プロトコル、並行処理には触れない。描画は現在時刻と既存の検出結果から計算する純粋な表示関数であり、新しい状態遷移機械や順序プロトコルは追加しない。数値 path の連続性と有限性は単体テストまたは e2e で確認し、FSM の既存検証は回帰として実行する。

## Verification record

### Local artifact

- `npm run build` passed and regenerated `dist/app.js` / `dist/samples.js`.
- `npm test` passed: 15/15.
- `npm run verify:fsm` passed as regression: 455 reachable states, all invariants hold, all 8 mutants were caught with counterexamples.
- `npm run e2e` passed: all scenarios, including the updated show-mode provenance assertions and the 390 px no-horizontal-overflow check.
- Manual browser verification used `file://` with `SYNTH01.CSV` in show mode. The checked times were paddle 20 s, takeoff 29 s, ride 35 s, and wipeout 73 s. Desktop screenshots are in `docs/screens/wave-show-{paddle,takeoff,ride,wipeout}.png`; the mobile screenshot is `docs/screens/wave-show-mobile.png`.
- Visual review notes: paddle stays calm; takeoff shows reduced whitewater; ride shows a raised wave shoulder, breaking crest foam, wake, and spray; wipeout shows broader whitewater and airborne spray. The board attitude still comes from the IMU estimate. The wave, foam, path, and speed remain explicitly labelled as invented.

### Deployed artifact

- Pull request: https://github.com/noppiki/surf-replay/pull/1
- Merged commit: `48afe170e6e107d1d696d189977cb96c4bba352b`
- GitHub Pages build for that commit: `built` at 2026-12-04T08:56:08Z.
- Live verification opened https://noppiki.github.io/surf-replay/ in headless Chrome, clicked **ダミーデータで動作確認**, switched to **演出モード**, and clicked the first detected ride event.
- Result: HTTP 200; `SYNTH01.CSV` selected; dummy-data badge shown; 2 rides, 6 turns, 2 takeoffs, 1 wipeout, and 7 event rows shown; ride event seeked to 30 s; one WebGL canvas rendered; console errors 0; HTTP 4xx/5xx responses 0; horizontal overflow 0 px at 1440 px viewport width.
- Live screenshot: `docs/screens/deployed-wave-show.png`. It shows the raised wave shoulder, whitewater behind the board, wake marks, spray, the invented-path stamp, and the explicit note that wave/foam/path are creative visualisation rather than measurements.
