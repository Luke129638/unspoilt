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

  // Spoilers that never name the film, under a video about it
  const pages = { "/api/recommend/item_list/": { itemList: [{ id: "77", desc: "Starfall trailer", video: {} }, { id: "88", desc: "cat", video: {} }] },
    "/api/comment/list/?aweme_id=77": { comments: [{ cid: "1", text: "he dies at the end" }, { cid: "2", text: "what song is this" }, { cid: "3", text: "", image_list: [{}] }] },
    "/api/comment/list/?aweme_id=88": { comments: [{ cid: "1", text: "my cat dies when I leave" }] } };
  w = page("https://www.tiktok.com/", {}, {});
  const get = async (win, u) => JSON.parse(win.__unspoiltFilterText(JSON.stringify(pages[u]), "https://www.tiktok.com" + u));
  await get(w, "/api/recommend/item_list/");
  j = await get(w, "/api/comment/list/?aweme_id=77");
  check("unnamed spoiler hidden under a video about the film", j.comments[0].text === "Spoiler hidden by Unspoilt");
  check("harmless comment under that video still shows", j.comments[1].text === "what song is this");
  check("picture comment under that video hidden", j.comments[2].image_list === null);
  check("the same words under a cat video are left alone", /my cat/.test((await get(w, "/api/comment/list/?aweme_id=88")).comments[0].text));
  w = page("https://www.tiktok.com/", { bunker: true }, {});
  w.__unspoiltFilterText(JSON.stringify({ itemList: pages["/api/recommend/item_list/"].itemList }), "x");
  check("Bunker mode hides every comment under a film video", (await get(w, "/api/comment/list/?aweme_id=77")).comments.every((c) => c.text === "Spoiler hidden by Unspoilt"));
  w = page("https://www.tiktok.com/", {}, {});
  j = JSON.parse(w.__unspoiltFilterText(JSON.stringify({ itemList: [{ id: "5", desc: "omg", video: {}, stickersOnItem: [{ stickerText: ["Starfall 2 ending explained"] }] }, { id: "6", desc: "ok", video: {} }], sug_list: [{ content: "starfall who dies" }, { content: "cats" }] }), "x"));
  check("spoiler written on the video itself is caught", j.itemList.length === 1 && j.itemList[0].id === "6");
  check("spoiler search suggestion removed", j.sug_list.length === 1);
  w = page("https://www.tiktok.com/", {}, {});
  const ssr = { x: { itemInfo: { itemStruct: { id: "9", desc: "Starfall 2 new look", video: {} } } }, pad: "x".repeat(600) };
  check("the first video, built into the page, is checked too", w.eval("JSON.parse(" + JSON.stringify(JSON.stringify(ssr)) + ").x.itemInfo.itemStruct.desc") === "Spoiler hidden by Unspoilt");
  w = page("https://www.youtube.com/watch?v=abc123", {}, {});
  w.__unspoiltFilterText(JSON.stringify({ videoDetails: { videoId: "abc123", title: "Starfall 2 review" } }), "https://www.youtube.com/youtubei/v1/player");
  j = JSON.parse(w.__unspoiltFilterText(JSON.stringify({ a: [{ commentEntityPayload: { properties: { content: { content: "cannot believe he survived" } } } }, { commentEntityPayload: { properties: { content: { content: "nice review" } } } }] }), "https://www.youtube.com/youtubei/v1/next"));
  check("YouTube: unnamed spoiler hidden under a video about the film", j.a[0].commentEntityPayload.properties.content.content === "Spoiler hidden by Unspoilt" && j.a[1].commentEntityPayload.properties.content.content === "nice review");
  j = JSON.parse(w.__unspoiltFilterText(JSON.stringify({ a: [{ liveChatTextMessageRenderer: { message: { runs: [{ text: "c4ptain v3y!" }] } } }] }), "https://www.youtube.com/youtubei/v1/live_chat/get_live_chat"));
  check("YouTube live chat is checked", j.a[0].liveChatTextMessageRenderer.message.runs[0].text === "Spoiler hidden by Unspoilt");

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
