// Runs the Unspoilt browser's page script against made-up YouTube and TikTok data.
const fs = require("fs"), path = require("path"), { JSDOM } = require("jsdom");
const code = fs.readFileSync(path.join(__dirname, "../desktop/unspoilt-page.js"), "utf8");
let fails = 0; const check = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const films = [{ title: "Starfall 2", keywords: ["Captain Vey"], franchise: ["Starfall"] }];
function page(url, settings, reply, html) {
  const dom = new JSDOM(html || "<head></head><body></body>", { url, runScripts: "outside-only" });
  const w = dom.window;
  w.Response = Response;
  w.fetch = async () => new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
  w.__UNSPOILT_APP__ = Object.assign({ enabled: true, bunker: false, unlocked: true, watchlist: films }, settings);
  w.eval(code);
  return w;
}
(async () => {
  const tt = { comments: [{ cid: "1", text: "Captain Vey does WHAT", reply_comment: [{ cid: "3", text: "captain vey again" }] }, { cid: "2", text: "nice edit" }] };
  let w = page("https://www.tiktok.com/", {}, tt);
  let j = await (await w.fetch("https://www.tiktok.com/api/comment/list/?a=1")).json();
  check("TikTok spoiler comment never reaches the page", j.comments[0].text === "Spoiler hidden by Unspoilt");
  check("TikTok spoiler reply hidden", j.comments[0].reply_comment[0].text === "Spoiler hidden by Unspoilt");
  check("TikTok clean comment untouched", j.comments[1].text === "nice edit");
  check("settings aren't left on the page", w.__UNSPOILT_APP__ === undefined);
  j = await (await w.fetch("https://example.com/other")).json();
  check("other requests are left alone", j.comments[0].text === "Captain Vey does WHAT");

  const feed = { itemList: [{ id: "1", desc: "starfall fan edit", video: {} }, { id: "2", desc: "cat video", video: {} }, { id: "3", desc: "wow", video: {}, challenges: [{ title: "starfall2" }] }], hasMore: true };
  j = await (await page("https://www.tiktok.com/", { bunker: true }, feed).fetch("https://www.tiktok.com/api/recommend/item_list/")).json();
  check("Bunker mode removes film videos from the TikTok feed", j.itemList.length === 1 && j.itemList[0].id === "2" && j.hasMore === true);
  j = await (await page("https://www.tiktok.com/", {}, feed).fetch("https://www.tiktok.com/api/recommend/item_list/")).json();
  check("Filter mode keeps the video but hides its caption", j.itemList.length === 3 && j.itemList[2].desc === "Spoiler hidden by Unspoilt" && j.itemList[1].desc === "cat video");
  j = await (await page("https://www.tiktok.com/", { bunker: true }, { data: [{ type: 1, item: feed.itemList[0] }, { type: 1, item: feed.itemList[1] }] }).fetch("https://www.tiktok.com/api/search/general/full/")).json();
  check("Bunker mode removes film videos from TikTok search", j.data.length === 1);

  const yt = { frameworkUpdates: { entityBatchUpdate: { mutations: [
    { payload: { commentEntityPayload: { properties: { commentId: "a", content: { content: "Starfall 2 ending explained", styleRuns: [{}] } } } } },
    { payload: { commentEntityPayload: { properties: { commentId: "b", content: { content: "first" } } } } }] } } };
  j = await (await page("https://m.youtube.com/watch?v=1", {}, yt).fetch("https://m.youtube.com/youtubei/v1/next?x")).json();
  const m = j.frameworkUpdates.entityBatchUpdate.mutations.map((x) => x.payload.commentEntityPayload.properties.content.content);
  check("YouTube spoiler comment hidden, clean one kept", m[0] === "Spoiler hidden by Unspoilt" && m[1] === "first");

  j = await (await page("https://www.tiktok.com/", { unlocked: false }, tt).fetch("https://www.tiktok.com/api/comment/list/")).json();
  check("without a plan nothing is filtered", j.comments[0].text === "Captain Vey does WHAT");
  w = page("https://www.tiktok.com/", {}, tt);
  check("broken data is passed through", w.__unspoiltFilterText("{oops") === "{oops");

  w = page("https://www.tiktok.com/", {}, {}, '<head></head><body><p data-e2e="comment-level-1">captain vey!!</p><p data-e2e="comment-level-1">lovely</p></body>');
  await sleep(150);
  const c = w.document.querySelectorAll("p");
  check("on-page check still catches a spoiler already in the page", c[0].classList.contains("unspoilt-hidden") && c[1].hasAttribute("data-unspoilt-clear"));
  const rep = w.__unspoiltReport();
  check("report has counts but no comment text", /"comments"/.test(rep) && !/lovely|vey/i.test(rep));
  console.log(fails ? fails + " FAILED" : "All app browser checks passed"); process.exit(fails ? 1 : 0);
})();
