# Unspoilt (prototype v0.3)

A Chrome, Edge and Safari extension that blurs film spoilers in YouTube and TikTok comments.

## Install in Safari
See `SAFARI-SETUP.md` next to this folder.

## Install in Chrome or Edge (developer mode)
1. Unzip this folder.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the `unspoilt` folder.
5. Pin the extension and click its icon to set it up.

## Set up
- **Films I haven't seen:** add a title and it fills in related words for you: characters, cast
  and places from the built-in lists (Marvel, Star Wars, DC, Harry Potter, Lord of the Rings, Dune)
  or, if you've added an API key, from Claude. Click **Edit** on any film to change its words.
- **AI mode:** paste an Anthropic API key (console.anthropic.com). Comments are sent in batches
  of up to 25 with the video title, and Claude decides which would spoil a film on your list.
  Without a key, or if a check fails, the extension falls back to keywords.
- **Keywords mode:** free and works offline, but blunt. It hides any comment that mentions the
  film's title or one of your words.
- **Strict / Balanced:** whether vague hints and "no spoilers but..." teasers are hidden too.
- **Blur until checked:** comments stay blurred for the second or two before the AI clears them.

- **Bunker mode:** for when you want to see nothing at all about a film. It also uses broader
  franchise words (Marvel, MCU, Star Wars...) and:
  - covers whole video tiles, Shorts and TikTok feed videos about the film or franchise (and pauses them)
  - covers the player when you open a related video
  - hides every comment under a related video

Comments are leak-proof: each one stays invisible until it has been checked (usually within one frame),
so a spoiler is never on screen even for a moment. Hidden comments show a glowing "Spoiler hidden — show"
button. Click it, or the blurred text, to read the comment.

## Updating from v0.1
Replace the old `unspoilt` folder with this one, then click the reload arrow on the extension in
`chrome://extensions`. Your saved films are upgraded to the fuller word lists automatically.

## When it stops working
YouTube and TikTok change their page layouts. All the "where are the comments" selectors are in
`rules.js`. Add the new selector to the front of the list; nothing else needs changing. Your AI
agent idea fits here: it can watch for breakage and propose changes to this one file.

## Known limits
- Only works on the websites (desktop, or Safari on iPhone once it's ported), not inside the apps.
- Without Bunker mode only comments are filtered. Bunker mode judges videos by their title, description
  and hashtags; it can't see text inside thumbnails or the video itself.
- The TikTok selectors, and the YouTube ones for video tiles, couldn't be tested on the live sites and may need adjusting.
- Your API key is stored in the browser and sent straight to Anthropic. That's fine for testing.
  A public version should send requests through your own server, so users don't need a key and
  you control costs.

## Files
| File | What it does |
|---|---|
| `manifest.json` | Extension setup and permissions |
| `rules.js` | Where comments live on each site (update this when sites change) |
| `defaults.js` | Default settings and keyword matching |
| `content.js` | Runs on the page: finds comments, blurs spoilers |
| `background.js` | Sends comments to Claude and reads the verdicts |
| `popup.html/js/css` | The settings panel |
