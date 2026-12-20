package com.circlenote.standalone;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.ServerPath;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    UiUpdates updates;
    private long uiRevision;
    private boolean recovering;
    private final Handler launchTimer = new Handler(Looper.getMainLooper());
    private final Runnable recover = () -> {
        recovering = true;
        updates.recover(uiRevision);
        recreate();
    };

    @Override protected void load() {
        updates = new UiUpdates(this);
        uiRevision = updates.launch();
        if (uiRevision > 0) {
            bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH,
                updates.directory(uiRevision).getPath()));
            launchTimer.postDelayed(recover, 30000);
        }
        super.load();
    }

    void interfaceReady() {
        if (recovering) return;
        launchTimer.removeCallbacks(recover);
        updates.ready(uiRevision);
    }

    @Override public void onResume() {
        super.onResume();
        TrustedDeviceService.resumeIfEnabled(this);
    }

    @Override public void onDestroy() {
        launchTimer.removeCallbacks(recover);
        super.onDestroy();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(UiUpdatesPlugin.class);
        registerPlugin(ProjectPagesPlugin.class);
        registerPlugin(CloudAsrPlugin.class);
        registerPlugin(HermesPlugin.class);
        registerPlugin(RemoteChatPlugin.class);
        registerPlugin(LocalNotebookPlugin.class);
        registerPlugin(NotebookSyncPlugin.class);
        registerPlugin(PhoneBridgePlugin.class);
        registerPlugin(JournalLinks.class);
        registerPlugin(PdfExportPlugin.class);
        super.onCreate(savedInstanceState);
        new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView())
            .setAppearanceLightNavigationBars(true);
        // Capacitor SystemBars owns system/IME insets on the WebView parent.
        // Applying the same insets to android.R.id.content reserves them twice.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() == null ? null : getBridge().getWebView();
                String url = webView == null ? null : webView.getUrl();
                if (webView != null && webView.canGoBack() && url != null
                    && !url.endsWith("/offline.html")) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }
}
