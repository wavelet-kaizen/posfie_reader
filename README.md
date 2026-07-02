# posfie_reader

`posfie_reader` は、[posfie](https://posfie.com/) 上の「ニンジャスレイヤー 本編＋実況まとめ」ページを、
**本文ポスト**と**実況ポスト**に分離して読みやすくする Tampermonkey ユーザースクリプトです。

X(旧Twitter)の検索機能の劣化により実況タグポストが検索に出てこなくなったため、
posfie まとめを一次ソースとして本文／実況を再構成することを狙います。
類似ツール: Android アプリ「NCRecalls」、および同リポジトリ群の `twilog_reader`（Twilog 版）。

## 何をするツールか

対象まとめページで起動すると、まとめの**全ページを取得**し、独自の 2 ペインビューアを表示します。

- **左ペイン**: 本文ポスト（既定では `@NJSLYR` の投稿）のみを投稿順に一覧。各本文に「実況を表示」ボタン（区間の実況件数バッジ付き）。
- **右ペイン**: 「実況を表示」を押すと、**その本文から次の本文の直前まで**の実況ポスト（＝それ以外のヘッズの投稿）を時系列で表示。

本文・実況とも元ツイートへのリンクを備えます。まとめ内で引用RTされたツイート（入れ子カード）は本文・実況どちらにも混入しません。

## 対象ページ

- URL パターン: `https://posfie.com/@<curator>/p/<hash>`（`?page=N` 含む）
- 例: `https://posfie.com/@cipacipaalud/p/JqQfbKk`

## 使い方（Tampermonkey）

1. Tampermonkey をインストールしたブラウザで `dist/posfie_reader.user.js` をインストールします。
2. 対象の posfie まとめページを開きます。
3. ビューアが起動し、全ページ取得後に本文／実況が表示されます。

posfie サーバへの配慮として、ページ取得は逐次・スロットリング（150–300ms間隔）で行い、失敗ページは 1 回リトライ後スキップします。
ビューアを閉じると取得中の通信は中断されます。

## 本文アカウントのカスタマイズ

本文とみなすアカウントは `src/core.js` 先頭の `BODY_USERS` で管理します。`twilog_reader` の `TAGS` と対応し、
既定で以下の本文アカウントを検出します（**1つのまとめに複数アカウントの本文が混在していても、いずれも本文として扱います**）:

`NJSLYR` / `dhtls` / `bot_FFS` / `bot2_FFS` / `ex_FFS` / `tsbsrion`

判定は大文字小文字を区別しません。別作品・別アカウントを追加する場合は `BODY_USERS` に screen_name を足して `npm run build` を実行してください。

## ファイル構成

```
src/
  core.js               パース・分類・区間割当・全ページ取得・UI構築のロジック（ES Modules）
  userscript.js         Tampermonkey 用エントリポイント
dist/
  posfie_reader.user.js ビルド成果物（Tampermonkey スクリプト）
scripts/
  build.js              esbuild ビルド
  verify_sample.js      sample_data のHTMLでパース/分類/区間/取得を検証
sample_data/
  page1.html, page2.html 実ページのスナップショット（検証用・gitignore）
SPEC.md                 仕様
docs/UI.md              UI設計
```

## 開発と確認

```bash
npm install            # 依存パッケージのインストール
npm run build          # dist/posfie_reader.user.js を生成
npm test               # ビルド + 検証テスト（引用RT除外・ページ跨ぎ区間・fetch・安全リンク）
```

## 設計上のポイント

- **本文/実況の判別**: トップレベル投稿の `data-user` が本文アカウント群（`BODY_USERS`、複数混在可）のいずれかと一致すれば本文、それ以外は実況。
- **引用RT除外**: `.quoted_tweet_box` および祖先に別の `.list_box` を持つ入れ子投稿を除外（`data-index` が `42_0` 等の非整数になるため数値ソートも不使用）。
- **ページ跨ぎ区間**: 全ページを結合した 1 本の投稿列に対して区間割当するため、ページ末尾の本文の実況が次ページ先頭に跨っても正しく紐づく。
- **書式の反映**: posfie がまとめ側で付与する色・太字・文字サイズ（`c01`〜`c20` / `f13`〜`f20` クラス）を反映する。生の class/style を注入せず、既知クラスのみを既知の安全な CSS 値へマッピングして適用する。
- **セキュリティ**: 投稿テキスト・URL は DOM API（`textContent` / `createTextNode`）で挿入し `innerHTML` を使わない。投稿由来リンクは `http`/`https` のみ許可（`javascript:` 等を排除）。
