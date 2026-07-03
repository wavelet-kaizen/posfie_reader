import fs from "fs";
import path from "path";
import { JSDOM } from "jsdom";
import { fileURLToPath } from "url";
import {
  BODY_USERS,
  buildReaderOverlay,
  classifyAndAssign,
  fetchAllPages,
  parsePagePosts,
  safeHref,
} from "../src/core.js";

var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var rootDir = path.resolve(__dirname, "..");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readSample(name, url) {
  var html = fs.readFileSync(path.join(rootDir, "sample_data", name), "utf8");
  return new JSDOM(html, { url }).window.document;
}

var page1Doc = readSample(
  "page1.html",
  "https://posfie.com/@cipacipaalud/p/JqQfbKk"
);
var page2Doc = readSample(
  "page2.html",
  "https://posfie.com/@cipacipaalud/p/JqQfbKk?page=2"
);

var page1Posts = parsePagePosts(page1Doc);
var page2Posts = parsePagePosts(page2Doc);
var allPosts = [...page1Posts, ...page2Posts];
var assigned = classifyAndAssign(allPosts);

assert(page1Posts.length === 25, "page1 のトップレベル投稿数が25件ではありません。");
assert(page2Posts.length === 25, "page2 のトップレベル投稿数が25件ではありません。");

// 取得(未加工)HTML からは全投稿の日付(a.link テキスト)が取得できること。
var missingTimestamp = allPosts.filter(function (post) {
  return !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(post.timestamp || "");
});
assert(
  missingTimestamp.length === 0,
  "日付を取得できない投稿があります: index=" +
    missingTimestamp.map(function (p) { return p.index; }).join(",")
);

assert(
  page2Doc.querySelector("[data-index='42_0']"),
  "検証前提の quoted_tweet_box(data-index=42_0) が見つかりません。"
);
assert(
  !allPosts.some(function (post) {
    return post.index === "42_0";
  }),
  "quoted_tweet_box(data-index=42_0) がトップレベル投稿に含まれています。"
);
assert(
  !assigned.posts.some(function (post) {
    return post.index === "42_0";
  }),
  "quoted_tweet_box(data-index=42_0) が分類結果に含まれています。"
);

var body24Section = assigned.sections.find(function (section) {
  return section.body.index === "24";
});
assert(body24Section, "page1 末尾の本文(data-index=24)が見つかりません。");
assert(
  body24Section.jikkyou.some(function (post) {
    return post.index === "25";
  }),
  "本文(data-index=24)の実況区間に page2 先頭の実況(data-index=25)が含まれていません。"
);
assert(
  body24Section.jikkyou[0]?.index === "25",
  "本文(data-index=24)の実況区間の先頭が data-index=25 ではありません。"
);
assert(
  body24Section.jikkyou[body24Section.jikkyou.length - 1]?.index === "33",
  "本文(data-index=24)の実況区間が次の本文(data-index=34)直前で閉じていません。"
);
assert(
  !body24Section.jikkyou.some(function (post) {
    return post.index === "34";
  }),
  "本文(data-index=24)の実況区間に次の本文(data-index=34)が混入しています。"
);

assert(
  assigned.bodyPosts.length > 0,
  "本文ポストが1件も分類されていません。"
);
var bodyUserSet = new Set(BODY_USERS.map(function (u) { return u.toLowerCase(); }));
assert(
  assigned.bodyPosts.every(function (post) {
    return bodyUserSet.has((post.user || "").toLowerCase()) && !post.index.includes("_");
  }),
  "本文に 本文アカウント以外、または非トップレベル投稿が含まれています。"
);

// --- 複数の本文アカウントが混在するまとめでも全て本文として検出される ---
var mixedPosts = [
  { id: "m1", user: "NJSLYR", index: "0", text: "njslyr本文" },
  { id: "m2", user: "heddoA", index: "1", text: "実況A" },
  { id: "m3", user: "dhtls", index: "2", text: "dhtls本文" },
  { id: "m4", user: "heddoB", index: "3", text: "実況B" },
  { id: "m5", user: "TSBSRION", index: "4", text: "徳パンク本文(大文字)" },
  { id: "m6", user: "bot_FFS", index: "5", text: "FFS本文" },
  { id: "m7", user: "heddoC", index: "6", text: "実況C" },
];
var mixedAssigned = classifyAndAssign(mixedPosts);
assert(
  mixedAssigned.bodyPosts.length === 4,
  "混在まとめで本文が4件(NJSLYR/dhtls/TSBSRION/bot_FFS)検出されていません: " +
    mixedAssigned.bodyPosts.length
);
assert(
  mixedAssigned.bodyPosts.map(function (p) { return p.user; }).join(",") ===
    "NJSLYR,dhtls,TSBSRION,bot_FFS",
  "混在本文の検出順/対象が想定と異なります。"
);
assert(
  mixedAssigned.sections.find(function (s) { return s.body.user === "dhtls"; })
    .jikkyou[0].id === "m4",
  "dhtls 本文の実況区間に直後の実況(m4)が割り当たっていません。"
);
assert(
  mixedAssigned.jikkyouPosts.length === 3,
  "混在まとめで実況が3件になっていません。"
);

// --- posfie の書式(色・太字・サイズ)を反映し、生 class は漏らさない ---
var styleDoc = new JSDOM(
  "<body><section class='entry_main'>" +
    "<div class='list_box type_tweet' data-index='0' data-id='s1' data-user='NJSLYR'>" +
    "<span class='name'><strong>N</strong><span class='status_name'>@NJSLYR</span></span>" +
    "<p class='tweet emj'><span class=\"f17 c01\">赤い太字<a href=\"https://x.com/a/status/1\">タグ</a></span>通常テキスト</p>" +
    "<span class='status'><a class='link' href='https://x.com/NJSLYR/status/1'>2024-01-01 00:00:00</a></span>" +
    "</div></section></body>"
).window.document;
var stylePosts = parsePagePosts(styleDoc);
var styledFrag = stylePosts[0].textFragments.find(function (f) {
  return f.type === "text" && f.text === "赤い太字";
});
assert(
  styledFrag && styledFrag.style.color === "#e22" && styledFrag.style.fontWeight === "700",
  "c01/f17 の書式(色・太字)がフラグメントに反映されていません。"
);
assert(
  stylePosts[0].textFragments.some(function (f) {
    return f.type === "link" && f.style && f.style.color === "#e22";
  }),
  "書式が子リンクに継承されていません。"
);
var plainFrag = stylePosts[0].textFragments.find(function (f) {
  return f.type === "text" && f.text === "通常テキスト";
});
assert(
  plainFrag && !plainFrag.style.color && !plainFrag.style.fontWeight,
  "書式スパン外のテキストにまで書式が漏れています。"
);
var styleViewer = buildReaderOverlay(
  {
    bodyUser: "NJSLYR",
    bodyUsers: ["NJSLYR"],
    posts: [],
    bodyPosts: [],
    jikkyouPosts: [],
    sections: [{ id: "body-1", number: 1, body: stylePosts[0], jikkyou: [] }],
    entries: [],
    preJikkyou: [],
    preComments: [],
  },
  { document: styleDoc, title: "style" }
);
var styledSpan = Array.from(styleViewer.overlay.querySelectorAll(".pfr-text span")).find(
  function (span) { return span.textContent === "赤い太字"; }
);
assert(styledSpan, "書式付きテキストが span として描画されていません。");
assert(
  styledSpan.style.fontWeight === "700" && styledSpan.style.color,
  "描画された span にインライン書式(色・太字)が適用されていません。"
);
Array.from(styleViewer.overlay.querySelectorAll(".pfr-text *")).forEach(function (el) {
  var cls = el.getAttribute("class") || "";
  assert(
    !/\b[cf]\d{2}\b/.test(cls),
    "posfie の生書式クラスが UI に漏えいしています: " + cls
  );
});

var viewer = buildReaderOverlay(assigned, {
  document: page1Doc,
  title: "verify",
});
assert(
  viewer.overlay.classList.contains("pfr-overlay"),
  "UIルートに pfr-overlay クラスがありません。"
);
assert(
  viewer.overlay.querySelectorAll(".pfr-body-card").length === assigned.sections.length,
  "本文カード数が分類済み本文数と一致しません。"
);
assert(
  viewer.overlay.querySelector(".pfr-right"),
  "実況ビュー領域(.pfr-right)が生成されていません。"
);

// 右ペインの本文は省略せず全文を表示する。
var longSection = assigned.sections
  .slice()
  .sort(function (a, b) { return (b.body.text || "").length - (a.body.text || "").length; })[0];
viewer.selectSection(longSection, null);
var rightBody = viewer.overlay.querySelector(".pfr-jikkyou-body .pfr-text");
assert(rightBody, "右ペインに本文ブロック(.pfr-jikkyou-body)が表示されていません。");
var collapse = function (s) { return (s || "").replace(/\s+/g, " ").trim(); };
assert(
  collapse(rightBody.textContent) === collapse(longSection.body.text),
  "右ペインの本文が全文ではありません（省略されています）。"
);
assert(
  collapse(longSection.body.text).length > 90 && !rightBody.textContent.endsWith("…"),
  "右ペインの本文が90字省略のままです。"
);

// --- safeHref: 危険 scheme を排除し http/https のみ許可する ---
assert(
  safeHref("https://x.com/NJSLYR/status/1").startsWith("https://"),
  "safeHref が https URL を許可していません。"
);
assert(safeHref("javascript:alert(1)") === "", "safeHref が javascript: を拒否していません。");
assert(safeHref("data:text/html,x") === "", "safeHref が data: を拒否していません。");
assert(safeHref("") === "", "safeHref が空文字を空で返していません。");

// --- 危険リンクは UI 上でリンク化されない ---
var maliciousAssigned = {
  bodyUser: "NJSLYR",
  bodyUsers: ["NJSLYR"],
  posts: [],
  bodyPosts: [],
  jikkyouPosts: [],
  sections: [
    {
      id: "body-1",
      number: 1,
      body: {
        id: "b1",
        user: "NJSLYR",
        index: "0",
        name: "本文",
        handle: "@NJSLYR",
        text: "本文テキスト",
        textFragments: [{ type: "text", text: "本文テキスト" }],
        links: [],
        url: "javascript:alert(1)",
        timestamp: "2024-08-20 12:00:00",
        images: [{ url: "javascript:alert(2)", label: "画像1" }],
        type: "body",
      },
      jikkyou: [
        {
          id: "j1",
          user: "heddo",
          index: "1",
          name: "実況",
          handle: "@heddo",
          text: "危険リンク",
          textFragments: [
            { type: "link", text: "クリック", url: "javascript:alert(3)" },
          ],
          links: [],
          url: "https://x.com/heddo/status/1",
          timestamp: "2024-08-20 12:00:10",
          images: [],
          type: "jikkyou",
        },
      ],
    },
  ],
  entries: [],
  preJikkyou: [],
  preComments: [],
};
maliciousAssigned.entries = maliciousAssigned.sections;
var malViewer = buildReaderOverlay(maliciousAssigned, {
  document: page1Doc,
  title: "mal",
});
malViewer.selectSection(maliciousAssigned.sections[0], null);
Array.from(malViewer.overlay.querySelectorAll("a")).forEach(function (anchor) {
  var href = anchor.getAttribute("href") || "";
  assert(
    !href.toLowerCase().startsWith("javascript:") && !href.toLowerCase().startsWith("data:"),
    "危険 scheme のリンクが UI に出力されています: " + href
  );
});

// --- 実況一覧モード: トグル・行描画・pre実況・空表示 ---
function compactExpectedText(post) {
  return (post.text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, " ");
}

function assertCompactRowText(row, post, label) {
  assert(row.textContent.indexOf("\n") === -1, label + " に改行が残っています。");
  assert(
    row.textContent === compactExpectedText(post),
    label + " のテキストが post.text の改行半角スペース化と一致しません。"
  );
}

function assertCompactRowHasNoMetaOrDecoration(row, label) {
  [".pfr-name", ".pfr-handle", ".pfr-time", ".pfr-index", ".pfr-img-badge"].forEach(
    function (selector) {
      assert(!row.querySelector(selector), label + " に " + selector + " が含まれています。");
    }
  );
  var descendants = Array.from(row.querySelectorAll("*"));
  descendants.forEach(function (el) {
    var cls = el.getAttribute("class") || "";
    assert(
      !/\b(?:c\d{2}|f\d{2})\b/.test(cls),
      label + " に posfie 生装飾クラスが含まれています: " + cls
    );
    assert(
      !el.style.color && !el.style.fontSize,
      label + " の子孫に色/サイズ inline style が含まれています。"
    );
    // 一覧行で許容される子孫要素は span.pfr-hashtag のみ（ハッシュタグ淡色化）。
    assert(
      el.tagName === "SPAN" && el.getAttribute("class") === "pfr-hashtag",
      label + " に span.pfr-hashtag 以外の子孫要素が含まれています: " + el.tagName + "." + cls
    );
  });
  Array.from(row.childNodes).forEach(function (node) {
    var isText = node.nodeType === 3;
    var isHashtag =
      node.nodeType === 1 &&
      node.tagName === "SPAN" &&
      node.getAttribute("class") === "pfr-hashtag";
    assert(
      isText || isHashtag,
      label + " の子ノードにテキストノード/span.pfr-hashtag 以外が含まれています。"
    );
  });
}

function assertSafeCompactRow(row, post, label) {
  assert(row.tagName === "A", label + " が <a> ではありません。");
  assert(
    row.getAttribute("href") === safeHref(post.url),
    label + " の href が safeHref(post.url) と一致しません。"
  );
  assert(row.getAttribute("target") === "_blank", label + " の target が _blank ではありません。");
  assert(
    row.getAttribute("rel") === "noopener noreferrer",
    label + " の rel が noopener noreferrer ではありません。"
  );
  assert(!row.hasAttribute("role"), label + " に role が付いています。");
  assert(!row.hasAttribute("tabindex"), label + " に tabIndex が付いています。");
  assert(!row.querySelector("a"), label + " の内側に入れ子の <a> があります。");
}

function assertUnsafeCompactRow(row, label) {
  assert(row.tagName === "DIV", label + " が <div> ではありません。");
  assert(!row.hasAttribute("href"), label + " に href が付いています。");
  assert(!row.hasAttribute("role"), label + " に role が付いています。");
  assert(!row.hasAttribute("tabindex"), label + " に tabIndex が付いています。");
  assert(!row.querySelector("a"), label + " の内側に <a> が含まれています。");
}

function compactPost(overrides) {
  return Object.assign(
    {
      id: "post",
      user: "heddo",
      index: "1",
      name: "実況名",
      handle: "@heddo",
      text: "実況",
      textFragments: [{ type: "text", text: "実況" }],
      links: [],
      url: "https://x.com/heddo/status/1",
      timestamp: "2024-08-20 12:00:00",
      images: [],
      type: "jikkyou",
    },
    overrides
  );
}

var compactBody1 = compactPost({
  id: "compact-body-1",
  user: "NJSLYR",
  index: "100",
  name: "本文",
  handle: "@NJSLYR",
  text: "本文1",
  textFragments: [{ type: "text", text: "本文1" }],
  url: "https://x.com/NJSLYR/status/100",
  type: "body",
});
var compactBody2 = compactPost({
  id: "compact-body-2",
  user: "NJSLYR",
  index: "200",
  name: "本文",
  handle: "@NJSLYR",
  text: "本文2",
  textFragments: [{ type: "text", text: "本文2" }],
  url: "https://x.com/NJSLYR/status/200",
  type: "body",
});
var compactBodyEmpty = compactPost({
  id: "compact-body-empty",
  user: "NJSLYR",
  index: "300",
  name: "本文",
  handle: "@NJSLYR",
  text: "本文3",
  textFragments: [{ type: "text", text: "本文3" }],
  url: "https://x.com/NJSLYR/status/300",
  type: "body",
});
var compactSafePost = compactPost({
  id: "compact-safe",
  index: "101",
  text: "一行目\r\n二行目\n三行目\r四行目 https://example.com/in-text",
  textFragments: [
    { type: "text", text: "一行目\n", style: { color: "#e22", fontSize: "119%" }, className: "c01 f17" },
    { type: "link", text: "本文中URL", url: "https://example.com/in-text" },
  ],
  url: "https://x.com/heddo/status/101",
  images: [{ url: "https://example.com/image.jpg", label: "画像1" }],
});
var compactUnsafePost = compactPost({
  id: "compact-unsafe",
  index: "102",
  text: "危険URL\n行",
  textFragments: [{ type: "text", text: "危険URL\n行" }],
  url: "javascript:alert(1)",
});
var compactNoUrlPost = compactPost({
  id: "compact-no-url",
  index: "103",
  text: "URLなし\n表示テキスト",
  textFragments: [
    { type: "text", text: "fragment A\n", style: { color: "#e22", fontSize: "119%" }, className: "c01 f17" },
    { type: "link", text: "fragment B", url: "https://example.com/inside" },
  ],
  url: "",
});
var compactEmptyTextPost = compactPost({
  id: "compact-empty-text",
  index: "104",
  text: "",
  textFragments: [
    { type: "text", text: "fallback fragment\n", style: { color: "#e22", fontSize: "119%" }, className: "c01 f17" },
    { type: "link", text: "fallback link", url: "https://example.com/fallback" },
  ],
  url: "https://x.com/heddo/status/104",
});
var compactSwitchPost = compactPost({
  id: "compact-switch",
  index: "201",
  text: "別区間\n実況",
  textFragments: [{ type: "text", text: "別区間\n実況" }],
  url: "https://x.com/heddo/status/201",
});
var compactPreSafePost = compactPost({
  id: "compact-pre-safe",
  index: "pre1",
  text: "導入\r\n実況",
  textFragments: [{ type: "text", text: "導入\r\n実況", style: { color: "#e22" } }],
  url: "https://x.com/heddo/status/pre1",
  images: [{ url: "https://example.com/pre.jpg", label: "画像1" }],
});
var compactPreUnsafePost = compactPost({
  id: "compact-pre-unsafe",
  index: "pre2",
  text: "導入危険\n実況",
  textFragments: [{ type: "text", text: "導入危険\n実況" }],
  url: "javascript:alert(2)",
});
var compactHashtagBody = compactPost({
  id: "compact-hashtag-body",
  user: "NJSLYR",
  index: "400",
  name: "本文",
  handle: "@NJSLYR",
  text: "本文4",
  textFragments: [{ type: "text", text: "本文4" }],
  url: "https://x.com/NJSLYR/status/400",
  type: "body",
});
// ハッシュタグ淡色化: 本文中の #ニンジャスレイヤー のみ span.pfr-hashtag、他はテキストノード。
var compactHashtagPost = compactPost({
  id: "compact-hashtag",
  index: "401",
  text: "ドーモ、実況実況\n#ニンジャスレイヤー 続き",
  textFragments: [{ type: "text", text: "ドーモ、実況実況\n#ニンジャスレイヤー 続き" }],
  url: "https://x.com/heddo/status/401",
});
// ハッシュタグを含まない実況行には span.pfr-hashtag が生成されないこと。
var compactPlainPost = compactPost({
  id: "compact-plain",
  index: "402",
  text: "タグなし実況テキスト",
  textFragments: [{ type: "text", text: "タグなし実況テキスト" }],
  url: "https://x.com/heddo/status/402",
});
var compactAssigned = {
  bodyUser: "NJSLYR",
  bodyUsers: ["NJSLYR"],
  posts: [],
  bodyPosts: [compactBody1, compactBody2, compactBodyEmpty, compactHashtagBody],
  jikkyouPosts: [
    compactSafePost,
    compactUnsafePost,
    compactNoUrlPost,
    compactEmptyTextPost,
    compactSwitchPost,
    compactPreSafePost,
    compactPreUnsafePost,
    compactHashtagPost,
    compactPlainPost,
  ],
  sections: [
    {
      id: "compact-1",
      number: 1,
      body: compactBody1,
      jikkyou: [compactSafePost, compactUnsafePost, compactNoUrlPost, compactEmptyTextPost],
    },
    { id: "compact-2", number: 2, body: compactBody2, jikkyou: [compactSwitchPost] },
    { id: "compact-empty", number: 3, body: compactBodyEmpty, jikkyou: [] },
    {
      id: "compact-hashtag",
      number: 4,
      body: compactHashtagBody,
      jikkyou: [compactHashtagPost, compactPlainPost],
    },
  ],
  entries: [],
  preJikkyou: [compactPreSafePost, compactPreUnsafePost],
  preComments: [],
};
compactAssigned.entries = compactAssigned.sections;

var compactDoc = new JSDOM("<body></body>", {
  url: "https://posfie.com/@x/p/compact",
}).window.document;
var compactViewer = buildReaderOverlay(compactAssigned, {
  document: compactDoc,
  title: "compact",
});
var compactRight = compactViewer.overlay.querySelector(".pfr-right");
var compactToggle = compactViewer.overlay.querySelector(".pfr-mode-toggle");
assert(compactToggle, "実況一覧トグル(.pfr-mode-toggle)が生成されていません。");
assert(compactToggle.type === "button", "実況一覧トグルの type が button ではありません。");
assert(compactToggle.textContent === "実況一覧", "実況一覧トグルのラベルが違います。");
assert(
  compactToggle.getAttribute("aria-pressed") === "false",
  "実況一覧トグルの初期 aria-pressed が false ではありません。"
);
assert(!compactRight.classList.contains("is-compact"), "初期状態で .pfr-right.is-compact になっています。");

var placeholderHtml = compactRight.innerHTML;
var placeholderText = compactRight.textContent;
compactToggle.click();
assert(
  compactToggle.getAttribute("aria-pressed") === "true",
  "一覧モード on 後の aria-pressed が true ではありません。"
);
assert(compactRight.classList.contains("is-compact"), "一覧モード on 後に .is-compact が付きません。");
assert(compactRight.innerHTML === placeholderHtml, "未選択プレースホルダの DOM が一覧モードで変化しています。");
assert(compactRight.textContent === placeholderText, "未選択プレースホルダのテキストが一覧モードで変化しています。");
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 0,
  "未選択プレースホルダで .pfr-jikkyou-row が生成されています。"
);

compactViewer.selectSection(compactAssigned.sections[0], null);
assert(compactRight.classList.contains("is-compact"), "selectSection 後に一覧モードが維持されていません。");
assert(
  compactToggle.getAttribute("aria-pressed") === "true",
  "selectSection 後に aria-pressed=true が維持されていません。"
);
assert(compactRight.querySelector(".pfr-jikkyou-head"), "一覧モードで実況ヘッダが表示されていません。");
assert(compactRight.querySelector(".pfr-jikkyou-body"), "一覧モードで対象本文ブロックが表示されていません。");
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 4,
  "一覧モードで実況行が4件表示されていません。"
);
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-card").length === 0,
  "一覧モードで実況カードが残っています。"
);
var compactRows = Array.from(compactRight.querySelectorAll(".pfr-jikkyou-row"));
assertCompactRowHasNoMetaOrDecoration(compactRows[0], "安全URLの一覧行");
assertCompactRowText(compactRows[0], compactSafePost, "安全URLの一覧行");
assertSafeCompactRow(compactRows[0], compactSafePost, "安全URLの一覧行");
assertCompactRowHasNoMetaOrDecoration(compactRows[1], "javascript URL の一覧行");
assertCompactRowText(compactRows[1], compactUnsafePost, "javascript URL の一覧行");
assertUnsafeCompactRow(compactRows[1], "javascript URL の一覧行");
assertCompactRowHasNoMetaOrDecoration(compactRows[2], "URLなしの一覧行");
assertCompactRowText(compactRows[2], compactNoUrlPost, "URLなしの一覧行");
assertUnsafeCompactRow(compactRows[2], "URLなしの一覧行");
assertCompactRowHasNoMetaOrDecoration(compactRows[3], "空 post.text の一覧行");
assertCompactRowText(compactRows[3], compactEmptyTextPost, "空 post.text の一覧行");
assertSafeCompactRow(compactRows[3], compactEmptyTextPost, "空 post.text の一覧行");

compactToggle.click();
assert(
  compactToggle.getAttribute("aria-pressed") === "false",
  "一覧モード off 後の aria-pressed が false ではありません。"
);
assert(!compactRight.classList.contains("is-compact"), "一覧モード off 後に .is-compact が残っています。");
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-card").length === 4,
  "一覧モード off 後に実況カードが4件表示されていません。"
);
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 0,
  "一覧モード off 後に実況行が残っています。"
);
compactToggle.click();
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 4 &&
    compactRight.querySelectorAll(".pfr-jikkyou-card").length === 0,
  "一覧モード再 on 後にカード表示から行表示へ戻っていません。"
);

compactViewer.selectSection(compactAssigned.sections[1], null);
assert(compactRight.classList.contains("is-compact"), "別本文区間への切替で一覧モードが維持されていません。");
assert(
  compactToggle.getAttribute("aria-pressed") === "true",
  "別本文区間への切替で aria-pressed=true が維持されていません。"
);
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 1,
  "別本文区間が一覧行で描画されていません。"
);
assertCompactRowText(
  compactRight.querySelector(".pfr-jikkyou-row"),
  compactSwitchPost,
  "別本文区間の一覧行"
);

compactViewer.selectPre(compactViewer.overlay.querySelector(".pfr-pre-card"));
assert(compactRight.classList.contains("is-compact"), "pre実況への切替で一覧モードが維持されていません。");
assert(
  compactToggle.getAttribute("aria-pressed") === "true",
  "pre実況への切替で aria-pressed=true が維持されていません。"
);
var preRows = Array.from(compactRight.querySelectorAll(".pfr-jikkyou-row"));
assert(preRows.length === 2, "pre実況が一覧行で2件描画されていません。");
assertCompactRowHasNoMetaOrDecoration(preRows[0], "pre実況の安全URL一覧行");
assertCompactRowText(preRows[0], compactPreSafePost, "pre実況の安全URL一覧行");
assertSafeCompactRow(preRows[0], compactPreSafePost, "pre実況の安全URL一覧行");
assertCompactRowHasNoMetaOrDecoration(preRows[1], "pre実況の javascript URL 一覧行");
assertCompactRowText(preRows[1], compactPreUnsafePost, "pre実況の javascript URL 一覧行");
assertUnsafeCompactRow(preRows[1], "pre実況の javascript URL 一覧行");

compactViewer.selectSection(compactAssigned.sections[2], null);
var emptyHtmlCompact = compactRight.innerHTML;
var emptyTextCompact = compactRight.textContent;
assert(compactRight.classList.contains("is-compact"), "空区間表示時に一覧モードが維持されていません。");
assert(compactRight.querySelector(".pfr-empty"), "空区間の .pfr-empty が表示されていません。");
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 0,
  "空区間で .pfr-jikkyou-row が生成されています。"
);
compactToggle.click();
assert(!compactRight.classList.contains("is-compact"), "空区間で一覧モード off 後に .is-compact が残っています。");
assert(
  compactToggle.getAttribute("aria-pressed") === "false",
  "空区間で一覧モード off 後の aria-pressed が false ではありません。"
);
assert(compactRight.innerHTML === emptyHtmlCompact, "空区間の DOM がモード切替で変化しています。");
assert(compactRight.textContent === emptyTextCompact, "空区間のテキストがモード切替で変化しています。");
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 0,
  "空区間でモード切替後に .pfr-jikkyou-row が生成されています。"
);

compactViewer.showError("致命的エラー");
var compactLeft = compactViewer.overlay.querySelector(".pfr-left");
assert(
  compactLeft.querySelector(".pfr-error")?.textContent === "致命的エラー",
  "showError 後に左ペインへエラーが表示されていません。"
);
assert(
  compactRight.querySelector(".pfr-error")?.textContent === "致命的エラー",
  "showError 後に右ペインへエラーが表示されていません。"
);
compactToggle.click();
assert(compactRight.classList.contains("is-compact"), "エラー表示中の一覧モード on で .is-compact が付きません。");
assert(
  compactToggle.getAttribute("aria-pressed") === "true",
  "エラー表示中の一覧モード on 後の aria-pressed が true ではありません。"
);
assert(
  compactLeft.querySelector(".pfr-error")?.textContent === "致命的エラー",
  "エラー表示中にモード切替すると左ペインのエラーが失われます。"
);
assert(
  compactRight.querySelector(".pfr-error")?.textContent === "致命的エラー",
  "エラー表示中にモード切替すると右ペインのエラーが失われます。"
);
assert(
  compactRight.querySelectorAll(".pfr-jikkyou-row").length === 0,
  "エラー表示中のモード切替で実況行が生成されています。"
);

// --- 実況一覧モード: ハッシュタグ淡色化 ---
// エラーテスト直後は一覧モード on（aria-pressed=true）。その状態で区間4を選択する。
assert(
  compactToggle.getAttribute("aria-pressed") === "true",
  "ハッシュタグ検証の前提として一覧モードが on ではありません。"
);
compactViewer.selectSection(compactAssigned.sections[3], null);
var hashRows = Array.from(compactRight.querySelectorAll(".pfr-jikkyou-row"));
assert(hashRows.length === 2, "ハッシュタグ区間の一覧行が2件描画されていません。");

// ハッシュタグを含む行: #ニンジャスレイヤー のみ span.pfr-hashtag、他はテキストノード。
assertCompactRowHasNoMetaOrDecoration(hashRows[0], "ハッシュタグ一覧行");
assertCompactRowText(hashRows[0], compactHashtagPost, "ハッシュタグ一覧行");
var hashSpans = Array.from(hashRows[0].querySelectorAll(".pfr-hashtag"));
assert(hashSpans.length === 1, "ハッシュタグが1件だけ span.pfr-hashtag 化されていません。");
assert(
  hashSpans[0].tagName === "SPAN" && hashSpans[0].getAttribute("class") === "pfr-hashtag",
  "ハッシュタグが span.pfr-hashtag ではありません。"
);
assert(
  hashSpans[0].textContent === "#ニンジャスレイヤー",
  "ハッシュタグ span の内容が想定と異なります: " + hashSpans[0].textContent
);
assert(
  /^[#＃]/.test(hashSpans[0].textContent),
  "ハッシュタグ span が # または ＃ で始まっていません。"
);
// ハッシュタグ以外の本文は素のテキストノードとして残る（span に飲み込まれない）。
assert(
  Array.from(hashRows[0].childNodes).some(function (node) {
    return node.nodeType === 3 && node.textContent.indexOf("ドーモ、実況実況") !== -1;
  }),
  "ハッシュタグ以外の本文がテキストノードとして残っていません。"
);
assert(
  hashRows[0].textContent === "ドーモ、実況実況 #ニンジャスレイヤー 続き",
  "ハッシュタグ行全体のテキストが想定と異なります: " + hashRows[0].textContent
);

// ハッシュタグを含まない行には span.pfr-hashtag が生成されない。
assertCompactRowHasNoMetaOrDecoration(hashRows[1], "タグなし一覧行");
assertCompactRowText(hashRows[1], compactPlainPost, "タグなし一覧行");
assert(
  hashRows[1].querySelectorAll(".pfr-hashtag").length === 0,
  "ハッシュタグの無い行に span.pfr-hashtag が生成されています。"
);

// --- fetchAllPages: リトライ・失敗継続・current DOM 再利用・進捗 ---
var DOMParserImpl = new JSDOM("").window.DOMParser;
function makeDomParser() {
  return new DOMParserImpl();
}
function makeMockDoc(indexes, user) {
  var boxes = indexes
    .map(function (i) {
      return (
        "<div class='list_box type_tweet impl_profile' data-index='" +
        i +
        "' data-id='id" +
        i +
        "' data-user='" +
        user +
        "'>" +
        "<span class='name'><strong>N</strong><span class='status_name'>@" +
        user +
        "</span></span>" +
        "<p class='tweet'>t" +
        i +
        "</p>" +
        "<span class='status'><a class='link' href='https://x.com/" +
        user +
        "/status/" +
        i +
        "'>2024-08-20 12:00:0" +
        i +
        "</a></span></div>"
      );
    })
    .join("");
  return new JSDOM("<body>" + boxes + "</body>").window.document;
}

var fetchAllResult = await (async function () {
  var attempts = {};
  var progressPhases = [];
  var mockFetch = async function (url) {
    var page = Number(new URL(url).searchParams.get("page") || 1);
    attempts[page] = (attempts[page] || 0) + 1;
    // page3 は 1回目失敗→2回目成功（リトライ）、page4 は恒久失敗。
    if (page === 3 && attempts[page] === 1) throw new Error("transient");
    if (page === 4) throw new Error("permanent");
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: async function () {
        return (
          "<body>" +
          "<div class='list_box type_tweet' data-index='" +
          page +
          "' data-id='p" +
          page +
          "' data-user='NJSLYR'>" +
          "<span class='name'><strong>N</strong><span class='status_name'>@NJSLYR</span></span>" +
          "<p class='tweet'>page" +
          page +
          "</p>" +
          "<span class='status'><a class='link' href='https://x.com/NJSLYR/status/" +
          page +
          "'>2023-01-0" +
          page +
          " 00:00:00</a></span></div></body>"
        );
      },
    };
  };
  var currentDoc = makeMockDoc(["1"], "NJSLYR");
  var result = await fetchAllPages({
    document: currentDoc,
    currentUrl: "https://posfie.com/@x/p/AAA",
    baseUrl: "https://posfie.com/@x/p/AAA",
    totalPages: 4,
    currentPage: 1,
    fetchImpl: mockFetch,
    parser: makeDomParser(),
    throttleMinMs: 0,
    throttleMaxMs: 0,
    onProgress: function (info) {
      progressPhases.push(info.phase);
    },
  });
  return { result, attempts, progressPhases };
})();

// 現在ページもライブ DOM を再利用せず fetch する（renderTweetStatus による日付欠落を避けるため）。
assert(fetchAllResult.attempts[1] === 1, "current page(1) も fetch されるべきです（ライブDOM再利用は廃止）。");
assert(
  fetchAllResult.result.posts[0]?.timestamp === "2023-01-01 00:00:00",
  "現在ページの日付が取得結果（ライブDOMではなく fetch した HTML）由来になっていません。"
);
assert(fetchAllResult.attempts[3] === 2, "page3 が1回失敗→リトライで2回試行されていません。");
assert(
  fetchAllResult.result.warnings.length === 1 && fetchAllResult.result.warnings[0].page === 4,
  "恒久失敗した page4 が warnings に1件記録されていません。"
);
assert(
  fetchAllResult.result.posts.length === 3,
  "取得成功分（page1,2,3 の3件）が posts に入っていません。"
);
assert(
  fetchAllResult.progressPhases.includes("error"),
  "失敗ページで error 進捗が通知されていません。"
);

// --- fetchAllPages: abort で途中停止し aborted=true ---
var abortResult = await (async function () {
  var controller = new AbortController();
  var mockFetch = async function () {
    controller.abort();
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: async function () {
        return "<body></body>";
      },
    };
  };
  return fetchAllPages({
    document: makeMockDoc(["1"], "NJSLYR"),
    currentUrl: "https://posfie.com/@x/p/AAA",
    baseUrl: "https://posfie.com/@x/p/AAA",
    totalPages: 10,
    currentPage: 1,
    fetchImpl: mockFetch,
    parser: makeDomParser(),
    throttleMinMs: 0,
    throttleMaxMs: 0,
    signal: controller.signal,
  });
})();
assert(abortResult.aborted === true, "abort 後に aborted=true が返っていません。");
assert(abortResult.totalPages === 10, "abort 時も totalPages は保持されるべきです。");

var userscriptPath = path.join(rootDir, "dist", "posfie_reader.user.js");
assert(fs.existsSync(userscriptPath), "dist/posfie_reader.user.js が見つかりません。");

var userscriptContent = fs.readFileSync(userscriptPath, "utf8");
assert(
  userscriptContent.startsWith("// ==UserScript=="),
  "UserScriptヘッダーが // ==UserScript== で始まっていません。"
);
assert(
  userscriptContent.includes("// ==/UserScript=="),
  "UserScriptヘッダー終端が見つかりません。"
);
assert(
  userscriptContent.includes("@match        https://posfie.com/*/p/*"),
  "UserScriptの @match が正しくありません。"
);
assert(
  userscriptContent.includes("@grant        none"),
  "UserScriptの @grant none が見つかりません。"
);
assert(
  userscriptContent.includes("@run-at       document-end"),
  "UserScriptの @run-at document-end が見つかりません。"
);

console.log(
  JSON.stringify(
    {
      page1TopLevelPosts: page1Posts.length,
      page2TopLevelPosts: page2Posts.length,
      bodyPosts: assigned.bodyPosts.length,
      jikkyouPosts: assigned.jikkyouPosts.length,
      body24JikkyouIndexes: body24Section.jikkyou.map(function (post) {
        return post.index;
      }),
      quotedExcluded: true,
      userscript: path.relative(rootDir, userscriptPath),
    },
    null,
    2
  )
);
console.log("UserScript ヘッダー検証: OK");
