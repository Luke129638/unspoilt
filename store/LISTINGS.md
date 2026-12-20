# Unspoilt: store listings

Copy and paste these into each store. Character limits are noted where a store enforces them.
Pricing on your website: **£3/month subscription** or **£5 for a single month**.

> Only mention Pro and AI filtering in a listing once the payments server is live.
> Until then, list Unspoilt as free (keyword filtering and Bunker mode).

---

## Shared text

**Name:** Unspoilt: Spoiler Blocker for YouTube & TikTok

**Short description** (Chrome limit 132 characters):
> Blur film spoilers in YouTube and TikTok comments. Bunker mode hides every video about a film until you've seen it.

**Full description:**

> Haven't seen it yet? Unspoilt keeps it that way.
>
> Add the films you haven't watched and Unspoilt blurs comments that mention them on YouTube and TikTok: characters, cast, plot talk and hashtags. Tap a blurred comment to read it anyway.
>
> **Bunker mode.** For the films you really can't risk. Bunker mode hides whole videos, Shorts and feed videos about the film and its franchise, covers the player if you open one, and hides every comment underneath.
>
> **Smart word lists.** Add a film and Unspoilt fills in its characters, cast and franchise for you. Edit them any time.
>
> **Private by default.** Keyword filtering runs entirely on your device. Unspoilt never sells or shares your data.
>
> *(Add when Pro launches:)* **Unspoilt Pro: AI filtering.** Pro understands context, so it catches "can't believe he came back" without hiding "loved it, go see it". £3/month, or £5 for a single month.

**Category:** Chrome: *Social & Communication* · Firefox: *Social & Communication* · App Store: *Entertainment* · Google Play: *Entertainment*

**Support email / website:** *(your details)*

---

## Chrome Web Store (also covers Edge Add-ons and Opera)

Upload `dist/unspoilt-chrome-edge-opera.zip`. Edge Add-ons and Opera add-ons accept the same zip.

**Single purpose:**
> Unspoilt hides comments and videos on YouTube and TikTok that mention films the user hasn't seen.

**Permission justifications:**
- `storage`: saves the user's list of films, words to block and settings on their device.
- Host access to `youtube.com` and `tiktok.com`: reads comment text and video titles on those sites so it can blur the ones that mention the user's films. It doesn't run on any other site.
- Host access to `api.anthropic.com`: used only by optional AI filtering, which sends comment text to the AI provider to judge whether it is a spoiler. Not used in keyword mode.

**Data usage disclosure** (Privacy practices tab):
- Collects: **Website content** (comment text), only when AI filtering is switched on. It is used only to judge spoilers.
- Not sold, not used for advertising, not used for creditworthiness.
- Privacy policy URL: host `PRIVACY.md` on your website and paste the link.

**Screenshots:** 1280×800. Use your own or blurred example comments. Don't show film posters, logos or footage you don't own.

---

## Firefox Add-ons (addons.mozilla.org)

Upload `dist/unspoilt-firefox.xpi`. Tick **Firefox for Android** as well as desktop.
The manifest already declares data collection (`websiteContent`), which Mozilla requires.

**Notes to reviewer:**
> Content scripts run only on youtube.com and tiktok.com. Optional AI mode sends comment text to api.anthropic.com. Keyword mode makes no network requests. No remote code. All source is in the package and isn't minified.

---

## Safari (Mac, iPhone, iPad)

Two ways to package it (needs a paid Apple Developer Program membership to publish):
1. **No Mac:** App Store Connect ▸ Users and Access ▸ Xcode Cloud ▸ Safari Web Extension Packager ▸ upload `dist/unspoilt-safari-app-store-connect.zip`.
2. **With a Mac:** run `tools/make-safari.command`, then archive and upload from Xcode.

**App Store subtitle** (30 chars): `Spoiler blocker for videos`
**Keywords** (100 chars): `spoiler,spoilers,blocker,youtube,tiktok,comments,film,movie,filter,hide,safe,trailer`
**App Privacy:** "Data not collected" for keyword mode. If AI mode ships, declare *Other user content*, not linked to identity, used for *App functionality*.

---

## Google Play (Android overlay app)

**Accessibility declaration** (Play Console ▸ App content ▸ Sensitive permissions):
- Is it an accessibility tool? **No**.
- What the service does:
  > Unspoilt reads text displayed in the TikTok and YouTube apps (comments, captions and video titles) to find mentions of films the user has said they haven't seen, and draws covers over that text. In the optional Bunker mode it covers the whole screen while letting the user's own swipes pass through to the app. It doesn't perform any actions or gestures. All processing is on the device; no screen content is stored or transmitted.
- **Prominent disclosure:** shown in the app before the user is sent to Accessibility settings ("How Unspoilt uses accessibility"). Record a short video of this flow for the review form.

**Data safety form:** No data collected or shared (keyword filtering runs on the device).

**Content rating:** complete the questionnaire. No user-generated content or ads.

---

## Your website download page

| Button | Links to |
|---|---|
| Chrome / Edge / Opera / Brave | Chrome Web Store listing |
| Firefox (computer and Android) | Firefox Add-ons listing |
| Safari (Mac, iPhone, iPad) | App Store listing |
| Android app (works inside TikTok & YouTube) | Google Play listing, or a direct APK download |
| Any phone browser (no install) | Your hosted `phone-browser/install.html` |
