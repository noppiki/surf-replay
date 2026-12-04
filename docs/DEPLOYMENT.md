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

**対象外。** 今回の変更はリポジトリ化と静的ホスティング設定であり、`src/core/fsm.js`・観測アルファベット・閾値・通信プロトコル・並行処理には触れない。独自の状態遷移実装も追加しない。ただし回帰証拠として既存の `npm run verify:fsm`（全状態探索＋壊れた変種での失敗実証）をデプロイ前に再実行する。

## Deployment record

（この節はデプロイ後に記入）
