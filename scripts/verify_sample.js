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
