# HTML Study Viewer (Android)

A native Android wrapper around WebView for browsing HTML study projects. The updated sample project is bundled in the app and opens by default. Tap **Open folder** to use a different local project; the selected folder is remembered. The app serves project files under a stable HTTPS origin (`https://study.local/`), allowing relative scripts, CSS, images, fonts, and Web Storage without broad filesystem access.

## Open your study project
1. Install/build the app.
2. The bundled sample opens automatically. Use the in-page lesson tabs to switch between Learn, Practice, and More; tap **Focus** to hide the Android and page navigation while reading.
3. To use another project, tap **Open folder**.
4. Select the folder that directly contains `index.html` and keep the folder permission when Android asks. The app remembers the selection; tap **Use sample** to return to the bundled project.

## Build an APK
Every push to `main` and every manually dispatched Android workflow run builds a debug APK with GitHub Actions. Download `app-debug.apk` from the run's **Artifacts** section.

To build locally:
1. Open this `html-study-viewer` folder in Android Studio (recent stable version).
2. Allow Gradle sync and Android SDK installation if prompted (compile SDK 35).
3. Select **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. Android Studio creates the debug APK under `app/build/outputs/apk/debug/app-debug.apk`.
5. Copy that APK to your Android phone and install it. If Android asks, allow installing apps from that file manager.

Minimum Android version: Android 8.0 (API 26).

## Notes
- The app deliberately disables direct `file://` access; custom-project requests are mapped only within the user-selected folder.
- The bundled sample files are read from the repository's `sample-project` directory at build time.
- JavaScript and DOM storage are enabled. Local study progress saved with `localStorage` is retained for the app's WebView origin.
- External HTTP/HTTPS links open outside the viewer. Local links stay inside it.
- The selected folder must contain `index.html` at its top level. Relative paths and nested folders are supported.
