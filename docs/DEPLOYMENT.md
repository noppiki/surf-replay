# Deployment report

## 変換後指示（/reframe → /sharpen の出力）

`~/SurfIMU/viewer` を、実行に必要な静的成果物（`index.html`, `src/ui/styles.css`, `dist/app.js`, `dist/samples.js`）と再現用ソースを含む公開 GitHub リポジトリにする。`node_modules`・一時ファイル・秘密情報は入れない。main ブランチへ push し、GitHub Pages の publishing source を branch `main` / root に設定する。Jekyll 変換を避けるため `.nojekyll` を置く。公開後は HTTP 200 の確認だけで終わらせず、実際の公開 URL を headless Chrome で開き、サンプル読み込み・解析完了・WebGL 描画・コンソールエラー無しを確認してスクリーンショットを残す。リポジトリ URL、公開 URL、デプロイした commit SHA、検証結果、公開されるデータの範囲、ロールバック方法をこのファイルに記録する。

### 判断の根拠（reframe/sharpen の要点）

- これは CI/CD 基盤の構築ではなく、静的サイトの **publication** と **artifact distribution** である。GitHub Pages は branch+folder を publishing source にできると公式ドキュメントで確認した。
- 一流の作業では、デプロイ完了通知ではなく **live smoke test**（公開 URL を実ブラウザで操作）を証拠にする。また公開面（embedded sample data を含む）を明示し、rollback 経路を残す。
- 生の素材はビルド済み `dist` ではなく、`index.html` から辿る実行時依存グラフである。今回は classic script なので branch 配信で十分であり、GitHub Actions による再ビルドは「とりあえず」の範囲では過剰である。
- 実験で決められる選択（branch 配信で足りるか）は、公開 URL のスモークテストで判定する。リポジトリ名・公開 visibility は好みの問題だが、GitHub Free の Pages は public リポジトリが必要と公式ドキュメントに明記されているため、今回は `noppiki/surf-replay` を public と仮定した。

### ブリーフ原文から意味が変わる点

- ユーザー指示は「リポジトリ作ってPushしてデプロイ」だけで visibility とデプロイ先の指定は無い。GitHub Pages 無料枠の制約から public リポジトリ＋GitHub Pages を選んだ。これは公開範囲を広げるため、重要な仮定として記録する。
- `dist/samples.js` には机上テスト実測 `SURF001.CSV` が埋め込まれる。これを消すと「サンプルを開く」機能が変わるため、今回はアプリの既存挙動を優先して公開対象に含める。

## 形式検証の適用判定

**対象外。** 主たる変更はリポジトリ化と静的ホスティング設定であり、`src/core/fsm.js`・観測アルファベット・閾値・通信プロトコル・並行処理には触れない。検証中に再生時計の実装上の問題（低速フレームで実時間から遅れる）を見つけ、`requestAnimationFrame` の timestamp ではなく callback 実行時の `performance.now()` を使う 1 行修正を行ったが、これは分岐を持たない単一の連続時計であり、有限状態機械・プロトコル・並行性の実装ではないため形式検証の対象外と判定した。回帰証拠として既存の `npm run verify:fsm`（全状態探索＋壊れた変種での失敗実証）をデプロイ前に再実行した。

## Deployment record

- Repository: https://github.com/noppiki/surf-replay
- Public URL: https://noppiki.github.io/surf-replay/
- Visibility: public repository / public Pages site. `dist/samples.js` includes the bench-test sample `SURF001.CSV`; that sample is therefore public too.
- Publishing source: branch `main`, path `/`, GitHub Pages legacy branch deployment. `.nojekyll` disables Jekyll processing.
- Application commit deployed and browser-verified: `d0e0b7ad420139f5bbd27c9cadef47dd726a37a5` (`d0e0b7a`). A later docs-only commit may update this report without changing the application.
- Pages build: `built`, duration 18.931 s, no build error.
- Rollback: revert the bad commit on `main` and push; Pages republishes the previous tree automatically. For a private emergency, make the repository private or disable Pages, but the already-public artifact may have been copied.

## Verification evidence

Local pre-deploy gates on 2026-12-04:

- `npm test`: 15/15 pass.
- `npm run verify:fsm`: 455 reachable states, all invariants hold; all 8 mutants caught with shortest counterexample paths.
- `npm run e2e`: all phase1-phase4 checks pass, including playback at measured rate 2.00x, WebGL canvas centre pixel alpha 255, session loading, seek synchronisation, event jumping, invented-path labelling, and 390 px no-horizontal-scroll.

Live post-deploy smoke test on 2026-12-04:

- `GET /`, `/index.html`, `/src/ui/styles.css`, `/dist/app.js`, `/dist/samples.js`: HTTP 200.
- `GET /favicon.svg`: HTTP 200, `image/svg+xml`.
- Headless Chrome opened `https://noppiki.github.io/surf-replay/?sample=SURF001.CSV&t=20`.
- Result: HTTP 200, title `Surf Replay`, session `SURF001.CSV`, 3,837 samples, duration 38.360352 s, clock `20s / 38s`, pitch 0.0067 deg, roll -0.0185 deg, zero detected events as expected for the nearly stationary bench sample, WebGL centre pixel `[219,220,215,255]`, no page errors, no HTTP 4xx/5xx responses.
- Screenshot: `docs/screens/deployed-live.png`.

## Notes and decisions made under missing owner input

- The deploy target was not specified. GitHub Pages was chosen because the app is static, the repository is on GitHub, and no extra service account is needed.
- The repository visibility was not specified. Public was chosen because GitHub Free requires a public repository for Pages, and the user asked for a quick deployment. This makes all committed source, docs, screenshots, synthetic samples, and the embedded bench sample public.
- GitHub Actions deployment was not added. Branch deployment is sufficient because the app is already a static artifact at the repository root; adding a CI build would increase moving parts without changing the served files.
- A favicon was added after the first live smoke test because Chrome otherwise emitted an implicit `/favicon.ico` 404. The second live smoke test had no bad responses.

