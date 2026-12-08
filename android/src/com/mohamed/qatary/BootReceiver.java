package com.mohamed.qatary;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** After a reboot mid-trip: restart the trip service so the alarm fallback keeps working.
 *  If the foreground service cannot start, post a notification that opens the app (which resumes the trip). */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (i == null || !Intent.ACTION_BOOT_COMPLETED.equals(i.getAction())) return;
        if (!TripService.loadArm(c)) return;
        if (TripService.arrivedN) return;
        Intent svc = new Intent(c, TripService.class);
        boolean started = false;
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(svc); else c.startService(svc);
            started = true;
        } catch (Exception e) { started = false; }
        if (!started) {
            TripService.makeChannels(c);
            Notification n = TripService.builder(c, TripService.CH_TRIP)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle("قطاري: رحلتك لسه شغالة")
                .setContentText("افتح التطبيق عشان منبه النزول في " + TripService.name + " يكمّل شغله")
                .setPriority(Notification.PRIORITY_HIGH).setAutoCancel(true)
                .setContentIntent(TripService.open(c, false)).build();
            ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(9, n);
        }
    }
}
