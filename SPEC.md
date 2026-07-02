# posfie_reader 仕様書 (v0 draft)

## 1. 目的

X(旧Twitter)の小説まとめサイト **posfie** 上の「ニンジャスレイヤー 本編＋実況まとめ」ページを、
**本文ポスト**と**実況ポスト**に分離し、本文を読みながら該当区間の実況を並べて読めるようにする
Tampermonkey ユーザースクリプト。

近年 X の検索機能が劣化し実況タグポストが検索に出てこなくなったため、
posfie まとめを一次ソースとして本文／実況を再構成することを狙う。
類似機能: Android アプリ「NCRecalls」、および同リポジトリ群の `twilog_reader`（Twilog 版）。

## 2. 対象ページ

- URL パターン: `https://posfie.com/@<curator>/p/<hash>`（および `?page=N`）
- 例: `https://posfie.com/@cipacipaalud/p/JqQfbKk`
- 1まとめ = 複数ページ（例のまとめは全64ページ、25投稿/ページ、約1600投稿）
- サーバーサイドレンダリングのHTMLに投稿が直接含まれる（JS実行不要でパース可能）

## 3. DOM 構造（調査結果）

### 3.1 投稿コンテナ
各投稿は以下の要素:
```html
<div class='list_box type_tweet impl_profile ' data-index='0' data-id='1825730218495193408' data-user='NJSLYR'>
  <span class="name">
    <a class="user_link" href='https://x.com/NJSLYR' target='_blank'>
      <img ... />                             <!-- アイコン(遅延読込) -->
      <strong class="emj">ニンジャスレイヤー / Ninja Slayer</strong>  <!-- 表示名 -->
      <span class="status_name">@NJSLYR</span>                          <!-- @handle -->
    </a>
  </span>
  <p class='tweet emj'>本文テキスト <a href="https://t.co/...">pic.x.com/...</a></p>
  <span class='status'>
    <span></span>
    <a class="link" href="https://x.com/NJSLYR/status/1825730218495193408">2024-08-20 12:02:59</a>
  </span>
  <div class="list_photo_box"> ...figure.list_photo (画像) ... </div>  <!-- 任意 -->
</div>
```

重要属性:
| 属性 | 意味 | 備考 |
|---|---|---|
| `data-index` | 投稿の通し番号 | **全ページ連番**（page1: 0-24, page2: 25-49 …）。**ただし引用RTは `42_0` 等の非整数形式**（後述）。数値ソート禁止、DOM文書順を正とする。 |
| `data-id` | ツイートID | 一意キーとして使用 |
| `data-user` | 投稿者 screen_name | **本文/実況判別に使用** |

### 3.1.1 【重要】引用RT（ネストした投稿）の除外
実況ポストがツイートを引用RTしている場合、投稿カードの内部に**入れ子で**引用元カードが埋め込まれる:
```html
<div class='list_box type_tweet impl_profile ' data-index='42' data-user='2810546832Z'>  <!-- 実況(トップレベル) -->
  ... p.tweet ...
  <div class='list_box type_tweet quoted_tweet_box impl_profile ' data-index='42_0' data-id='...' data-user='NJSLYR'>  <!-- 引用元(入れ子) -->
    ...
  </div>
</div>
```
- 入れ子カードは追加クラス **`quoted_tweet_box`** を持ち、`data-index` が `42_0` のような **非整数** になる（`page2.html:560`）。
- この入れ子は `data-user='NJSLYR'` を持つため、**単純セレクタでは本文として誤検出される（致命的）**。
- **対策（必須）**: トップレベル投稿のみを対象とする。以下のいずれか（両方推奨）:
  1. `.quoted_tweet_box` を除外（`div.list_box.type_tweet:not(.quoted_tweet_box)`）。
  2. さらに堅牢化として「祖先に別の `.list_box` を持たない要素のみ」を採用
     （`el.parentElement.closest('.list_box') == null`）。
- **本文/実況の判別・区間割当は、この除外後のトップレベル投稿シーケンスに対してのみ行う。**

### 3.2 テキスト・時刻・リンク
- 本文テキスト: `p.tweet` の textContent（末尾の `pic.x.com/...` 短縮リンクは `a` 要素）
- 時刻: `span.status a.link` の textContent（`YYYY-MM-DD HH:MM:SS`、JST表記）
- 元ツイートURL: `span.status a.link` の href（`https://x.com/<user>/status/<id>`）
- 表示名: `span.name strong`、ハンドル: `span.name .status_name`

### 3.3 画像
- `div.list_photo_box figure.list_photo` 内、`img.lzpk` は遅延読込プレースホルダ（`p.gif`）。
  実画像URLは `figure > a[href]`（`https://x.com/<user>/status/<id>/photo/N`）から辿れる。
  **v0では画像は「元ツイートを開くリンク」として扱い、インライン表示は必須としない**（後述 8.将来拡張）。

### 3.4 ページネーション
```html
<div class="pagenation">
  <a class='current' href='/@cipacipaalud/p/JqQfbKk'>1</a>
  <a rel='next' href='/@cipacipaalud/p/JqQfbKk?page=2'>2</a> ・・
  <a href='/@cipacipaalud/p/JqQfbKk?page=64'>64</a>   <!-- 最終ページ番号 -->
  <a href='/@cipacipaalud/p/JqQfbKk?page=2'>次へ</a>
</div>
```
- 総ページ数 = `div.pagenation` 内の数値リンク href の `page=` 最大値（「次へ」直前の最大番号リンク）。
- `<head>` の `link[rel=next]` でも次ページを辿れる。

### 3.5 まとめタイトル
`<title>【実況】トレイス・オブ・ダークニンジャ ＃２ - posfie</title>` の ` - posfie` を除いた部分。

## 4. 本文／実況の判別ロジック

- 判別は **3.1.1 で除外した後のトップレベル投稿のみ**を対象とする（引用RTの入れ子は対象外）。
- **本文ポスト = `data-user` が本文アカウント（既定 `NJSLYR`）と一致するトップレベル投稿**
- **実況ポスト = それ以外の全トップレベル投稿**（まとめ主 `cipacipaalud` 含む）
- 本文アカウントは設定辞書で切替可能にする（`twilog_reader` の `TAGS` に相当）。
  既定はニンジャスレイヤー本文アカウント `NJSLYR`。
- 連続する本文ポスト（実況が間に無い）も許容する。各本文ポストは独立して扱う。
- **既知の限界（v0許容）**: `NJSLYR` のトップレベル投稿の中には小説本文でない案内投稿
  （フォロー促進・エントリーポイント案内など。例 `page1.html:284`, `page1.html:795-799`）も含まれ、
  これらも「本文」として左ペインに並ぶ。v0では `NJSLYR` の全トップレベル投稿を本文とみなす簡易方針を採用。
  将来、本文テキストのパターンや除外リストで小説本文のみに絞る拡張余地を残す（8.将来拡張）。

### 4.1 実況の区間割当
**全ページを結合した後の 1 本のトップレベル投稿シーケンス（DOM文書順 = ページ順→各ページ内出現順）** をまとめて処理する。
`data-index` は非整数（`42_0`）が混じるため数値ソートには使わず、**取得順・出現順を正**とする。
**区間割当は必ず全ページ結合後に行う**（ページ単位で区間を閉じると、ページ末尾の本文の実況が次ページ先頭に跨る場合に区間が壊れる。
例: `page1.html:787` の本文 `data-index=24` の実況は `page2.html` の `data-index=25..` を含む）。

シーケンスに対し: 
- ある本文ポスト B_i の実況 = 「B_i の直後から、次の本文ポスト B_(i+1) の直前まで」に出現する実況ポスト群。
- 最後の本文ポスト B_last の実況 = 「B_last の直後からまとめ末尾まで」の実況ポスト群。
- まとめ先頭に本文より前の実況がある場合の扱い: **先頭の本文ポストより前の実況は「導入(pre)」として保持**し、
  UI上は先頭本文の前に折りたたみ表示（もしくは破棄しない旨を明示）。v0では最小限、破棄せず先頭本文に前置しない別枠として保持。

## 5. データ取得

- スクリプトは posfie のまとめページ（`?page=` 有無問わず）で発火するが、**ページ読込時点では通信しない**。
  まとめページ右下に浮動の**起動ボタン「📖 整形して読む」**を設置し、**ユーザーが押下したときに初めて**取得を開始する
  （カジュアル閲覧時に posfie へ負荷をかけないため。決定事項）。
- 起動後、現在ページを起点に、**全ページを `fetch` で取得**して結合する。
- ビューアを閉じると `AbortController` で取得中の通信を中断し、起動ボタンを再度有効化する。
  - 同一オリジンのため `@grant none` + `fetch(url, {credentials:'same-origin'})` で可。
  - 各ページHTMLを `DOMParser` でパースし、**トップレベル投稿のみ**を抽出（3.1.1の除外を適用）。
  - 全ページ分を**取得順に結合してから**分類・区間割当を行う（4.1、ページ単位で閉じない）。
  - **礼儀的スロットリング**: 逐次取得、各リクエスト間に小待機（例 150–300ms）。同時多発リクエストは避ける。
  - 取得進捗をUIに表示（「3 / 64 ページ取得中…」）。
  - 失敗ページはリトライ1回、なお失敗ならスキップして警告表示（取得済み分で続行）。
- page1 は既にDOMにあるものを再利用してもよい（追加fetch削減）。

## 6. UI 要件（PC）

- 発火後、ページ全体を覆う独自ビューア（オーバーレイ or ページ置換）を表示。元のposfie DOMは残してよいが視覚的に前面化。
- **2ペインレイアウト**:
  - **左ペイン: 本文リスト** — 本文ポストを上から順に一覧。各本文に:
    - 表示名/時刻/本文テキスト（+画像はリンク）
    - **「実況を表示」ボタン**（区間の実況件数バッジ付きが望ましい）
  - **右ペイン: 実況ビュー** — 「実況を表示」押下で、その本文区間の実況ポスト群を時系列表示。
    - どの本文に対する実況かをヘッダに表示。
- 本文ポスト選択状態をハイライト。
- 元ツイートへのリンク（本文・実況とも）を各ポストに付与。
- 取得中はローディング表示。
- 詳細な視覚設計は `docs/UI.md`（Claude作成）に従う。

### 6.1 スコープ
- **PC を主対象**（要件通り）。モバイル幅では1カラムにフォールバック（実況はモーダル/展開）できると望ましいが v0 必須ではない。

## 7. 非機能・制約

- Tampermonkey ユーザースクリプト（`@grant none`, `@run-at document-end`）。
- 依存: 素の DOM API 優先（`twilog_reader` の方針を踏襲）。ビルドは esbuild で IIFE 化。
- posfie の DOM/クラス名変更に備え、セレクタは1箇所（設定/定数）に集約。
- 個人利用・可読性向上目的。posfie サーバに過度な負荷をかけない（スロットリング必須）。

## 8. 将来拡張（v0 スコープ外）

- 画像のインライン表示（`figure` から実URL復元、または元ツイート埋込）。
- 本文の精緻化: `NJSLYR` 案内投稿（フォロー促進等）を除外し小説本文のみに絞る（除外リスト/本文パターン）。
- 実況の追加フィルタ（特定ハッシュタグ/ユーザ絞り込み）。
- 複数まとめ（前後の話）の連結読み。
- ブックマークレット版の提供。
- モバイル最適化レイアウト。

## 9. 成果物 / リポジトリ構成（`twilog_reader` 踏襲）

```
src/
  core.js         パース・分類・区間割当・取得・UI構築のロジック
  userscript.js   Tampermonkey エントリポイント
dist/
  posfie_reader.user.js   ビルド成果物（Tampermonkey）
scripts/
  build.js        esbuild ビルド
  verify_sample.js  sample_data のHTMLでパース/分類を検証
sample_data/
  page1.html, page2.html  実ページのスナップショット（検証用）
SPEC.md           本仕様
docs/UI.md        UI設計（Claude）
```

## 10. 受け入れ基準（v0）

1. 対象まとめページで発火し、全ページ取得後に2ペインビューアが表示される。
2. 左ペインに本文（NJSLYR）ポストのみが投稿順で並ぶ。
3. 各本文の「実況を表示」で、その本文〜次の本文直前の実況ポストが右ペインに時系列表示される。
4. 本文・実況とも元ツイートリンクが機能する。
5. `sample_data`（page1/page2 結合）で以下の検証が `npm test` で通る:
   - トップレベル投稿数が page1=25 / page2=25 で、`quoted_tweet_box`（例 `data-index=42_0`）が**本文にも実況にも含まれない**。
   - page1 末尾の本文（`data-index=24`）の実況区間が page2 先頭の実況を含む（**ページ跨ぎ区間**が正しい）。
   - 本文は全て `data-user=NJSLYR` のトップレベル投稿のみ。
6. posfie への取得はスロットリングされ、進捗が表示される。
