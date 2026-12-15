package uk.co.grassrootsclubhub.app;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

// The Google Play app: the live site in a web view (capacitor.config.json), like
// the iPhone app. Two things the iPhone gets for free are set up here: the back
// button goes back a page (and only leaves the app on the first one), and
// passkeys (fingerprint / face sign-in) work inside the app, as the site's
// /.well-known/assetlinks.json vouches for this app.
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        allowPasskeys(webView.getSettings());
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    @SuppressLint({ "RequiresFeature", "UnsafeOptInUsageError" })
    private static void allowPasskeys(WebSettings settings) {
        // older Android System WebView versions can't: sign-in falls back to the email code
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);
        }
    }
}
