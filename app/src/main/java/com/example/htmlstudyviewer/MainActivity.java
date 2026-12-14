package com.example.htmlstudyviewer;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.documentfile.provider.DocumentFile;

import java.io.InputStream;
import java.net.URLConnection;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends AppCompatActivity {
    private static final int PICK_FOLDER = 4102;
    private static final String PREFS = "viewer_prefs";
    private static final String TREE_URI = "tree_uri";
    private static final String USE_CUSTOM_FOLDER = "use_custom_folder";
    private static final String HOST = "https://study.local/";

    private WebView webView;
    private LinearLayout welcome;
    private LinearLayout appBar;
    private LinearLayout readingControls;
    private FrameLayout webContainer;
    private TextView status;
    private TextView zoomLabel;
    private ProgressBar progress;
    private Button focusButton;
    private Button projectButton;
    private Button exitFocusButton;
    private Uri treeUri;
    private int textZoom;
    private boolean useCustomFolder;
    private boolean focusMode;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        textZoom = getPreferences(MODE_PRIVATE).getInt("text_zoom", 100);
        useCustomFolder = getPreferences(MODE_PRIVATE).getBoolean(USE_CUSTOM_FOLDER, false);
        buildShell();
        configureWebView();
        String saved = getPreferences(MODE_PRIVATE).getString(TREE_URI, null);
        if (useCustomFolder && saved != null) {
            try {
                treeUri = Uri.parse(saved);
                getContentResolver().takePersistableUriPermission(treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                if (findIndex() != null) loadStudyPage();
                else {
                    Toast.makeText(this, "The saved folder has no index.html. Showing the built-in study project.", Toast.LENGTH_LONG).show();
                    useBundledProject();
                }
            } catch (Exception e) {
                Toast.makeText(this, "Could not reopen the saved folder. Showing the built-in study project.", Toast.LENGTH_LONG).show();
                useBundledProject();
            }
        } else {
            useCustomFolder = false;
            loadStudyPage();
        }
    }

    private void buildShell() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(13, 22, 34));

        appBar = new LinearLayout(this);
        appBar.setGravity(Gravity.CENTER_VERTICAL);
        appBar.setPadding(dp(16), dp(6), dp(8), dp(6));
        appBar.setBackgroundColor(Color.rgb(23, 40, 63));
        TextView brand = new TextView(this);
        brand.setText("▣  HTML Study Viewer"); brand.setTextColor(Color.WHITE);
        brand.setTextSize(18); brand.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        appBar.addView(brand, new LinearLayout.LayoutParams(0, -2, 1));
        focusButton = new Button(this); focusButton.setText("Focus");
        focusButton.setOnClickListener(v -> setFocusMode(true));
        focusButton.setVisibility(View.GONE);
        appBar.addView(focusButton);
        projectButton = new Button(this); projectButton.setText("Open folder");
        projectButton.setTextSize(12); projectButton.setOnClickListener(v -> showProjectOptions());
        appBar.addView(projectButton);
        root.addView(appBar);

        status = new TextView(this); status.setTextColor(Color.rgb(190,205,222));
        status.setTextSize(12); status.setPadding(dp(16), dp(7), dp(16), dp(7));
        status.setBackgroundColor(Color.rgb(18,30,46));
        root.addView(status);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true); progress.setVisibility(View.GONE);
        root.addView(progress, new LinearLayout.LayoutParams(-1, dp(3)));

        webView = new WebView(this);
        webContainer = new FrameLayout(this);
        webContainer.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        webContainer.setVisibility(View.GONE);
        exitFocusButton = new Button(this);
        exitFocusButton.setText("Exit focus");
        exitFocusButton.setContentDescription("Exit focused reading mode");
        exitFocusButton.setVisibility(View.GONE);
        exitFocusButton.setOnClickListener(v -> setFocusMode(false));
        FrameLayout.LayoutParams exitParams = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        exitParams.setMargins(0, dp(8), dp(8), 0);
        webContainer.addView(exitFocusButton, exitParams);
        root.addView(webContainer, new LinearLayout.LayoutParams(-1, 0, 1));
        readingControls = new LinearLayout(this);
        readingControls.setGravity(Gravity.CENTER_VERTICAL);
        readingControls.setPadding(dp(12), dp(4), dp(12), dp(4));
        readingControls.setBackgroundColor(Color.rgb(23, 40, 63));
        TextView readingLabel = new TextView(this);
        readingLabel.setText("Reading size");
        readingLabel.setTextColor(Color.WHITE);
        readingLabel.setTextSize(14);
        readingControls.addView(readingLabel, new LinearLayout.LayoutParams(0, -2, 1));
        Button zoomOut = new Button(this);
        zoomOut.setText("A−");
        zoomOut.setContentDescription("Decrease reading text size");
        zoomOut.setOnClickListener(v -> changeTextZoom(-10));
        readingControls.addView(zoomOut);
        zoomLabel = new TextView(this);
        zoomLabel.setTextColor(Color.WHITE);
        zoomLabel.setTextSize(13);
        zoomLabel.setGravity(Gravity.CENTER);
        zoomLabel.setMinWidth(dp(56));
        readingControls.addView(zoomLabel);
        Button zoomIn = new Button(this);
        zoomIn.setText("A+");
        zoomIn.setContentDescription("Increase reading text size");
        zoomIn.setOnClickListener(v -> changeTextZoom(10));
        readingControls.addView(zoomIn);
        updateZoomLabel();
        readingControls.setVisibility(View.GONE);
        root.addView(readingControls, new LinearLayout.LayoutParams(-1, -2));
        welcome = buildWelcome();
        root.addView(welcome, new LinearLayout.LayoutParams(-1, 0, 1));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            view.setPadding(0, systemBars.top, 0, systemBars.bottom);
            return insets;
        });
        setContentView(root);
        ViewCompat.requestApplyInsets(root);
    }

    private LinearLayout buildWelcome() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL); box.setGravity(Gravity.CENTER);
        box.setPadding(dp(28), dp(24), dp(28), dp(24));
        TextView icon = new TextView(this); icon.setText("📚"); icon.setTextSize(48);
        icon.setGravity(Gravity.CENTER); box.addView(icon);
        TextView title = new TextView(this); title.setText("Your offline study space");
        title.setTextColor(Color.WHITE); title.setTextSize(23); title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER); title.setPadding(0, dp(12), 0, dp(8)); box.addView(title);
        TextView desc = new TextView(this);
        desc.setText("Choose the folder containing index.html and its JavaScript, CSS and image files. The viewer keeps the folder together so linked files can load correctly.");
        desc.setTextColor(Color.rgb(184,198,216)); desc.setTextSize(15); desc.setGravity(Gravity.CENTER);
        box.addView(desc);
        Button pick = new Button(this); pick.setText("Choose study folder");
        pick.setOnClickListener(v -> chooseFolder());
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(-1, -2); bp.topMargin = dp(24); box.addView(pick, bp);
        TextView hint = new TextView(this); hint.setText("Tip: select the folder that directly contains index.html");
        hint.setTextColor(Color.rgb(130,150,174)); hint.setTextSize(12); hint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hp = new LinearLayout.LayoutParams(-1, -2); hp.topMargin = dp(12); box.addView(hint, hp);
        return box;
    }

    private void configureWebView() {
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadsImagesAutomatically(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setDefaultTextEncodingName("UTF-8");
        s.setTextZoom(textZoom);
        CookieManager.getInstance().setAcceptCookie(true);
        webView.setBackgroundColor(Color.rgb(15,20,25));
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                // Keep local study navigation in this WebView. External links are opened by Android.
                if ("study.local".equals(u.getHost())) return false;
                if ("http".equals(u.getScheme()) || "https".equals(u.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                    return true;
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return interceptLocal(request.getUrl());
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                progress.setVisibility(focusMode ? View.GONE : View.VISIBLE);
            }
            @Override public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                focusButton.setVisibility(View.VISIBLE);
                projectButton.setText(useCustomFolder ? "Project" : "Open folder");
                status.setText(useCustomFolder
                        ? "STUDY MODE  •  Local project loaded"
                        : "STUDY MODE  •  Updated built-in study project");
                if (focusMode) applyWebFocusMode(true);
            }
        });
    }

    private WebResourceResponse interceptLocal(Uri url) {
        if (!"study.local".equals(url.getHost())) return null;
        String path = url.getPath();
        if (path == null || path.equals("/")) path = "/index.html";
        if (!useCustomFolder) return bundledResource(path);
        if (treeUri == null) return notFound();
        String[] parts = path.replaceFirst("^/", "").split("/");
        DocumentFile current = DocumentFile.fromTreeUri(this, treeUri);
        try {
            for (String raw : parts) {
                String part = Uri.decode(raw);
                if (part.isEmpty() || part.equals(".")) continue;
                if (part.equals("..") || part.contains("\\")) return notFound();
                if (current == null || !current.isDirectory()) return notFound();
                current = current.findFile(part);
                if (current == null) return notFound();
            }
            if (current == null || !current.isFile()) return notFound();
            InputStream in = getContentResolver().openInputStream(current.getUri());
            if (in == null) return notFound();
            return resourceResponse(in, current.getName());
        } catch (Exception e) { return notFound(); }
    }

    private WebResourceResponse bundledResource(String path) {
        String assetPath = path.replaceFirst("^/", "");
        for (String part : assetPath.split("/")) {
            if (part.equals("..") || part.contains("\\")) return notFound();
        }
        try {
            return resourceResponse(getAssets().open(assetPath), assetPath);
        } catch (Exception e) { return notFound(); }
    }

    private WebResourceResponse resourceResponse(InputStream in, String fileName) {
        String name = fileName == null ? "" : fileName.toLowerCase();
        String mime = URLConnection.guessContentTypeFromName(name);
        if (name.endsWith(".js")) mime = "application/javascript";
        else if (name.endsWith(".css")) mime = "text/css";
        else if (name.endsWith(".html") || name.endsWith(".htm")) mime = "text/html";
        else if (name.endsWith(".json")) mime = "application/json";
        else if (name.endsWith(".svg")) mime = "image/svg+xml";
        else if (name.endsWith(".woff2")) mime = "font/woff2";
        else if (name.endsWith(".woff")) mime = "font/woff";
        else if (name.endsWith(".ttf")) mime = "font/ttf";
        if (mime == null) mime = "application/octet-stream";
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");
        return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, in);
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.singletonMap("Cache-Control", "no-store"), null);
    }

    @Nullable private DocumentFile findIndex() {
        if (treeUri == null) return null;
        DocumentFile root = DocumentFile.fromTreeUri(this, treeUri);
        return root == null ? null : root.findFile("index.html");
    }

    private void chooseFolder() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(intent, PICK_FOLDER);
    }

    private void showProjectOptions() {
        if (!useCustomFolder) {
            chooseFolder();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Study project")
                .setItems(new String[] { "Use built-in sample", "Open another folder" },
                        (dialog, which) -> {
                            if (which == 0) useBundledProject();
                            else chooseFolder();
                        })
                .show();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FOLDER || resultCode != Activity.RESULT_OK || data == null || data.getData() == null) return;
        Uri picked = data.getData();
        try {
            int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getContentResolver().takePersistableUriPermission(picked, flags);
            treeUri = picked;
            useCustomFolder = true;
            getPreferences(MODE_PRIVATE).edit()
                    .putString(TREE_URI, picked.toString())
                    .putBoolean(USE_CUSTOM_FOLDER, true)
                    .apply();
            if (findIndex() == null) {
                Toast.makeText(this, "No index.html found in that folder. Choose the project folder itself.", Toast.LENGTH_LONG).show();
                showWelcome(); return;
            }
            loadStudyPage();
        } catch (Exception e) {
            Toast.makeText(this, "Could not open that folder: " + e.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void loadStudyPage() {
        welcome.setVisibility(View.GONE);
        webContainer.setVisibility(View.VISIBLE);
        webView.setVisibility(View.VISIBLE);
        readingControls.setVisibility(focusMode ? View.GONE : View.VISIBLE);
        focusButton.setVisibility(View.GONE);
        String label = "Updated built-in study project";
        if (useCustomFolder) {
            DocumentFile root = DocumentFile.fromTreeUri(this, treeUri);
            label = root != null ? root.getName() : "Study project";
        }
        status.setText("LOADING  •  " + label);
        webView.loadUrl(HOST + "index.html");
    }

    private void useBundledProject() {
        useCustomFolder = false;
        getPreferences(MODE_PRIVATE).edit().putBoolean(USE_CUSTOM_FOLDER, false).apply();
        loadStudyPage();
    }

    private void setFocusMode(boolean enabled) {
        if (webView.getVisibility() != View.VISIBLE) return;
        focusMode = enabled;
        appBar.setVisibility(enabled ? View.GONE : View.VISIBLE);
        status.setVisibility(enabled ? View.GONE : View.VISIBLE);
        progress.setVisibility(View.GONE);
        readingControls.setVisibility(enabled ? View.GONE : View.VISIBLE);
        exitFocusButton.setVisibility(enabled ? View.VISIBLE : View.GONE);
        if (enabled) getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        applyWebFocusMode(enabled);
    }

    private void applyWebFocusMode(boolean enabled) {
        String css = "body.native-focus-mode>header,body.native-focus-mode>nav," +
                "body.native-focus-mode .ln-sub,body.native-focus-mode .ln-notes{display:none!important}" +
                "body.native-focus-mode main{padding-top:8px!important}" +
                "body.native-focus-lesson #tab-learn>:not(.ln-head):not(.ln-player){display:none!important}";
        String script = "(function(){var s=document.getElementById('android-focus-style');" +
                "if(!s){s=document.createElement('style');s.id='android-focus-style';document.head.appendChild(s);}" +
                "s.textContent=" + org.json.JSONObject.quote(css) + ";" +
                "document.body.classList.toggle('native-focus-mode'," + enabled + ");" +
                "var lesson=!!document.querySelector('#tab-learn.active .ln-head')&&!!document.querySelector('#tab-learn.active .ln-player');" +
                "document.body.classList.toggle('native-focus-lesson'," + (enabled ? "lesson" : "false") + ");" +
                "if(" + enabled + "&&window.hub&&window.hub.closeMenu)window.hub.closeMenu();" +
                "})();";
        webView.evaluateJavascript(script, null);
    }

    private void showWelcome() {
        if (focusMode) setFocusMode(false);
        webContainer.setVisibility(View.GONE);
        webView.setVisibility(View.GONE);
        welcome.setVisibility(View.VISIBLE);
        readingControls.setVisibility(View.GONE);
        focusButton.setVisibility(View.GONE);
        status.setText("READY  •  Choose a local study folder");
    }

    private void changeTextZoom(int delta) {
        textZoom = Math.max(80, Math.min(160, textZoom + delta));
        webView.getSettings().setTextZoom(textZoom);
        getPreferences(MODE_PRIVATE).edit().putInt("text_zoom", textZoom).apply();
        updateZoomLabel();
    }

    private void updateZoomLabel() {
        if (zoomLabel != null) zoomLabel.setText(textZoom + "%");
    }

    @Override public void onBackPressed() {
        if (focusMode) setFocusMode(false);
        else if (webView.getVisibility() == View.VISIBLE && webView.canGoBack()) webView.goBack();
        else if (webView.getVisibility() == View.VISIBLE) showWelcome();
        else super.onBackPressed();
    }
    private int dp(int v) { return (int)(v * getResources().getDisplayMetrics().density + 0.5f); }
}
