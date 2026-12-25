// Where things live on each site.
// YouTube and TikTok change their page layout from time to time. When the
// filter stops catching something, this is the only file that should need
// updating: add the new selector to the front of the relevant list.
//
//   text     – the element holding a comment's words (this is what gets blurred)
//   context  – where to read the current video's title, which helps the AI judge comments
//   items    – video tiles, Shorts and feed videos (Bunker mode hides these)
//   player   – the main video player, plus where to read its title and description
//              (tile: videos that play inside a tile from the items list, which has its own cover)
self.UNSPOILT_RULES = {
  youtube: {
    match: /(^|\.)youtube\.com$/,
    text: [
      "ytd-comment-view-model #content-text",
      "ytd-comment-renderer #content-text",
      "ytd-comment-thread-renderer #content-text",
      // m.youtube.com (Safari on iPhone)
      "ytm-comment-view-model .yt-core-attributed-string",
      "ytm-comment-renderer .comment-text",
      "ytm-comment-renderer .user-text"
    ],
    context: [
      "ytd-watch-metadata h1",
      "#title h1",
      "ytd-reel-video-renderer[is-active] h2",
      ".slim-video-information-title",
      "title"
    ],
    items: [
      "ytd-rich-item-renderer",
      "ytd-video-renderer",
      "ytd-compact-video-renderer",
      "ytd-grid-video-renderer",
      "ytd-playlist-renderer",
      "ytd-reel-item-renderer",
      "ytm-shorts-lockup-view-model",
      "yt-lockup-view-model",
      "ytd-reel-video-renderer",
      // m.youtube.com (Safari on iPhone)
      "ytm-rich-item-renderer",
      "ytm-video-with-context-renderer",
      "ytm-compact-video-renderer",
      "ytm-reel-item-renderer",
      "ytm-media-item"
    ],
    player: {
      box: ["ytd-watch-flexy #movie_player", "#movie_player", "#player-container-id", "#player"],
      about: ["ytd-watch-metadata", "#above-the-fold", "ytm-slim-video-metadata-section-renderer", "ytm-slim-video-information-renderer",
        "ytd-reel-video-renderer[is-active] h2"], // Shorts
      tile: "ytd-reel-video-renderer"
    }
  },
  tiktok: {
    match: /(^|\.)tiktok\.com$/,
    text: [
      '[data-e2e="comment-level-1"]',
      '[data-e2e="comment-level-2"]',
      '[class*="CommentText"]',
      '[class*="PCommentText"]'
    ],
    context: [
      '[data-e2e="browse-video-desc"]',
      '[data-e2e="video-desc"]',
      "title"
    ],
    items: [
      '[data-e2e="recommend-list-item-container"]',
      '[data-e2e="user-post-item"]',
      '[data-e2e="search_top-item"]',
      '[data-e2e="search-card-item"]',
      '[data-e2e="explore-item"]',
      "article"
    ],
    player: {
      box: ['[data-e2e="browse-video"]', '[class*="DivVideoContainer"]'],
      about: ['[data-e2e="browse-video-desc"]', '[data-e2e="video-desc"]']
    }
  }
};
