package com.roguelineage.rattracker;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;

// Evening check-in: at the reminder time, a notification lists the daily checklist
// items (and water) still open. The app re-schedules it whenever the checklist changes.
public class ChecklistReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "evening-checkin";
    static final int ID = 403;

    static PendingIntent pending(Context context, String title, String body, int flags) {
        Intent intent = new Intent(context, ChecklistReminderReceiver.class)
            .putExtra("title", title).putExtra("body", body);
        return PendingIntent.getBroadcast(context, ID, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    static void schedule(Context context, long at, String title, String body) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        PendingIntent operation = pending(context, title, body, PendingIntent.FLAG_UPDATE_CURRENT);
        // Inexact while idle is fine for a reminder and needs no exact-alarm permission.
        if (Build.VERSION.SDK_INT >= 23) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, operation);
        else alarms.set(AlarmManager.RTC_WAKEUP, at, operation);
    }

    static void cancel(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent operation = pending(context, "", "", PendingIntent.FLAG_NO_CREATE);
        if (alarms != null && operation != null) { alarms.cancel(operation); operation.cancel(); }
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
        String title = intent.getStringExtra("title"), body = intent.getStringExtra("body");
        if (title == null || title.isEmpty()) title = "Evening check-in";
        if (body == null) body = "";
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Evening check-in", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(context, ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
        builder.setSmallIcon(R.drawable.ic_workout_notification).setContentTitle(title).setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(tap).setAutoCancel(true);
        manager.notify(ID, builder.build());
    }
}
