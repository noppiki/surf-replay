# Sample mode report

## 変換後指示（/reframe → /sharpen の出力）

Surf Replay に、実測 CSV がなくても主要な動作を一目で確認できるサンプルモードを作る。初期画面とヘッダーから同じ入口へ入れるようにし、開いた直後にダミーの合成セッションが選ばれるようにする。そのセッションはパドル、2 回のライド、6 回のターン、ワイプアウトを含み、イベント一覧、統計、タイムライン、3D 再生、演出モードの確認に使える。表示中のデータが実測かダミーかを画面内で常に区別する。サンプルボタンを再度押しても同じセッションを重複して追加しない。ブラウザの実ページでボタン操作、表示ラベル、統計、WebGL 描画を確認し、スクリーンショットを残す。

### 判断の根拠（reframe/sharpen の要点）

- これは新しいデータ生成機能ではなく、**demo mode** と **provenance labeling** の UX である。合成データ生成器、正解ラベル、検出器は既に存在する。
- 現在の「サンプルを開く」は机上テスト `SURF001.CSV` を最初に開く。SURF001 はほぼ静止なので、操作確認したい人にはイベントのない画面が最初に見える。これが要求の核心と判断した。
- 一流の実装はダミーデータを読み込むだけでなく、初回起動の空状態からの導線、表示中データの出自、再クリック時の重複防止まで揃える。
- 実験で決められる点は、最初に合成データを開けばイベント確認ができるかどうかである。これは実ブラウザで確かめる。ボタンの日本語表記や badge の文案は製品上の好みなので、最小の文言に決めてレポートに残す。

### 原文から意味が変わる点

- 「サンプルモードみたいなもの」を、独立した再生モードではなく、ダミーsessionを開く入口と provenance 表示の組み合わせとして実装する。既存の正確モード/演出モードとは別の軸である。
- 既存の合成データ `SYNTH01.CSV` を再利用し、新しい乱数データ生成器は追加しない。

## 形式検証の適用判定

**対象外。** この変更はサンプル session の選択順、UI の入口、表示ラベル、重複追加防止を扱う。イベント検出 FSM、観測アルファベット、閾値、通信プロトコル、並行処理には触れない。サンプル開放の重複防止は同じ session 名と種別を持つ既存 session を再利用する単純な冪等操作であり、有限状態機械や順序プロトコルではない。回帰として `npm run verify:fsm` を実行し、既存の全状態検査と壊れた変種の検出が変わっていないことを確認する。

## Verification record

Local verification on 2026-12-04:

- `npm test`: 15/15 pass.
- `npm run verify:fsm`: 455 reachable states, all invariants hold, all 8 mutants caught.
- `npm run e2e`: all scenarios pass. The new `samplemode` scenario proves that the empty-state button opens `SYNTH01.CSV` first, the badge says `ダミーデータで確認中`, the stats show 2 rides and 6 turns, all 7 labelled intervals appear, a second click does not duplicate sample sessions, and the bench sample keeps the distinct `机上テスト（実測）` badge.
- Mobile probe at 390 px: horizontal overflow 0 px, badge visible at x 35 y 216.
- Screenshots: `docs/screens/sample-mode.png`, `docs/screens/sample-mode-mobile.png`, and the refreshed `docs/screens/p1-empty.png`.

Live verification on 2026-12-04 after pushing application commit `f40a8af8783497628cda608c92f7a95db88867a5`:

- GitHub Pages build status `built`.
- Headless Chrome opened `https://noppiki.github.io/surf-replay/`, clicked `ダミーデータで動作確認`, and observed HTTP 200, `SYNTH01.CSV` first, the `ダミーデータで確認中` badge, 2 rides, 6 turns, 7 event rows, WebGL canvas present, no page errors, and no HTTP 4xx/5xx responses.
- Live screenshot: `docs/screens/deployed-sample-mode.png`.

