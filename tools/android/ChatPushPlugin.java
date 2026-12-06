package com.roguelineage.rattracker;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;

/** App update notifications: register gives this phone's token; unregister waits for token deletion before another account can register it. */
@CapacitorPlugin(name = "ChatPush")
public class ChatPushPlugin extends Plugin {
    @PluginMethod public void status(PluginCall call) {
        JSObject result = new JSObject(); result.put("configured", !FirebaseApp.getApps(getContext()).isEmpty()); call.resolve(result);
    }
    @PluginMethod public void register(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) { call.reject("Notifications are not set up in this version of the app"); return; }
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel("gym_app_updates", "App updates", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Tells you when a new version of the app is out");
            getContext().getSystemService(NotificationManager.class).createNotificationChannel(channel);
            NotificationChannel dates = new NotificationChannel("gym_dates", "Gym dates", NotificationManager.IMPORTANCE_DEFAULT);
            dates.setDescription("Tells you when a friend is going to the gym");
            getContext().getSystemService(NotificationManager.class).createNotificationChannel(dates);
        }
        FirebaseMessaging messaging = FirebaseMessaging.getInstance(); messaging.setAutoInitEnabled(true);
        messaging.getToken().addOnCompleteListener(task -> {
            if (task.isSuccessful() && task.getResult() != null) { JSObject result = new JSObject(); result.put("token", task.getResult()); call.resolve(result); }
            else call.reject("Could not turn on notifications");
        });
    }
    @PluginMethod public void unregister(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) { call.resolve(); return; }
        FirebaseMessaging messaging = FirebaseMessaging.getInstance(); messaging.setAutoInitEnabled(false);
        messaging.deleteToken().addOnCompleteListener(task -> {
            if (task.isSuccessful()) call.resolve(); else call.reject("Could not unregister notifications");
        });
    }
}
