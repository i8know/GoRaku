package app.goraku.mobile;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        normalizeIncomingSendIntent(getIntent());
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        boolean isDebuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        normalizeIncomingSendIntent(intent);
        super.onNewIntent(intent);
    }

    /**
     * Converts Android ACTION_SEND (Share to GoRaku) stream URIs into an ACTION_VIEW
     * data URI before Capacitor inspects the intent, so App.getLaunchUrl() and
     * appUrlOpen receive shared .apkg/.zip files through the same path as "Open with".
     */
    private void normalizeIncomingSendIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) {
            return;
        }
        Uri streamUri;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        } else {
            @SuppressWarnings("deprecation")
            Uri legacyUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            streamUri = legacyUri;
        }
        if (streamUri != null) {
            intent.setAction(Intent.ACTION_VIEW);
            intent.setDataAndType(streamUri, intent.getType());
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
    }
}
