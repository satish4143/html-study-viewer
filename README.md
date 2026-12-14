# HTML Study Viewer (Android)

A native Android wrapper around WebView for browsing local HTML study projects. It uses Android's Storage Access Framework folder picker and serves files from the selected folder under a stable HTTPS origin (`https://study.local/`). This allows classic relative `<script src="...">`, CSS, images, fonts, and Web Storage to work together without granting broad filesystem access.

## Open your study project
1. Install/build the app.
2. Tap **Open folder**.
3. Select the folder that directly contains `index.html` (for the supplied sample, select `sample-project`).
4. Keep the folder permission when Android asks. The app remembers the selection.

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
- The app deliberately disables direct `file://` access and maps only files inside the user-selected folder.
- JavaScript and DOM storage are enabled. Local study progress saved with `localStorage` is retained for the app's WebView origin.
- External HTTP/HTTPS links open outside the viewer. Local links stay inside it.
- The selected folder must contain `index.html` at its top level. Relative paths and nested folders are supported.
