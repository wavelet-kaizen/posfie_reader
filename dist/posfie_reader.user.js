// ==UserScript==
// @name         posfie reader
// @namespace    https://posfie.com/
// @version      0.1.0
// @description  posfieまとめを本文ポストと実況ポストに分離して読むビューア
// @match        https://posfie.com/*/p/*
// @grant        none
// @run-at       document-end
// ==/UserScript==
(() => {
  // src/core.js
  var BODY_USERS = Object.freeze([
    "NJSLYR",
    "dhtls",
    "bot_FFS",
    "bot2_FFS",
    "ex_FFS",
    "tsbsrion"
  ]);
  var BODY_USER_PRESETS = Object.freeze({
    default: BODY_USERS,
    all: BODY_USERS,
    njslyr: ["NJSLYR"],
    dhtls: ["dhtls"]
  });
  var SELECTORS = Object.freeze({
    post: "div.list_box.type_tweet",
    listBox: ".list_box",
    quotedPost: ".quoted_tweet_box",
    tweetText: "p.tweet",
    name: "span.name strong",
    handle: "span.name .status_name",
    statusLink: "span.status a.link",
    imageLinks: "div.list_photo_box figure.list_photo > a[href], figure.list_photo > a[href]",
    paginationLinks: "div.pagenation a[href]",
    currentPage: "div.pagenation a.current"
  });
  var THROTTLE_MIN_MS = 150;
  var THROTTLE_MAX_MS = 300;
  var RETRY_DELAY_MS = 300;
  var STYLE_ID = "pfr-style";
  var OVERLAY_ID = "pfr-overlay";
  function textOf(el) {
    return el?.textContent?.trim() || "";
  }
  function normalizeText(value) {
    return (value || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\u00a0/g, " ").trim();
  }
  function normalizeInlineText(value) {
    return (value || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\u00a0/g, " ");
  }
  function getHref(anchor) {
    if (!anchor) return "";
    return anchor.href || anchor.getAttribute("href") || "";
  }
  function safeHref(href) {
    var value = (href || "").trim();
    if (!value) return "";
    try {
      var url = new URL(value, "https://posfie.com/");
      if (url.protocol === "http:" || url.protocol === "https:") {
        return url.href;
      }
    } catch (_error) {
      return "";
    }
    return "";
  }
  function uniqueByUrl(items) {
    var seen = /* @__PURE__ */ new Set();
    var unique = [];
    items.forEach(function(item) {
      if (!item.url || seen.has(item.url)) return;
      seen.add(item.url);
      unique.push(item);
    });
    return unique;
  }
  var POSFIE_FONT_STYLES = Object.freeze({
    f13: { fontWeight: "700" },
    f15: { fontWeight: "700", fontSize: "107%" },
    f17: { fontWeight: "700", fontSize: "119%" },
    f19: { fontWeight: "700", fontSize: "146.5%" },
    f20: { fontWeight: "700", fontSize: "140%" }
  });
  var POSFIE_COLOR_STYLES = Object.freeze({
    c01: "#e22",
    c02: "#e0e",
    c03: "#00d",
    c04: "#0cf",
    c05: "#0d0",
    c06: "#f80",
    c07: "#800",
    c08: "#808",
    c09: "#008",
    c10: "#088",
    c11: "#080",
    c12: "#880",
    c13: "#ccc",
    c14: "#999",
    c15: "#555",
    c16: "#000",
    c17: "#0dd",
    c18: "#ffd400",
    c19: "#ec008c",
    c20: "#88f"
  });
  var STYLE_KEYS = ["color", "fontWeight", "fontSize", "fontStyle", "textDecoration"];
  function styleFromElement(el) {
    var style = {};
    var tag = el.tagName ? el.tagName.toLowerCase() : "";
    if (tag === "b" || tag === "strong") style.fontWeight = "700";
    if (tag === "em" || tag === "i") style.fontStyle = "italic";
    if (tag === "u") style.textDecoration = "underline";
    var classes = el.classList ? Array.from(el.classList) : [];
    classes.forEach(function(cls) {
      if (POSFIE_FONT_STYLES[cls]) Object.assign(style, POSFIE_FONT_STYLES[cls]);
      if (POSFIE_COLOR_STYLES[cls]) style.color = POSFIE_COLOR_STYLES[cls];
    });
    return style;
  }
  function mergeStyle(base, add) {
    if (!add || Object.keys(add).length === 0) return base;
    return Object.assign({}, base, add);
  }
  function hasStyle(style) {
    return Boolean(style) && Object.keys(style).length > 0;
  }
  function sameStyle(a, b) {
    return STYLE_KEYS.every(function(key) {
      return (a && a[key]) === (b && b[key]);
    });
  }
  function trimTextFragments(fragments) {
    var trimmed = fragments.slice();
    while (trimmed.length > 0 && trimmed[0].type === "text") {
      trimmed[0] = Object.assign({}, trimmed[0], {
        text: trimmed[0].text.replace(/^\s+/, "")
      });
      if (trimmed[0].text) break;
      trimmed.shift();
    }
    while (trimmed.length > 0 && trimmed[trimmed.length - 1].type === "text") {
      var lastIndex = trimmed.length - 1;
      trimmed[lastIndex] = Object.assign({}, trimmed[lastIndex], {
        text: trimmed[lastIndex].text.replace(/\s+$/, "")
      });
      if (trimmed[lastIndex].text) break;
      trimmed.pop();
    }
    return trimmed.filter(function(fragment) {
      return fragment.type !== "text" || fragment.text;
    });
  }
  function extractTextFragments(tweetEl) {
    if (!tweetEl) return [];
    var fragments = [];
    function pushText(text, style) {
      var normalized = normalizeInlineText(text);
      if (!normalized) return;
      var last = fragments[fragments.length - 1];
      if (last && last.type === "text" && sameStyle(last.style, style)) {
        last.text += normalized;
        return;
      }
      fragments.push({ type: "text", text: normalized, style });
    }
    function visit(node, style) {
      if (node.nodeType === 3) {
        pushText(node.nodeValue || "", style);
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.matches?.("a[href]")) {
        fragments.push({
          type: "link",
          text: normalizeText(node.textContent),
          url: getHref(node),
          style
        });
        return;
      }
      var childStyle = mergeStyle(style, styleFromElement(node));
      Array.from(node.childNodes).forEach(function(child) {
        visit(child, childStyle);
      });
    }
    Array.from(tweetEl.childNodes).forEach(function(child) {
      visit(child, {});
    });
    return trimTextFragments(fragments);
  }
  function extractTweetLinks(tweetEl) {
    if (!tweetEl) return [];
    return uniqueByUrl(
      Array.from(tweetEl.querySelectorAll("a[href]")).map(function(link) {
        return {
          text: normalizeText(link.textContent),
          url: getHref(link)
        };
      })
    );
  }
  function extractImages(postEl) {
    return uniqueByUrl(
      Array.from(postEl.querySelectorAll(SELECTORS.imageLinks)).filter(function(link) {
        return link.closest(SELECTORS.post) === postEl;
      }).map(function(link, index) {
        return {
          url: getHref(link),
          label: "\u753B\u50CF" + (index + 1)
        };
      })
    );
  }
  function normalizeUserId(value) {
    return (value || "").trim().replace(/^@/, "").toLowerCase();
  }
  function createEl(doc, tagName, className, text) {
    var el = doc.createElement(tagName);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }
  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }
  function makeExternalLink(doc, className, href, text) {
    var link = createEl(doc, "a", className, text);
    var safe = safeHref(href);
    if (safe) {
      link.href = safe;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.removeAttribute("href");
    }
    return link;
  }
  function postHandle(post) {
    if (post.handle) return post.handle.startsWith("@") ? post.handle : "@" + post.handle;
    return post.user ? "@" + post.user : "";
  }
  function throttleDelay(minMs, maxMs) {
    var min = Number.isFinite(minMs) ? minMs : THROTTLE_MIN_MS;
    var max = Number.isFinite(maxMs) ? maxMs : THROTTLE_MAX_MS;
    return min + Math.floor(Math.random() * (max - min + 1));
  }
  function isTopLevelPostElement(el) {
    if (!el?.matches?.(SELECTORS.post)) return false;
    if (el.matches(SELECTORS.quotedPost)) return false;
    return !el.parentElement?.closest(SELECTORS.listBox);
  }
  function queryOwn(postEl, selector) {
    var found = postEl.querySelector(selector);
    while (found && found.closest(SELECTORS.post) !== postEl) {
      found = null;
    }
    if (found) return found;
    return Array.from(postEl.querySelectorAll(selector)).find(function(el) {
      return el.closest(SELECTORS.post) === postEl;
    }) || null;
  }
  function normalizePostElement(postEl, sequence = 0) {
    var tweetEl = queryOwn(postEl, SELECTORS.tweetText);
    var statusLink = queryOwn(postEl, SELECTORS.statusLink);
    return {
      id: postEl.getAttribute("data-id") || "",
      user: postEl.getAttribute("data-user") || "",
      index: postEl.getAttribute("data-index") || "",
      sequence,
      name: textOf(queryOwn(postEl, SELECTORS.name)),
      handle: textOf(queryOwn(postEl, SELECTORS.handle)),
      text: normalizeText(tweetEl?.textContent || ""),
      textFragments: extractTextFragments(tweetEl),
      links: extractTweetLinks(tweetEl),
      url: getHref(statusLink),
      timestamp: textOf(statusLink),
      images: extractImages(postEl)
    };
  }
  function parsePagePosts(doc) {
    return Array.from(doc.querySelectorAll(SELECTORS.post)).filter(isTopLevelPostElement).map(function(postEl, sequence) {
      return normalizePostElement(postEl, sequence);
    });
  }
  function resolveBodyUsers(bodyUser = BODY_USERS) {
    var value = bodyUser;
    if (typeof value === "string" && BODY_USER_PRESETS[value.toLowerCase()]) {
      value = BODY_USER_PRESETS[value.toLowerCase()];
    }
    if (!Array.isArray(value)) value = [value];
    return value.map(function(user) {
      return (user || "").trim().replace(/^@/, "");
    }).filter(Boolean);
  }
  function classifyAndAssign(posts, options = {}) {
    var bodyUsers = resolveBodyUsers(options.bodyUsers || options.bodyUser || BODY_USERS);
    var bodyUserSet = new Set(bodyUsers.map(normalizeUserId));
    var classifiedPosts = [];
    var sections = [];
    var preJikkyou = [];
    var currentSection = null;
    posts.forEach(function(post, sequence) {
      var type = bodyUserSet.has(normalizeUserId(post.user)) ? "body" : "jikkyou";
      var classifiedPost = { ...post, type, sequence };
      classifiedPosts.push(classifiedPost);
      if (type === "body") {
        currentSection = {
          id: "body-" + (sections.length + 1),
          number: sections.length + 1,
          body: classifiedPost,
          jikkyou: []
        };
        currentSection.comments = currentSection.jikkyou;
        sections.push(currentSection);
        return;
      }
      if (currentSection) {
        currentSection.jikkyou.push(classifiedPost);
      } else {
        preJikkyou.push(classifiedPost);
      }
    });
    return {
      bodyUser: bodyUsers[0] || "",
      bodyUsers,
      posts: classifiedPosts,
      bodyPosts: sections.map(function(section) {
        return section.body;
      }),
      jikkyouPosts: classifiedPosts.filter(function(post) {
        return post.type === "jikkyou";
      }),
      sections,
      entries: sections,
      preJikkyou,
      preComments: preJikkyou
    };
  }
  function getPageTitle(doc) {
    var ogTitle = doc.querySelector("meta[property='og:title']")?.getAttribute("content");
    var title = ogTitle || doc.title || "";
    return title.replace(/\s*-\s*posfie\s*$/i, "").trim() || "posfie reader";
  }
  function getTotalPages(doc) {
    var maxPage = 1;
    Array.from(doc.querySelectorAll(SELECTORS.paginationLinks)).forEach(function(link) {
      var textNumber = /^\d+$/.test(textOf(link)) ? Number(textOf(link)) : 0;
      var hrefPage = 0;
      var href = link.getAttribute("href") || "";
      try {
        var url = new URL(href, doc.baseURI || "https://posfie.com/");
        hrefPage = Number(url.searchParams.get("page") || 0);
      } catch (_error) {
        hrefPage = 0;
      }
      maxPage = Math.max(maxPage, textNumber, hrefPage);
    });
    return maxPage;
  }
  function getCurrentPageNumber(doc, currentUrl) {
    try {
      var url = new URL(currentUrl || doc.URL || doc.baseURI);
      var page = Number(url.searchParams.get("page") || 1);
      if (Number.isInteger(page) && page > 0) return page;
    } catch (_error) {
    }
    var currentText = textOf(doc.querySelector(SELECTORS.currentPage));
    var currentPage = Number(currentText);
    return Number.isInteger(currentPage) && currentPage > 0 ? currentPage : 1;
  }
  function getCanonicalBaseUrl(doc, currentUrl) {
    var href = doc.querySelector("link[rel='canonical']")?.getAttribute("href") || currentUrl || doc.URL || doc.baseURI;
    var url = new URL(href, currentUrl || doc.baseURI || "https://posfie.com/");
    url.searchParams.delete("page");
    return url.toString();
  }
  function buildPageUrl(baseUrl, pageNumber) {
    var url = new URL(baseUrl);
    if (pageNumber <= 1) {
      url.searchParams.delete("page");
    } else {
      url.searchParams.set("page", String(pageNumber));
    }
    return url.toString();
  }
  function sleep(ms) {
    return new Promise(function(resolve) {
      setTimeout(resolve, ms);
    });
  }
  async function fetchPageDocument(url, options = {}) {
    var fetchImpl = options.fetchImpl || globalThis.fetch?.bind(globalThis);
    var parser = options.parser || new globalThis.DOMParser();
    var retries = options.retries ?? 1;
    var retryDelayMs = options.retryDelayMs ?? RETRY_DELAY_MS;
    var signal = options.signal;
    var lastError = null;
    if (!fetchImpl) {
      throw new Error("fetch \u304C\u5229\u7528\u3067\u304D\u307E\u305B\u3093\u3002");
    }
    for (var attempt = 0; attempt <= retries; attempt += 1) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      try {
        var response = await fetchImpl(url, { credentials: "same-origin", signal });
        if (!response.ok) {
          throw new Error("HTTP " + response.status + " " + response.statusText);
        }
        var html = await response.text();
        return parser.parseFromString(html, "text/html");
      } catch (error) {
        if (error?.name === "AbortError" || signal?.aborted) throw error;
        lastError = error;
        if (attempt < retries) {
          await sleep(retryDelayMs);
        }
      }
    }
    throw lastError;
  }
  async function fetchAllPages(options = {}) {
    var currentDocument = options.document || globalThis.document;
    var currentUrl = options.currentUrl || globalThis.location?.href || currentDocument.URL || currentDocument.baseURI;
    var totalPages = options.totalPages || getTotalPages(currentDocument);
    var currentPage = options.currentPage || getCurrentPageNumber(currentDocument, currentUrl);
    var baseUrl = options.baseUrl || getCanonicalBaseUrl(currentDocument, currentUrl);
    var fetchImpl = options.fetchImpl || globalThis.fetch?.bind(globalThis);
    var parser = options.parser || new globalThis.DOMParser();
    var throttleMinMs = options.throttleMinMs ?? THROTTLE_MIN_MS;
    var throttleMaxMs = options.throttleMaxMs ?? THROTTLE_MAX_MS;
    var signal = options.signal;
    var onProgress = options.onProgress || function() {
    };
    var posts = [];
    var pages = [];
    var warnings = [];
    var aborted = false;
    for (var page = 1; page <= totalPages; page += 1) {
      if (signal?.aborted) {
        aborted = true;
        break;
      }
      var url = buildPageUrl(baseUrl, page);
      onProgress({ phase: "start", page, totalPages, url, totalPosts: posts.length });
      try {
        var pageDocument;
        try {
          pageDocument = await fetchPageDocument(url, {
            fetchImpl,
            parser,
            retries: 1,
            signal
          });
        } catch (fetchError) {
          if (page === currentPage && fetchError?.name !== "AbortError" && !signal?.aborted) {
            pageDocument = currentDocument;
          } else {
            throw fetchError;
          }
        }
        var pagePosts = parsePagePosts(pageDocument).map(function(post) {
          return { ...post, page };
        });
        posts.push(...pagePosts);
        pages.push({ page, url, posts: pagePosts });
        onProgress({
          phase: "done",
          page,
          totalPages,
          url,
          posts: pagePosts,
          totalPosts: posts.length
        });
      } catch (error) {
        if (error?.name === "AbortError" || signal?.aborted) {
          aborted = true;
          break;
        }
        var warning = {
          page,
          url,
          message: error?.message || String(error)
        };
        warnings.push(warning);
        onProgress({
          phase: "error",
          page,
          totalPages,
          url,
          error,
          warnings,
          totalPosts: posts.length
        });
      }
      if (page < totalPages) {
        await sleep(throttleDelay(throttleMinMs, throttleMaxMs));
      }
    }
    return {
      posts,
      pages,
      warnings,
      totalPages,
      currentPage,
      baseUrl,
      aborted
    };
  }
  function ensureReaderStyle(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    var style = createEl(doc, "style");
    style.id = STYLE_ID;
    style.textContent = `
.pfr-overlay {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  display: flex;
  flex-direction: column;
  background: #f7f7f8;
  color: #202124;
  font-family: system-ui, "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif;
  font-size: 14px;
  line-height: 1.5;
}
.pfr-overlay * {
  box-sizing: border-box;
}
.pfr-header {
  flex: 0 0 52px;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 0 16px;
  background: #ffffff;
  border-bottom: 1px solid #d9dce1;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
}
.pfr-brand {
  flex: 0 0 auto;
  padding: 4px 8px;
  border-radius: 4px;
  background: #202124;
  color: #ffec99;
  font-weight: 700;
  font-size: 12px;
  letter-spacing: 0;
}
.pfr-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 700;
}
.pfr-progress {
  flex: 0 0 auto;
  margin-left: auto;
  color: #5f6368;
  font-size: 12px;
  white-space: nowrap;
}
.pfr-progress.is-warning {
  color: #9a6700;
}
.pfr-close {
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border: 1px solid #c8cbd1;
  border-radius: 6px;
  background: #ffffff;
  color: #202124;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.pfr-mode-toggle {
  flex: 0 0 auto;
  padding: 7px 10px;
  border: 1px solid #c8cbd1;
  border-radius: 6px;
  background: #ffffff;
  color: #202124;
  font-weight: 700;
  cursor: pointer;
}
.pfr-mode-toggle[aria-pressed="true"] {
  background: #202124;
  border-color: #202124;
  color: #ffec99;
}
.pfr-layout {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(340px, 44%) minmax(420px, 56%);
}
.pfr-left,
.pfr-right {
  min-width: 0;
  overflow: auto;
  padding: 0 16px 16px;
}
.pfr-left {
  border-right: 1px solid #d9dce1;
  background: #fbfbfc;
}
.pfr-right {
  background: #f7f7f8;
}
.pfr-body-card,
.pfr-pre-card {
  width: 100%;
  margin: 0 0 12px;
  padding: 12px;
  border: 1px solid #d9dce1;
  border-radius: 6px;
  background: #ffffff;
  color: inherit;
  text-align: left;
}
.pfr-body-card {
  cursor: pointer;
}
.pfr-body-card.is-selected,
.pfr-pre-card.is-selected {
  border-left: 4px solid #d3a400;
  background: #fff9db;
  padding-left: 9px;
}
.pfr-body-card:focus,
.pfr-pre-card:focus,
.pfr-show-jikkyou:focus,
.pfr-mode-toggle:focus,
.pfr-close:focus {
  outline: 2px solid #0f766e;
  outline-offset: 2px;
}
.pfr-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  color: #5f6368;
  font-size: 12px;
}
.pfr-name {
  color: #202124;
  font-weight: 700;
  font-size: 13px;
}
.pfr-text {
  margin: 8px 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.pfr-text a,
.pfr-img-badge {
  color: #0f766e;
  text-decoration: none;
}
.pfr-text a:hover,
.pfr-img-badge:hover {
  text-decoration: underline;
}
a.pfr-time {
  color: #5f6368;
  text-decoration: none;
}
a.pfr-time:hover {
  text-decoration: underline;
}
.pfr-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.pfr-show-jikkyou {
  margin-left: auto;
  padding: 6px 10px;
  border: 1px solid #d8c45f;
  border-radius: 6px;
  background: #ffec99;
  color: #202124;
  font-weight: 700;
  cursor: pointer;
}
.pfr-count {
  display: inline-block;
  min-width: 1.6em;
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(32, 33, 36, 0.12);
  text-align: center;
}
.pfr-jikkyou-head {
  position: sticky;
  top: 0;
  z-index: 1;
  margin: 0 -16px 12px;
  padding: 14px 16px;
  border-bottom: 1px solid #d9dce1;
  background: #ffffff;
  font-weight: 700;
}
.pfr-jikkyou-body {
  margin: 0 0 14px;
  padding: 10px 12px;
  border-left: 3px solid #d3a400;
  border-radius: 4px;
  background: #fff9db;
  font-weight: 400;
}
.pfr-jikkyou-card {
  margin: 0 0 10px;
  padding: 12px;
  border: 1px solid #e2e2e6;
  border-radius: 6px;
  background: #ffffff;
}
.pfr-jikkyou-row {
  display: block;
  margin: 0;
  padding: 2px 4px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: inherit;
  line-height: 1.5;
  white-space: normal;
  overflow-wrap: anywhere;
  text-decoration: none;
}
a.pfr-jikkyou-row {
  cursor: pointer;
}
a.pfr-jikkyou-row:hover {
  background: #eef0f2;
}
.pfr-hashtag {
  color: #a9afb8;
}
.pfr-empty,
.pfr-loading,
.pfr-error {
  padding: 18px;
  color: #5f6368;
}
.pfr-error {
  color: #9f1239;
}
@media (max-width: 820px) {
  .pfr-header {
    gap: 8px;
    padding: 0 10px;
  }
  .pfr-brand {
    display: none;
  }
  .pfr-layout {
    grid-template-columns: 1fr;
  }
  .pfr-left {
    max-height: 48vh;
    border-right: 0;
    border-bottom: 1px solid #d9dce1;
  }
  .pfr-right {
    min-height: 45vh;
  }
  .pfr-progress {
    max-width: 42vw;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}
`;
    doc.head.appendChild(style);
  }
  function applyInlineStyle(el, style) {
    if (!hasStyle(style)) return el;
    if (style.color) el.style.color = style.color;
    if (style.fontWeight) el.style.fontWeight = style.fontWeight;
    if (style.fontSize) el.style.fontSize = style.fontSize;
    if (style.fontStyle) el.style.fontStyle = style.fontStyle;
    if (style.textDecoration) el.style.textDecoration = style.textDecoration;
    return el;
  }
  function renderTextInto(container, post) {
    var doc = container.ownerDocument;
    var fragments = post.textFragments?.length ? post.textFragments : [{ type: "text", text: post.text || "" }];
    fragments.forEach(function(fragment) {
      if (fragment.type === "link" && fragment.url) {
        var link = makeExternalLink(doc, "", fragment.url, fragment.text || fragment.url);
        applyInlineStyle(link, fragment.style);
        container.appendChild(link);
        return;
      }
      if (hasStyle(fragment.style)) {
        var span = createEl(doc, "span");
        applyInlineStyle(span, fragment.style);
        span.textContent = fragment.text || "";
        container.appendChild(span);
        return;
      }
      container.appendChild(doc.createTextNode(fragment.text || ""));
    });
  }
  function appendImageBadges(container, post) {
    var doc = container.ownerDocument;
    (post.images || []).forEach(function(image, index) {
      container.appendChild(
        makeExternalLink(doc, "pfr-img-badge", image.url, image.label || "\u753B\u50CF" + (index + 1))
      );
    });
  }
  function createPostMeta(doc, post) {
    var meta = createEl(doc, "div", "pfr-meta");
    meta.appendChild(createEl(doc, "span", "pfr-name", post.name || post.user || "unknown"));
    meta.appendChild(createEl(doc, "span", "pfr-handle", postHandle(post)));
    if (post.timestamp) {
      if (safeHref(post.url)) {
        meta.appendChild(makeExternalLink(doc, "pfr-time", post.url, post.timestamp));
      } else {
        meta.appendChild(createEl(doc, "span", "pfr-time", post.timestamp));
      }
    }
    if (post.index) {
      meta.appendChild(createEl(doc, "span", "pfr-index", "index " + post.index));
    }
    return meta;
  }
  function createPostText(doc, post) {
    var text = createEl(doc, "div", "pfr-text");
    renderTextInto(text, post);
    return text;
  }
  function createSourceActions(doc, post) {
    var actions = createEl(doc, "div", "pfr-actions");
    appendImageBadges(actions, post);
    return actions;
  }
  function createJikkyouCard(doc, post) {
    var card = createEl(doc, "article", "pfr-jikkyou-card");
    card.appendChild(createPostMeta(doc, post));
    card.appendChild(createPostText(doc, post));
    card.appendChild(createSourceActions(doc, post));
    return card;
  }
  function plainJikkyouRowText(post) {
    return (post.text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n/g, " ");
  }
  var HASHTAG_RE = /[#＃][0-9A-Za-z_０-９Ａ-Ｚａ-ｚぁ-ゖァ-ヺー々一-鿿]+/g;
  function appendJikkyouRowText(row, text) {
    var doc = row.ownerDocument;
    HASHTAG_RE.lastIndex = 0;
    var lastIndex = 0;
    var match;
    while ((match = HASHTAG_RE.exec(text)) !== null) {
      if (match.index > lastIndex) {
        row.appendChild(doc.createTextNode(text.slice(lastIndex, match.index)));
      }
      var tag = createEl(doc, "span", "pfr-hashtag");
      tag.textContent = match[0];
      row.appendChild(tag);
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < text.length) {
      row.appendChild(doc.createTextNode(text.slice(lastIndex)));
    }
  }
  function createJikkyouRow(doc, post) {
    var safe = safeHref(post.url);
    var row = createEl(doc, safe ? "a" : "div", "pfr-jikkyou-row");
    if (safe) {
      row.href = safe;
      row.target = "_blank";
      row.rel = "noopener noreferrer";
    }
    appendJikkyouRowText(row, plainJikkyouRowText(post));
    return row;
  }
  function createBodyCard(doc, section, onSelect) {
    var post = section.body;
    var card = createEl(doc, "article", "pfr-body-card");
    var actions = createSourceActions(doc, post);
    var button = createEl(doc, "button", "pfr-show-jikkyou", "\u5B9F\u6CC1\u3092\u8868\u793A");
    var count = createEl(doc, "span", "pfr-count", String(section.jikkyou.length));
    card.tabIndex = 0;
    card.dataset.sectionNumber = String(section.number);
    button.type = "button";
    button.appendChild(count);
    card.appendChild(createPostMeta(doc, post));
    card.appendChild(createPostText(doc, post));
    actions.appendChild(button);
    card.appendChild(actions);
    card.addEventListener("click", function() {
      onSelect(section, card);
    });
    card.addEventListener("keydown", function(event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onSelect(section, card);
      }
    });
    button.addEventListener("click", function(event) {
      event.preventDefault();
      event.stopPropagation();
      onSelect(section, card);
    });
    return card;
  }
  function createPreCard(doc, preJikkyou, onSelect) {
    var card = createEl(doc, "button", "pfr-pre-card");
    card.type = "button";
    card.textContent = "\u5C0E\u5165\uFF08\u672C\u6587\u524D\u306E\u5B9F\u6CC1 " + preJikkyou.length + "\u4EF6\uFF09";
    card.addEventListener("click", function() {
      onSelect(card);
    });
    return card;
  }
  function buildReaderOverlay(classified = null, options = {}) {
    var doc = options.document || globalThis.document;
    ensureReaderStyle(doc);
    var overlay = createEl(doc, "div", "pfr-overlay");
    overlay.id = options.id || OVERLAY_ID;
    var header = createEl(doc, "header", "pfr-header");
    var brand = createEl(doc, "div", "pfr-brand", "posfie reader");
    var title = createEl(doc, "div", "pfr-title", options.title || "posfie reader");
    var progress = createEl(doc, "div", "pfr-progress", options.progressText || "");
    var modeToggle = createEl(doc, "button", "pfr-mode-toggle", "\u5B9F\u6CC1\u4E00\u89A7");
    var close = createEl(doc, "button", "pfr-close", "\xD7");
    modeToggle.type = "button";
    modeToggle.setAttribute("aria-pressed", "false");
    close.type = "button";
    close.setAttribute("aria-label", "\u9589\u3058\u308B");
    header.appendChild(brand);
    header.appendChild(title);
    header.appendChild(progress);
    header.appendChild(modeToggle);
    header.appendChild(close);
    var layout = createEl(doc, "main", "pfr-layout");
    var left = createEl(doc, "section", "pfr-left");
    var right = createEl(doc, "section", "pfr-right");
    layout.appendChild(left);
    layout.appendChild(right);
    overlay.appendChild(header);
    overlay.appendChild(layout);
    var selectedCard = null;
    var currentResult = null;
    var compact = false;
    var currentView = null;
    function syncCompactState() {
      modeToggle.setAttribute("aria-pressed", compact ? "true" : "false");
      right.classList.toggle("is-compact", compact);
    }
    function setSelected(card) {
      if (selectedCard) selectedCard.classList.remove("is-selected");
      selectedCard = card;
      if (selectedCard) selectedCard.classList.add("is-selected");
    }
    function setProgress(text, hasWarning = false) {
      progress.textContent = text || "";
      progress.classList.toggle("is-warning", Boolean(hasWarning));
    }
    function renderJikkyou(titleText, posts, bodyPost) {
      currentView = {
        type: "jikkyou",
        titleText,
        posts,
        bodyPost
      };
      clearElement(right);
      var head = createEl(doc, "div", "pfr-jikkyou-head", titleText);
      right.appendChild(head);
      if (bodyPost) {
        var bodyBlock = createEl(doc, "div", "pfr-jikkyou-body");
        bodyBlock.appendChild(createPostMeta(doc, bodyPost));
        bodyBlock.appendChild(createPostText(doc, bodyPost));
        right.appendChild(bodyBlock);
      }
      if (posts.length === 0) {
        right.appendChild(createEl(doc, "div", "pfr-empty", "\u3053\u306E\u533A\u9593\u306E\u5B9F\u6CC1\u306F\u3042\u308A\u307E\u305B\u3093\u3002"));
        right.scrollTop = 0;
        return;
      }
      posts.forEach(function(post) {
        right.appendChild(compact ? createJikkyouRow(doc, post) : createJikkyouCard(doc, post));
      });
      right.scrollTop = 0;
    }
    function showPlaceholder() {
      currentView = { type: "placeholder" };
      clearElement(right);
      right.appendChild(
        createEl(
          doc,
          "div",
          "pfr-empty",
          "\u5DE6\u306E\u672C\u6587\u306E\u300C\u5B9F\u6CC1\u3092\u8868\u793A\u300D\u3092\u62BC\u3059\u3068\u3001\u305D\u306E\u533A\u9593\u306E\u5B9F\u6CC1\u304C\u3053\u3053\u306B\u4E26\u3073\u307E\u3059\u3002"
        )
      );
    }
    function renderErrorView(message) {
      clearElement(left);
      clearElement(right);
      left.appendChild(createEl(doc, "div", "pfr-error", message));
      right.appendChild(createEl(doc, "div", "pfr-error", message));
    }
    function rerenderCurrentView() {
      if (currentView?.type === "jikkyou") {
        renderJikkyou(currentView.titleText, currentView.posts, currentView.bodyPost);
        return;
      }
      if (currentView?.type === "error") {
        renderErrorView(currentView.message);
        return;
      }
      showPlaceholder();
    }
    function selectSection(section, card) {
      setSelected(card);
      renderJikkyou(
        "\u25C6 \u672C\u6587 #" + section.number + " \u3078\u306E\u5B9F\u6CC1\uFF08" + section.jikkyou.length + "\u4EF6\uFF09",
        section.jikkyou,
        section.body
      );
    }
    function selectPre(card) {
      if (!currentResult) return;
      setSelected(card);
      renderJikkyou(
        "\u5C0E\u5165\uFF08\u672C\u6587\u524D\u306E\u5B9F\u6CC1 " + currentResult.preJikkyou.length + "\u4EF6\uFF09",
        currentResult.preJikkyou,
        null
      );
    }
    function render(result, renderOptions = {}) {
      currentResult = result;
      clearElement(left);
      setSelected(null);
      if (!result) {
        left.appendChild(createEl(doc, "div", "pfr-loading", "\u53D6\u5F97\u4E2D\u2026"));
        showPlaceholder();
        return;
      }
      if (result.preJikkyou.length > 0) {
        left.appendChild(
          createPreCard(doc, result.preJikkyou, function(card) {
            selectPre(card);
          })
        );
      }
      result.sections.forEach(function(section) {
        left.appendChild(
          createBodyCard(doc, section, function(selectedSection, card) {
            selectSection(selectedSection, card);
          })
        );
      });
      if (result.sections.length === 0) {
        left.appendChild(createEl(doc, "div", "pfr-empty", "\u672C\u6587\u30DD\u30B9\u30C8\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3002"));
      }
      if (renderOptions.warnings?.length) {
        var warning = createEl(
          doc,
          "div",
          "pfr-error",
          "\u4E00\u90E8\u30DA\u30FC\u30B8\u306E\u53D6\u5F97\u306B\u5931\u6557\u3057\u307E\u3057\u305F\u3002\u53D6\u5F97\u6E08\u307F\u5206\u3067\u8868\u793A\u3057\u3066\u3044\u307E\u3059\u3002"
        );
        left.insertBefore(warning, left.firstChild);
      }
      showPlaceholder();
    }
    function showError(message) {
      currentView = { type: "error", message };
      renderErrorView(message);
    }
    function closeOverlay() {
      if (typeof options.onClose === "function") {
        try {
          options.onClose();
        } catch (_error) {
        }
      }
      overlay.remove();
    }
    close.addEventListener("click", closeOverlay);
    modeToggle.addEventListener("click", function() {
      compact = !compact;
      syncCompactState();
      rerenderCurrentView();
    });
    syncCompactState();
    render(classified);
    return {
      overlay,
      render,
      setProgress,
      showError,
      selectSection,
      selectPre,
      close: closeOverlay,
      destroy: function() {
        overlay.remove();
      }
    };
  }
  function isPosfieMatomePage(urlLike) {
    try {
      var url = typeof urlLike === "string" ? new URL(urlLike) : urlLike;
      return url.hostname === "posfie.com" && /^\/@[^/]+\/p\/[^/]+/.test(url.pathname);
    } catch (_error) {
      return false;
    }
  }

  // src/userscript.js
  var LAUNCH_BUTTON_ID = "pfr-launch";
  var OVERLAY_ID2 = "pfr-overlay";
  function progressText(info) {
    if (info.phase === "error") {
      return info.page + " / " + info.totalPages + " \u30DA\u30FC\u30B8\u53D6\u5F97\u5931\u6557";
    }
    if (info.phase === "done") {
      return info.page + " / " + info.totalPages + " \u30DA\u30FC\u30B8\u53D6\u5F97\u6E08\u307F";
    }
    return info.page + " / " + info.totalPages + " \u30DA\u30FC\u30B8\u53D6\u5F97\u4E2D\u2026";
  }
  async function launch() {
    if (document.getElementById(OVERLAY_ID2)) return;
    var launchButton = document.getElementById(LAUNCH_BUTTON_ID);
    if (launchButton) launchButton.disabled = true;
    var controller = new AbortController();
    var viewer = buildReaderOverlay(null, {
      document,
      title: getPageTitle(document),
      progressText: "\u53D6\u5F97\u6E96\u5099\u4E2D\u2026",
      onClose: function() {
        controller.abort();
        if (launchButton) launchButton.disabled = false;
      }
    });
    document.body.appendChild(viewer.overlay);
    try {
      var parser = new DOMParser();
      var fetched = await fetchAllPages({
        document,
        currentUrl: window.location.href,
        fetchImpl: window.fetch.bind(window),
        parser,
        signal: controller.signal,
        onProgress: function(info) {
          viewer.setProgress(progressText(info), info.phase === "error");
        }
      });
      if (fetched.aborted) return;
      var assigned = classifyAndAssign(fetched.posts);
      viewer.render(assigned, { warnings: fetched.warnings });
      viewer.setProgress(
        "\u672C\u6587 " + assigned.bodyPosts.length + " / \u5B9F\u6CC1 " + assigned.jikkyouPosts.length + (fetched.warnings.length ? " / \u4E00\u90E8\u53D6\u5F97\u5931\u6557" : ""),
        fetched.warnings.length > 0
      );
    } catch (error) {
      console.error("[posfie_reader]", error);
      viewer.setProgress("\u53D6\u5F97\u306B\u5931\u6557\u3057\u307E\u3057\u305F", true);
      viewer.showError("posfie reader \u306E\u521D\u671F\u5316\u306B\u5931\u6557\u3057\u307E\u3057\u305F: " + (error?.message || error));
      if (launchButton) launchButton.disabled = false;
    }
  }
  function injectLaunchButton() {
    if (document.getElementById(LAUNCH_BUTTON_ID)) return;
    var button = document.createElement("button");
    button.id = LAUNCH_BUTTON_ID;
    button.type = "button";
    button.textContent = "\u{1F4D6} \u6574\u5F62\u3057\u3066\u8AAD\u3080";
    button.style.cssText = [
      "position:fixed",
      "right:18px",
      "bottom:18px",
      "z-index:2147483646",
      "padding:10px 16px",
      "border:1px solid #d8c45f",
      "border-radius:8px",
      "background:#ffec99",
      "color:#202124",
      "font-family:system-ui, sans-serif",
      "font-size:14px",
      "font-weight:700",
      "box-shadow:0 2px 8px rgba(0,0,0,0.25)",
      "cursor:pointer"
    ].join(";");
    button.addEventListener("click", function() {
      launch();
    });
    document.body.appendChild(button);
  }
  function main() {
    if (!isPosfieMatomePage(window.location)) return;
    injectLaunchButton();
  }
  main();
})();
