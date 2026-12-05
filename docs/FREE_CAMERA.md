# Surf Replay 自由視点の実装記録

## 変換後指示

SurfIMU/viewer の main `a0f852d` から `feat/free-camera` を切り、Surf Replay にモード横断の camera rig として自由視点を実装せよ。本スレッドで直接実装・検証し、poteto のサブエージェント委任、agent-browser、外部送信、push・PR・merge・deploy は使わない。撮影は Chrome headless（`--headless=new --screenshot`）または puppeteer-core による一回限りの経路に限定する。

専門語で言い直すと、作るものは「既定カメラ所有者（演出 / 正確）・OrbitControls 所有者・復帰トランジション所有者を排他的に切り替える small finite state machine」である。自由視点は board-following target tracking、angle/distance preservation、distance/polar constraints、inertial damping、pointer capture と `touch-action` による scoped gesture input、mode/session context reset、URL-serializable camera state を持つ。実装前に提案書の行番号ではなく、現行の `scene3d` render loop、store の mode/session/time 更新、既存 e2e/FSM 検証という raw material を読むこと。実装上の選択肢のうち実験で決められるもの（注視点追従を target copy にするか board delta translation にするか、復帰補間を fixed destination にするか moving destination にするか、入力開始で即 FREE に入るか移動量 threshold を置くかなど）は最小 prototype/instrumentation で観察し、採用理由を記録せよ。製品判断済みの事項（両モードに入れる、注視点はボード追従、プリセット無し、既定は現行カメラ）は実験で覆さない。

受け入れ条件は次の通り。

1. 既定は今のカメラ（演出モードは演出カメラ、正確モードは固定カメラ）。読み込み直後とモード切替直後は必ず既定に戻る。ただし `cam=free` URL パラメータを明示した再現撮影時だけ自由視点で開始してよい。
2. 3D ペイン上の操作で自由視点に入る。PC は左ドラッグ回転、ホイールズーム、右ドラッグまたは Shift+ドラッグでパン。タッチは 1 本指回転、ピンチ、2 本指パン。
3. 3D ペイン見出しに「視点: 演出 / 自由」（正確モードでは「視点: 既定 / 自由」など分かる文言）と「視点を戻す」ボタンを出す。R キーでも戻る。戻りは約 0.4 秒の滑らかなトランジションにする。
4. 自由視点の注視点はボードに追従する。利用者が決めた角度と距離は再生・シーク中も保つ。パンで作った注視点オフセットもボード移動に対して保つ。
5. カメラは水面の下に入らない。距離は 0.8〜12 m に制限し、慣性付きで滑らかに動く。
6. 既定カメラの計算と OrbitControls が同じフレームで両方カメラを書き換えない。カメラ writer は状態ごとに排他で、自由視点中は既定カメラの更新を止める。
7. タッチ操作は 3D ペインの中だけで受け取り、ページスクロールと競合しない。390 px 幅でページに横スクロールが出ない。
8. 姿勢カードと右下の創作ラベルの位置は視点に関係なく変わらない。
9. 再現可能な撮影のため、URL パラメータ `?cam=free&az=…&el=…&dist=…` で自由視点の方位・仰角・距離を指定できる。
10. 既存のテスト、イベント FSM 検証、e2e、正確モードの表示を壊さない。

完了条件は次の通り。

- `npm test`、`npm run verify:fsm`、`npm run build`、`npm run e2e` をすべて通す。
- e2e に、既定が既定カメラであること、ドラッグで自由視点に切り替わり表示が変わること、「視点を戻す」と R キーで既定に戻ること、モード切替で既定に戻ること、再生中も注視点がボードに追従すること、390 px で横スクロールが無いことを追加する。
- 形式検証の適用判定を実装前に行う。今回は「既定 ↔ 自由 ↔ 戻り中」の状態遷移、入力順序、カメラ writer の排他性を扱うため適用必須と判定する。状態表を作り、全状態 × 全イベントを網羅するテストにする。壊れた変種（モード切替で既定に戻らない、自由視点中も既定カメラ writer が有効、戻り中の操作を無視する等）で検証が実際に失敗することを示す。
- 両モードで既定カメラと 2 つ以上の自由視点角度のスクリーンショットを撮り、画像を自分で見て受け入れ条件を 1 つずつ判定する。
- 実 GPU と SwiftShader の fps を変更前後で実測する。
- `docs/FREE_CAMERA.md` に、この変換後指示、設計、受け入れ条件ごとの判定と画像パス、状態表と遷移テスト、fps、残る弱点を残す。
- ブランチ `feat/free-camera` にローカルコミットだけを作る。push・PR・merge・deploy・外部送信はしない。

## Step0 メモと意味差

reframe で使った語は、camera rig、camera owner/writer、orbit controls、target tracking、state machine、context reset、scoped gesture input、URL-serializable camera state、mutation testing である。sharpen で追加したのは製品 scope ではなく、writer の排他性・遷移の総当たり・実測 evidence を正本にする作り方である。

ブリーフ原文との意味差は 2 点だけで、どちらも矛盾解消のための明確化である。

1. 「読み込み直後は既定」と「`cam=free` で自由視点を指定できる」が衝突するため、明示的に `cam=free` を付けた再現撮影だけ自由視点開始を優先した。通常ロードは既定のまま。
2. 「注視点はボードに追従」と「パンできる」を両立させるため、パンは注視点をボードから切り離すのではなく、ボードに対する注視点オフセットとして保持する解釈にした。

## 形式検証の適用判定

**適用必須と判定した。** 対象はカメラ状態 `default / free / returning`、入力イベント、モード・セッション切替、戻り途中操作、カメラ writer の排他性であり、状態遷移と順序性に関わる。TLA+ は使わず、3 状態 × 5 イベントと小さく有限なため、実行対象と同じ遷移表に対する全件検査・到達性検査・writer 不変条件・変種テストを形式検証として使った。イベント検出器 FSM 用の既存 `verify:fsm` にカメラ FSM 検証を連結した。

## 設計

### writer を排他にする

カメラを書き込む主体は状態ごとに 1 つだけである。

| 状態 | writer | 意味 |
|---|---|---|
| `default` | `default-camera` | 演出モードでは従来の追従カメラ、正確モードでは従来の固定カメラを毎フレーム書く |
| `free` | `orbit-controls` | OrbitControls だけがカメラを書く。既定カメラ計算は値だけ更新し、カメラへは書かない |
| `returning` | `return-tween` | 0.4 秒の smoothstep 補間だけがカメラを書く |

`src/ui/camera.js` が遷移表と writer 対応を持ち、`src/ui/scene3d.js` はその state にしたがって描画する。`window.__surfCamera.snapshot()` は検証用に state、writer、camera position、target、board、距離、水面高さを返す。

### 注視点追従

自由視点では OrbitControls の target を毎フレームボード位置へコピーし直さない。前フレームのボード位置からの差分 `delta` を target と camera position の両方に加える。これにより、ボードが動いても camera-target の相対ベクトル（角度・距離）と、パンで作った target-board オフセットが保たれる。target copy 方式ではボード移動時にカメラが置き去りになり角度が変わるため採用しなかった。

### 入力と制限

- OrbitControls の標準マッピングを使う。左ドラッグ=回転、ホイール=ズーム、右ドラッグ / Shift+ドラッグ=パン、1 本指=回転、2 本指移動=パン、ピンチ=ズーム。
- canvas だけにイベントを付け、OrbitControls が canvas に `touch-action: none` を付ける。ページの他領域では従来通りスクロールできる。
- 距離は 0.8〜12 m。`maxPolarAngle` は水平わずかに上までに制限する。
- パンは `screenSpacePanning=false` で水平面内にする。縦パンで target を水面下へ引っ張れないようにするためである。
- さらに自由視点と復帰中は、カメラ位置の真下の水面高さ（演出モードでは実際の波面、正確モードでは静水面）を毎フレーム調べ、水面 + 0.035 m を下回らないよう clamp する。target 相対の polar 制限だけでは、ボードより高い波の斜面へカメラが入る可能性があったため追加した。
- 復帰は moving destination への 0.4 秒 smoothstep 補間にした。再生中に fixed destination へ補間すると、到着直前にボードへ追いつかないためである。
- 入力開始イベントで即 `free` に入る。移動量 threshold を置く案は最初の数ピクセルを既定カメラが保持し、入力に対して反応が遅れるため採用しなかった。クリック / タップだけでも自由視点に入るのはこの選択の副作用である。

### URL パラメータ

`?cam=free&az=120&el=25&dist=5` で自由視点を再現できる。方位 `az` は +X 基準の度数、仰角 `el` は 2〜80°に clamp、距離 `dist` は 0.8〜12 m に clamp する。欠損・非数値は `az=35, el=18, dist=4.4` に落ちる。

## 状態表

`DONE` は復帰補間の完了通知である。`default` / `free` では遅延通知として無視する。`CONTEXT` はモード切替またはセッション切替である。

| 現在 \ イベント | ORBIT | RESET | CONTEXT | DONE | LOAD_FREE |
|---|---|---|---|---|---|
| `default` | `free` | `default` | `default` | `default` | `free` |
| `free` | `free` | `returning` | `default` | `free` | `free` |
| `returning` | `free` | `returning` | `default` | `default` | `free` |

検証は `test/camera.test.mjs` と `scripts/verify-camera-fsm.mjs` で行う。後者は 15 組の全状態 × 全イベント、writer の一意性、全状態到達性、default への復帰可能性、context reset、return 中断を検査する。

壊れた変種は `scripts/camera-fsm-mutants.mjs` で実際に失敗することを確認した。

| 変種 | 検出された違反 |
|---|---|
| モード / セッション切替でも free のまま | `ContextResets` |
| free の writer を default camera にする | `FreeWriterOrbit` |
| 戻り中の入力を無視する | `OrbitCancelsReturn` |
| 戻りが完了しない | `ReturnCompletes` |
| 遅い DONE が free を奪う | `LateDoneIgnored` |

## レビュー修正: writer 実行と入力所有権

pre-merge review で指摘された 2 件だけを `883d0f7` の上に修正した。レビュー修正の変換後指示は次の通り。

`feat/free-camera` の `883d0f7` の上に、push・PR・merge をせず 1 件のローカルコミットだけを作る。対象は review で確認された 2 件に限定する。第一に、camera writer ownership を遷移表の注釈ではなく render loop の実行 invariant にせよ。`updateCameraRig()` は `cameraState` へ直接分岐せず、毎フレーム `cameraWriter(cameraState)` を単一の dispatch key として camera transform を書く writer を選べ。これにより `cameraWriter()` の mutant は表の単体テストだけでなく runtime/e2e の観測可能な camera behavior を変え、検出されなければならない。第二に、RESET/CONTEXT を入力所有権遷移として扱え。進行中の pointer gesture を終了し、pointer capture・document-level input listener・active pointer state を破棄し、OrbitControls の damping / pan / zoom accumulator をクリアし、writer が `orbit-controls` に戻るまで入力を無効化せよ。default / returning からの新規ドラッグでは入力開始を OrbitControls 本体より先に検出して free へ遷移させ、「returning 中のドラッグは復帰を中断する」既存仕様を壊すな。証拠として、`883d0f7` で失敗する回帰テストを先に記録せよ: (a) ドラッグ保持中に RESET しても input writer が復帰 tween と競合しないこと、(b) inertia flick → RESET → default → 新規ドラッグで残余速度による跳ねがないこと、(c) camera-writer mutant が runtime/e2e で検出されること。最後に `npm test`、`npm run verify:fsm`、`npm run build`、`npm run e2e` を再実行し、レポートを更新せよ。

### render loop を writer 駆動にする

旧実装では `cameraWriter(cameraState)` は debug snapshot 用で、render loop は `cameraState` に直接分岐していた。そのため `free` の writer を変える mutant は単体表では検出できても、実際の描画分岐を変えなかった。修正後は `updateCameraRig()` が毎フレーム `cameraWriter(cameraState)` を計算し、その writer だけを `default-camera / orbit-controls / return-tween` の 1 switch で実行する。未知 writer は例外にする。`window.__surfCamera.snapshot().writer` も静的な表の再評価ではなく、そのフレームに実行された writer (`frameWriter`) を返す。

`npm run verify:camera-runtime` は `free` の writer を `default-camera` に変える一時 mutant を `src/ui/camera.js` に適用し、build 後に `freecamera` e2e を実行する。実験結果は `CAUGHT  free-writer mutant changes real camera behavior` で、期待通り `drag enters the free orbit state (free/default-camera)` と `drag changes the camera transform (moved 0.000 m)` が失敗した。mutant 適用後の source と build は restore される。

### RESET / CONTEXT で OrbitControls の入力と慣性を切る

旧実装では `controls.enabled` が常に true だった。これには 2 つの問題があった。

1. ドラッグを保持したまま R やモード切替が起きると、document に残った pointermove listener が復帰 tween / default camera と同じ時間帯に camera を書き続ける。
2. damping の残余速度は OrbitControls 内部の additive accumulator (`_sphericalDelta`, `_panOffset`, `_scale`) に残り、次に free へ入ったときの最初の移動で跳ねる。

修正後は次の通り。

- `controls.enabled` は初期状態から false で、`cameraWriter(cameraState) === "orbit-controls"` のときだけ true にする。
- canvas capture 段の `pointerdown` / `wheel` gate が、default / returning からの新規入力を OrbitControls 本体より先に `ORBIT` イベントへ変換する。これにより「returning 中の新しいドラッグは復帰を中断して free に戻る」仕様は維持する。
- `RESET` / `CONTEXT` では、保持中 pointer の capture を release し、OrbitControls を `disconnect()` → `connect(canvas)` して document-level listener と active pointer state を破棄する。
- 同じタイミングで `_sphericalDelta.theta/phi`、`_panOffset`、`_scale` をクリアする。OrbitControls の public `reset()` はカメラ位置まで保存状態へ戻すため使えない。この狭い操作だけを `clearOrbitControlMotion()` に閉じ込めた。
- snapshot は検証用に `controls.enabled`、OrbitControls の内部 state、残余 motion 量を返す。

### 旧実装で失敗する回帰証拠

`883d0f7` の実装に新しい e2e だけを当てたときの失敗は次の通りだった。

| 回帰シナリオ | 旧実装の結果 |
|---|---|
| ドラッグ保持中に R を押し、そのまま動かす | 最終版 e2e を `883d0f7` に当てると `held touch input after reset cannot write the camera during return` が FAIL。pointermove 1 event 当たり最大 `0.824568 m` の camera write が残った |
| inertia を残して R → default 到達 → 新規ドラッグ | 最終版 e2e を `883d0f7` に当てると `a one-pixel first move after reset has no inherited-inertia jump` が FAIL。1 px 初回 move event で `0.0969 m` 動いた（bound `0.06 m`） |
| writer mutant | `883d0f7` に今回の runtime mutant harness を当てると `MISSED`。snapshot 表は `free/default-camera` に変わったが、実カメラは `drag changes the camera transform (moved 4.417 m)` と通り、runtime behavior は変わらなかった |

bound `0.06 m` は、修正後の 1 px 初回移動が最終 SwiftShader e2e で `0.0038 m`、実 GPU 再実行で `0.0222 m`、旧実装の inherited-inertia jump が同じ event-write 計測で `0.0969 m` だったことから置いた。通常の 1 px 入力と負荷・GPU 経路による揺らぎは通し、残余速度による跳ねだけを検出する大きさである。

修正後の対応する結果は次の通り。

- 保持ドラッグ中の pointermove write: `0.000000 m`
- 復帰中の state/writer: `returning/return-tween`
- 復帰中の `controls.enabled`: `false`
- RESET 後の残余 motion: `0`
- 1 px 初回移動: `0.0038 m`（bound `0.06 m`。実 GPU 再実行では `0.0222 m`）
- 新規ドラッグ後の `controls.enabled`: `true`

## 検証結果

| 検証 | 結果 |
|---|---|
| `npm test` | PASS。29/29。カメラ状態表、writer 排他、慣性クリア、URL clamp、既存 AHRS / events / frames を含む |
| `npm run verify:fsm` | PASS。イベント FSM: 455 到達状態、depth 8 で 488280 sequences、random 20000×240、8 変種すべて検出。カメラ FSM: 3×5=15 pairs、5 変種すべて検出 |
| `npm run build` | PASS。`dist/app.js`, `dist/samples.js` 生成 |
| `npm run e2e` | PASS。`ALL PASS`。既存シナリオと `freecamera` シナリオを含む。最終実行は通常の SwiftShader headless 経路。`HEADFUL=1` / 実 GPU 経路でも `ALL PASS` |
| `npm run verify:camera-runtime` | PASS。free-writer mutant が runtime e2e で検出され、source / build restore 後に wrapper exit 0 |

追加した e2e では、PC 操作（左ドラッグ、ホイール、右ドラッグ）、ボタン、R キー、モード切替、再生中 target follow、390 px 横スクロール無し、URL 再現、タッチ 1 本指、2 本指パン、ピンチに加えて、ドラッグ保持中 RESET、復帰中の新規ドラッグ、慣性残存の有無、writer mutant の runtime 検出を確認した。タッチは実機ではなく Chromium の touch emulation である。

## fps 実測

計測は `scripts/measure-fps.mjs`、SYNTH01・演出モード・t=35・再生中、canvas 872×336。変更前はカメラ実装着手前の `feat/free-camera` 起点で計測した。

| kind | 変更前 | 変更後（5 秒） | 変更後 repeat |
|---|---:|---:|---:|
| SwiftShader | 2.4 fps / 13 frames | 1.8 fps / 9 frames | 2.0 fps / 10 frames（ enforcement 前） |
| 実 GPU（Apple M4 / ANGLE Metal） | 59.2 fps / 297 frames | 59.3 fps / 297 frames | 59.7 fps / 299 frames（ enforcement 前） |

生データ: `docs/free-camera/fps-before.json`、`docs/free-camera/fps-after.json`、`docs/free-camera/fps-after-repeat.json`、`docs/free-camera/fps-after-long.json`。

最終実装の 12 秒計測は SwiftShader 1.5 fps / 18 frames、実 GPU 58.9 fps / 707 frames だった。SwiftShader は 5〜12 秒でも 9〜18 frames しか取れず、OS/ブラウザの負荷で数 frame 動くだけで見かけの fps が大きく変わる。実 GPU は変更前 59.2、最終 58.9〜59.3 fps でほぼ同じであり、本変更による実 GPU の顕著な低下は見られない。

## スクリーンショットと目視判定

撮影は実 GPU の headless Chrome。URL パラメータで再現できる。

| mode / view | path | 目視メモ |
|---|---|---|
| 正確・既定 | `docs/free-camera/exact-default.png` | 従来の固定カメラ。姿勢カードは左下、グリッドとボードが従来通り中央に見える |
| 正確・自由 1 | `docs/free-camera/exact-free-side.png` | 真横に近い角度。ロールの読み取りに使える。ボードが水面より上に見える |
| 正確・自由 2 | `docs/free-camera/exact-free-high-back.png` | 高め後方。姿勢カード位置は変わらない |
| 演出・既定 | `docs/free-camera/show-default.png` | 従来の追従演出カメラ。右下の創作ラベルは小型チップのまま |
| 演出・自由 1 | `docs/free-camera/show-free-quarter.png` | 斜め上から波・ボード・泡の関係が見える。ボード中心の注視になっている |
| 演出・自由 2 | `docs/free-camera/show-free-low-opposite.png` | 低め逆側。波面を突き抜けた表示には見えない。創作ラベルと姿勢カードは固定 |

e2e 追加画像: `docs/screens/free-camera-show-drag.png`、`docs/screens/free-camera-exact-default.png`、`docs/screens/free-camera-url-az120.png`。

## 受け入れ条件ごとの判定

| # | 判定 | evidence |
|---|---|---|
| 1 | PASS | 通常ロードは `default/default-camera`、演出は cinematic、正確は fixed。e2e「show mode starts on the default camera」「mode switch resets…」。`cam=free` だけ例外として free 開始 |
| 2 | PASS | e2e で左ドラッグ回転、ホイール、右ドラッグ、1 本指、2 本指パン、ピンチを確認。Shift+ドラッグは OrbitControls の同一 pan マッピングを使う |
| 3 | PASS | 見出しに「視点: 演出 / 既定 / 自由 / 戻り中」と「視点を戻す」ボタン。e2e でボタンと R キーの復帰を確認。復帰は 0.4 秒 smoothstep |
| 4 | PASS | board delta translation。e2e で再生前後の target-board offset 差 0.0000 m、distance 4.079→4.079 を確認 |
| 5 | PASS | 距離 0.8〜12 m、polar clamp、damping。加えて local water surface +0.035 m で clamp。e2e clearance PASS、撮影時 clearance 0.61〜2.67 m |
| 6 | PASS | render loop が `cameraWriter()` の単一 switch で書く。形式検証に加え、runtime mutant とドラッグ保持 RESET / 慣性クリア e2e で排他性を確認 |
| 7 | PASS | canvas `touch-action: none`、e2e 390 px overflow 0 px。ページ外スクロールを奪わない |
| 8 | PASS | 画像確認。姿勢カードは左下、創作ラベルは右下で全視点共通。e2e の chip geometry も従来値を PASS |
| 9 | PASS | `cam=free&az=120&el=25&dist=5` で state free、dist 5.000、el 25.0 を e2e 確認。`docs/screens/free-camera-url-az120.png` |
| 10 | PASS | `npm test`、`npm run verify:fsm`、`npm run build`、`npm run e2e` がすべて PASS。正確モードの固定表示と WebGL centre pixel の既存 e2e も PASS |

## 残る弱点

1. タッチ確認は Chromium emulation であり、実機 Safari / Android Chrome の物理タッチでは未確認である。
2. 入力開始（pointerdown / touch start）だけで自由視点に入る。ドラッグしなくても状態表示が自由に変わるのは、即応性を優先した副作用である。
3. 水面 clamp はカメラを垂直方向へ持ち上げるため、大きな波の斜面へ強く降りたときだけ、利用者が指定した距離・仰角からわずかに離れる。水面を優先する意図的な制約である。
4. SwiftShader の fps はフレーム数が少なく分散が大きい。実 GPU では変化なしだが、低性能実機では別途実測が必要である。
5. URL パラメータは初期状態だけで、操作中の現在値を継続的にはシリアライズしない。再現撮影用という範囲に留めた。
6. 慣性クリアは three 0.187.0 の OrbitControls が持つ `_sphericalDelta` / `_panOffset` / `_scale` に依存する。public API に「位置を変えずに慣性だけ消す」操作がないための狭い依存であり、e2e と単体テストで検出できるが、three 更新時には再確認が必要である。
