import {
  buildReaderOverlay,
  classifyAndAssign,
  fetchAllPages,
  getPageTitle,
  isPosfieMatomePage,
} from "./core.js";

var LAUNCH_BUTTON_ID = "pfr-launch";
var OVERLAY_ID = "pfr-overlay";

function progressText(info) {
  if (info.phase === "error") {
    return info.page + " / " + info.totalPages + " ページ取得失敗";
  }
  if (info.phase === "done") {
    return info.page + " / " + info.totalPages + " ページ取得済み";
  }
  return info.page + " / " + info.totalPages + " ページ取得中…";
}

// posfie まとめページ上で本文/実況ビューアを起動する。
async function launch() {
  if (document.getElementById(OVERLAY_ID)) return;

  var launchButton = document.getElementById(LAUNCH_BUTTON_ID);
  if (launchButton) launchButton.disabled = true;

  var controller = new AbortController();
  var viewer = buildReaderOverlay(null, {
    document,
    title: getPageTitle(document),
    progressText: "取得準備中…",
    onClose: function () {
      controller.abort();
      if (launchButton) launchButton.disabled = false;
    },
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
      onProgress: function (info) {
        viewer.setProgress(progressText(info), info.phase === "error");
      },
    });

    if (fetched.aborted) return;

    var assigned = classifyAndAssign(fetched.posts);
    viewer.render(assigned, { warnings: fetched.warnings });
    viewer.setProgress(
      "本文 " +
        assigned.bodyPosts.length +
        " / 実況 " +
        assigned.jikkyouPosts.length +
        (fetched.warnings.length ? " / 一部取得失敗" : ""),
      fetched.warnings.length > 0
    );
  } catch (error) {
    console.error("[posfie_reader]", error);
    viewer.setProgress("取得に失敗しました", true);
    viewer.showError("posfie reader の初期化に失敗しました: " + (error?.message || error));
    if (launchButton) launchButton.disabled = false;
  }
}

// まとめページに「整形して読む」浮動ボタンを設置する（クリックまで通信は発生しない）。
function injectLaunchButton() {
  if (document.getElementById(LAUNCH_BUTTON_ID)) return;

  var button = document.createElement("button");
  button.id = LAUNCH_BUTTON_ID;
  button.type = "button";
  button.textContent = "📖 整形して読む";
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
    "cursor:pointer",
  ].join(";");

  button.addEventListener("click", function () {
    launch();
  });

  document.body.appendChild(button);
}

function main() {
  if (!isPosfieMatomePage(window.location)) return;
  injectLaunchButton();
}

main();
