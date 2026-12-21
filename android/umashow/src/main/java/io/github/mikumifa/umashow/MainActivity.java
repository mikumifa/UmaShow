package io.github.mikumifa.umashow;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public final class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(MonitorPlugin.class);
        super.onCreate(state);
        // On compatibility-mode tablets the game view receives no layout event
        // when only the divider moves. Signal a re-measure without sharing content.
        getWindow().getDecorView().addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            if (isInMultiWindowMode() && (r-l!=or-ol || b-t!=ob-ot))
                getContentResolver().notifyChange(android.net.Uri.parse(ProfileProvider.ADDRESS+"/window"),null,false);
        });
    }

    @Override public void onResume() {
        super.onResume();
        ProfileProvider.allowGame(this);
        startService(new Intent(this, ReceiverService.class));
    }
}
