# Unspoilt for Android (overlay app)

Covers spoilers **inside the real TikTok and YouTube apps**. It uses Android's accessibility
permission to read the text on screen (on the phone only) and draw covers over anything that
mentions a film on your list.

- **Normal mode:** covers individual comments, captions and titles. Tap a cover to read it.
- **Bunker mode:** covers the whole screen for any video about the film or its franchise and
  mutes it. Swipe up or down to skip, as normal; your swipes pass straight through the cover.

## Building the app file (APK)

You don't need a computer. GitHub builds it for free:

1. Put this whole project in a GitHub repository. (Claude can push it for you if you connect GitHub.)
2. Open the repository's **Actions** tab. The **Build Unspoilt** workflow runs automatically on
   every push, or tap **Run workflow**.
3. When it finishes (about 5 minutes), open the run and download **unspoilt-android-apk**.
   It's a zip with `app-debug.apk` inside.

With Android Studio on a computer you can instead open the `android` folder and press Run.

## Installing it on your phone

1. Open `app-debug.apk` (your Files app can open the zip). Allow installing from that app if asked.
2. Open **Unspoilt** and tap **Turn on**. Read the explanation, then tap **Agree and continue**.
3. In Accessibility settings, tap **Unspoilt** (it may be under *Downloaded apps* or
   *Installed apps*) and switch it on.
4. **If Android says "Restricted setting":** this happens for apps installed outside Google Play.
   Go back to Unspoilt, tap **Open app info**, tap ⋮ (top right) ▸ **Allow restricted settings**,
   then repeat step 3.
5. Open TikTok or YouTube.

## Before selling it

- **Signing:** the debug APK is for testing. For Google Play or a download on your website,
  create a release key (keep it safe forever; losing it means you can't update the app) and
  add release signing to the workflow using GitHub Secrets.
- **Google Play review:** apps that use accessibility without being accessibility tools need
  the declaration form, a prominent disclosure (already in the app) and a video of it.
  The text to use is in `store/LISTINGS.md`. Approval isn't guaranteed. If Google refuses,
  you can still offer the APK as a direct download on your website.
- **Layouts:** TikTok and YouTube change their apps often. The app reads visible text rather
  than specific screen IDs, so it should survive most updates, but test after big app updates.

## Code

| File | What it does |
|---|---|
| `SpoilerShieldService.java` | Reads the screen in TikTok/YouTube, draws and moves covers, Bunker mode |
| `SpoilerMatcher.java` | Word lists and matching (same rules as the browser extension) |
| `MainActivity.java` | Settings screen, permission explanation, film list |
| `Prefs.java` | Saved settings |
| `res/xml/accessibility_config.xml` | What the accessibility service is allowed to do |
