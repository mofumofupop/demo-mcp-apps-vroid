# MCP Apps × VRoid PoC ガイド

Cloudflare Workers 上の MCP サーバーから Three.js で描いた VRM アバターを配信し、ChatGPT と Claude の MCP Apps のビューで表示できるかを確かめる。

デプロイ先は `https://mcp-apps-vroid-demo.mofumofupop.workers.dev/mcp` (Cloudflare アカウント mofumofupop)。

## 範囲

- ツールは `show_avatar` の 1 つだけ。ビューを開き、地面の `(x, z)` にアバターを立たせる。初期位置は `(0, 0)`
- 移動前の位置 `from_x`/`from_z` を渡すと、ビューはそこから `(x, z)` まで歩かせる。歩行モーションは VRM のボーンをコードで回して作っていて、モーションファイルは使わない
- 複数ユーザーと AI との会話は扱わない
- モデルは VRM コンソーシアムの仕様のリポジトリ (vrm-c/vrm-specification) にあるサンプル `VRM1_Constraint_Twist_Sample.vrm` (VRM 1.0、約 10.8 MB) を `public/avatar.vrm` として置いている。作者は pixiv Inc.、ライセンスは VRM Public License 1.0 (https://vrm.dev/licenses/1.0/) で、ファイルのメタデータでは再配布、改変しての再配布、法人の商用利用を許可し、クレジットの表記は不要としている

Claude では `show_avatar` を呼ぶたびに新しいビューが表示される。新しいビューは前のビューの状態を受け継がないので、移動前の位置はツールの引数で受け取る。

## 確認すること

| # | 確認項目 | Claude (Web/デスクトップ) | ChatGPT (Web) |
|---|---|---|---|
| 1 | コネクタを追加でき、`show_avatar` が呼ばれる | | |
| 2 | ビューが表示される (iframe が出る) | | |
| 3 | WebGL が動き、Worker から VRM を読み込める | | |
| 4 | 別の `x`/`z` で呼び直すとアバターが移動前の位置から歩く | | |
| 5 | 表示モードの切り替え (インライン/全画面) | | |
| 6 | モバイルアプリでもビューが表示される | | |

## 構成

```
Claude / ChatGPT ──MCP (Streamable HTTP)──▶ Worker /mcp
        │                                     ├─ ツール: show_avatar
        │                                     └─ リソース: ui://vroid-demo/view-v2 (単一 HTML)
        └─ サンドボックスの iframe (ビュー) ──fetch──▶ Worker の静的アセット /avatar.vrm
```

- Three.js と `@pixiv/three-vrm` はビューの HTML にバンドルする。CDN を使わないので、CSP で許可するのは Worker のオリジンだけで済む
- VRM は大きすぎて HTML に埋め込めないので、ビューが Workers の静的アセットから取得する。静的アセットは 1 ファイル 25 MiB まで
- VRM の URL は、Worker がリクエストのオリジンから組み立てて `show_avatar` の `structuredContent.avatarUrl` で渡す。CSP の `connectDomains` も同じオリジンにする。そのため本番と `wrangler dev` で設定を書き換える必要はない
- Worker のルーティングは Hono で書いている。`/mcp` は agents の `createMcpHandler` に渡し、CORS と Host/Origin の検証はそちらに任せる

## ファイル

```
mcp-apps-vroid-demo/
├─ public/              # Workers の静的アセット
│  ├─ avatar.vrm
│  └─ _headers          # サンドボックスの iframe から読めるよう CORS を付ける
├─ shared/placement.ts  # show_avatar の structuredContent の型 (Worker とビューで共有)
├─ view/                # ビュー (Vite で単一 HTML にする)
│  ├─ index.html
│  ├─ main.ts
│  └─ walk.ts          # 歩行モーション
├─ src/index.ts         # Worker + MCP サーバー
├─ scripts/smoke.mjs    # MCP の応答と VRM の配信を確かめるスクリプト
├─ vite.config.ts
└─ wrangler.jsonc
```

## バージョンの組み合わせ

`agents` は `@modelcontextprotocol/server` (SDK v2) の特定のバージョンを peerDependencies で指定しているので、`package.json` では両方を完全一致で固定している。今の組み合わせは `agents@0.35.0` と `@modelcontextprotocol/server@2.4.0`、`@modelcontextprotocol/ext-apps@2.0.4`。`agents` を上げるときは `npm view agents peerDependencies` で対応する server のバージョンを確認してから一緒に上げる。

## 使い方

```sh
npm install
npm run dev        # ビューをビルドして wrangler dev を起動 (http://127.0.0.1:8787)
npm run typecheck  # wrangler types で型を生成してから Worker とビューを型チェック
npm run deploy     # ビューをビルドしてデプロイ
```

`npm install` のあと、esbuild と workerd の install script が `allowScripts` で許可されていないと vite と wrangler が動かない。警告が出たら `npm install-scripts approve esbuild workerd` を実行する。

動作確認は `scripts/smoke.mjs` で行う。引数を省略すると `wrangler dev` に、URL を渡すとその Worker に問い合わせる。

```sh
node scripts/smoke.mjs
node scripts/smoke.mjs https://mcp-apps-vroid-demo.mofumofupop.workers.dev
```

確かめているのは次の項目。

- `tools/list` に `show_avatar` があり、`_meta.ui.resourceUri` が付いている
- `resources/read` のビューの mimeType が `text/html;profile=mcp-app` で、CSP の `connectDomains` が入っている
- `tools/call` の `structuredContent` に座標と `avatarUrl` が入っている
- `avatar.vrm` が 200 を返し、`Access-Control-Allow-Origin: *` が付いている

ビューの見た目だけを確かめたいときは、`npm run dev` とは別に `npx vite` を起動し、ブラウザで次の URL を直接開く。ホストの iframe の外で開いたビューは、ツールの結果の代わりに URL パラメーターから座標を読む。

```
http://localhost:5173/?avatarUrl=http://127.0.0.1:8787/avatar.vrm&from_x=-4&from_z=0&x=4&z=0
```

ホストとのやりとりまで確かめたいときは、MCPJam か ext-apps の `basic-host` サンプルを `npm run dev` の Worker につなぐ。

## Claude で試す

1. 設定 → コネクタ → カスタムコネクタを追加 → `https://mcp-apps-vroid-demo.mofumofupop.workers.dev/mcp` を入力する。Free プランではカスタムコネクタを 1 つしか追加できない
2. 新しいチャットでコネクタを有効にし、「アバターを表示して」と頼む。アプリの許可を求められたら許可する
3. 「アバターを x=2, z=-1 に移動して」と頼む
4. ビューが真っ白なら、開発者ツールで CSP 違反か VRM の取得エラーが出ていないかを見る

## ChatGPT で試す

1. 設定 → アプリ → 詳細設定 → 開発者モードを有効にする
2. アプリを作成し、MCP サーバーの URL に `https://mcp-apps-vroid-demo.mofumofupop.workers.dev/mcp` を入れる。認証はなし
3. 新しいチャットでアプリを選び、Claude と同じ頼み方で試す
4. 開発者モードを使えるプランは OpenAI のドキュメントによって Plus/Pro と書かれていたり Business/Enterprise/Edu と書かれていたりする。試したプランを確認項目の表に書いておく

## うまくいかないとき

| 症状 | 考えられる原因 |
|---|---|
| ツールは動くがビューが出ない | `_meta.ui.resourceUri` がない、MIME タイプが違う、ホストが MCP Apps に対応していない |
| ビューが真っ白で CSP エラーが出る | `connectDomains` に Worker のオリジンが入っていない |
| VRM の取得が CORS で止まる | `_headers` がデプロイされていないか、パスが違う |
| 再デプロイしても古いビューが出る | ホストがリソースをキャッシュしている。`src/index.ts` の `VIEW_URI` の末尾 (`view-v2`) を上げる |
| Claude が `ui.domain` を拒否する | `ui.domain` は必要なときだけ設定する。Claude ではハッシュを含む `*.claudemcpcontent.com` の形式でなければならない |
| VRM 0.x のモデルが後ろを向いている | VRM 0.x は -Z を向いている。`VRMUtils.rotateVRM0` で回している。今のモデルは VRM 1.0 なので何もしない |
| `vite build` が `@tailwindcss/postcss` が見つからないと言って失敗する | 親ディレクトリの `postcss.config.mjs` を読んでいる。`vite.config.ts` で空の PostCSS 設定を指定して避けている |

## メモ

- エンドポイントに認証はない。URL を広めず、検証が終わったら Worker を削除する
- VRM を含むものを公開する前に、モデルのライセンスを確認する
- 参考: MCP Apps のドキュメント (apps.extensions.modelcontextprotocol.io)、Claude の MCP Apps のドキュメント (claude.com/docs/connectors/building/mcp-apps)、Cloudflare Agents の Handler API、`@pixiv/three-vrm`
