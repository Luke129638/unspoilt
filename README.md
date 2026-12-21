# Unspoilt

Hides film spoilers on YouTube and TikTok, with a version for every device.

| Version | Reaches | Folder | Package to upload |
|---|---|---|---|
| Chrome extension | Chrome, Edge, Opera, Brave on computers, plus Android browsers that use Chrome extensions | `extension/` | `dist/unspoilt-chrome-edge-opera.zip` |
| Firefox add-on | Firefox on computers and Android | `extension/` | `dist/unspoilt-firefox.xpi` |
| Safari extension | Mac, iPhone, iPad | `extension/` | `dist/unspoilt-safari-app-store-connect.zip` |
| Android overlay app | Inside the real TikTok and YouTube apps | `android/` | APK built by GitHub Actions |
| Phone browser, no install | Any phone browser, including iPhone Safari and Android Chrome | `web-version/` | `dist/phone-browser/install.html` |

**Where each one shines:** the Android app is the only way to cover spoilers *inside* the
TikTok and YouTube apps (Bunker mode is its headline). The browser extension has the most
precise filter: comments stay invisible until checked, so nothing leaks. On iPhone, only Safari
can be covered; Apple doesn't allow covering other apps. See `store/LISTINGS.md` for wording.

All three browser stores use the **same extension code**. The phone-browser version is built
from it too, so a fix in `extension/` reaches all of them.

## Building

- **Everything at once, in the cloud:** push to GitHub. The workflow in
  `.github/workflows/build.yml` builds the Android APK and every browser package, and you
  download them from the Actions tab.
- **Browser packages on a computer:** `bash tools/build_all.sh` (needs Python 3, Node.js, zip).
- **Safari on a Mac:** `bash tools/make-safari.command com.yourname.unspoilt`.

## Selling it

Store text, permission explanations and the Google Play accessibility declaration are in
`store/LISTINGS.md`. A draft privacy policy is in `store/PRIVACY.md`.

Pricing plan: **£3/month** subscription, or **£5 for a single month**.

### Still to build before charging
1. **Accounts + payments server.** Sign-up, Stripe for the £3/£5 plans, and AI filtering
   through your own Anthropic key so customers never need one. Until this exists, ship the
   free tier (keywords + Bunker mode).
2. **Sales website.** Landing page, pricing, the download buttons above, and the privacy policy.
3. **Store accounts.** Chrome Web Store developer account, Firefox Add-ons (free),
   Apple Developer Program (for Safari), Google Play Console (for Android).

## Tested
- Extension: 67 automated checks on mock YouTube/TikTok pages, run as Chrome, Safari and Firefox,
  including the leak-proof guard (no comment visible before it's checked). In `tests/`; GitHub runs them on every push.
- Phone-browser version: 11 checks, including pages with no extension APIs.
- Android: built by GitHub with the real Android tools on every push; 9 unit tests on the matching rules.
- Firefox package: passes Mozilla's add-on linter with no warnings.
- **Not yet tested on the live sites or on a real phone.** The selectors in `extension/rules.js`
  for mobile YouTube, TikTok and video tiles are the most likely to need adjusting.
