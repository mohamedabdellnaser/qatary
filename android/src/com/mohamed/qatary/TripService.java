package com.mohamed.qatary;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.*;

/** Foreground service: keeps GPS + process alive with the screen off, owns the alarm sound, and runs a
 *  straight-line fallback check when the page stops reporting (web view throttled in background). */
public class TripService extends Service implements LocationListener {
    static volatile TripService inst;
    static volatile MainActivity ui;
    static volatile String name = "";
    static volatile int minutes = 10;
    static volatile double dLat, dLon;
    static volatile boolean armed = false, fired = false, arrivedN = false;
    private int aHits = 0;
    static volatile long lastTick = 0;
    private static MediaPlayer player;
    private static Vibrator vib;
    private LocationManager lm;
    private PowerManager.WakeLock wl;
    private float speed = 0f; private int hits = 0;
    static final String CH_TRIP = "trip", CH_ALARM = "alarm";
    static final int ID_TRIP = 1, ID_ALARM = 2, ID_ARRIVE = 3;
    static final String CH_ARRIVE = "arrive";

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent in, int flags, int startId) {
        inst = this;
        if (in != null && "stop".equals(in.getAction())) { shutdown(); return START_NOT_STICKY; }
        makeChannels(this);
        startForeground(ID_TRIP, tripNotification(this), Build.VERSION.SDK_INT >= 29 ? android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        if (wl == null) { PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE); wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "qatary:trip"); wl.acquire(12 * 3600 * 1000L); }
        if (lm == null) {
            lm = (LocationManager) getSystemService(LOCATION_SERVICE);
            try { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this); } catch (SecurityException e) { }
        }
        return START_STICKY;
    }

    static void makeChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        NotificationChannel t = new NotificationChannel(CH_TRIP, "الرحلة شغالة", NotificationManager.IMPORTANCE_LOW);
        nm.createNotificationChannel(t);
        NotificationChannel a = new NotificationChannel(CH_ALARM, "تنبيه الوصول", NotificationManager.IMPORTANCE_HIGH);
        a.setSound(null, null); a.enableVibration(false); a.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(a);
        NotificationChannel v = new NotificationChannel(CH_ARRIVE, "الوصول", NotificationManager.IMPORTANCE_HIGH);
        v.enableVibration(true); v.setVibrationPattern(new long[]{0, 500, 200, 500}); v.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(v);
    }

    static PendingIntent open(Context c, boolean alarm) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (alarm) i.putExtra("alarm", true);
        return PendingIntent.getActivity(c, alarm ? 2 : 1, i, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    }

    static Notification.Builder builder(Context c, String ch) {
        return Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, ch) : new Notification.Builder(c);
    }

    static Notification tripNotification(Context c) {
        Intent si = new Intent(c, TripService.class).setAction("stop");
        PendingIntent stopPi = PendingIntent.getService(c, 7, si, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        return builder(c, CH_TRIP).setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("قطاري شغال")
                .setContentText(armed ? ("التنبيه قبل " + minutes + " دقيقة من " + name) : "بيتابع مكانك").setOngoing(true)
                .setContentIntent(open(c, false)).addAction(android.R.drawable.ic_menu_close_clear_cancel, "إنهاء الرحلة", stopPi).build();
    }

    static void refresh() { TripService s = inst; if (s != null) ((NotificationManager) s.getSystemService(NOTIFICATION_SERVICE)).notify(ID_TRIP, tripNotification(s)); }

    @Override public void onLocationChanged(Location l) {
        MainActivity u = ui; if (u != null) u.deliver(l);
        // arrival fallback: page not ticking (web view throttled) and within the 500 m station zone of the stop, twice
        if (armed && !arrivedN && System.currentTimeMillis() - lastTick >= 25000 && !(l.hasAccuracy() && l.getAccuracy() > 100)) {
            float[] ar = new float[1]; Location.distanceBetween(l.getLatitude(), l.getLongitude(), dLat, dLon, ar);
            aHits = ar[0] <= 500f ? aHits + 1 : 0;
            if (aHits >= 2) { arrive(this, name, ""); MainActivity u3 = ui; if (u3 != null) u3.js("window.__nativeArrived&&window.__nativeArrived()"); }
        }
        // fallback: only when the page has not ticked for 25 s
        if (!armed || fired) return;
        if (System.currentTimeMillis() - lastTick < 25000) { hits = 0; return; }
        if (l.hasAccuracy() && l.getAccuracy() > 100) return;
        if (l.hasSpeed()) speed = 0.5f * speed + 0.5f * l.getSpeed();
        float[] r = new float[1]; Location.distanceBetween(l.getLatitude(), l.getLongitude(), dLat, dLon, r);
        boolean hit = (speed >= 2.5f && r[0] / speed <= minutes * 60f) || r[0] <= 500f;
        hits = hit ? hits + 1 : Math.max(0, hits - 1);
        if (hits >= 2) { fire(this, name, Math.round(r[0]), speed >= 2.5f ? Math.round(r[0] / speed / 60f) : -1); }
    }
    @Override public void onStatusChanged(String p, int s, Bundle e) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) { MainActivity u = ui; if (u != null) u.status("gps_off"); }

    static synchronized void fire(Context c, String nm, int remM, int etaMin) {
        if (fired && player != null) return;
        fired = true;
        makeChannels(c);
        String txt = "فاضل حوالي " + (etaMin >= 0 ? etaMin + " دقيقة، " : "") + (remM / 1000.0) + " كم";
        Notification n = builder(c, CH_ALARM).setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("قربت من " + nm + "!")
                .setContentText(txt).setCategory(Notification.CATEGORY_ALARM).setPriority(Notification.PRIORITY_MAX).setAutoCancel(true)
                .setContentIntent(open(c, true)).setFullScreenIntent(open(c, true), true).build();
        ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).notify(ID_ALARM, n);
        try {
            Uri u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setDataSource(c, u); player.setLooping(true); player.prepare(); player.start();
        } catch (Exception e) { player = null; }
        try { vib = (Vibrator) c.getSystemService(VIBRATOR_SERVICE); vib.vibrate(new long[]{0, 700, 300, 700, 300, 1000}, 0); } catch (Exception e) { }
        MainActivity u2 = ui; if (u2 != null) u2.alarmUi();
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() { public void run() { stopSound(); } }, 90000);
    }

    static synchronized void arrive(Context c, String nm, String detail) {
        if (arrivedN) return;
        arrivedN = true; armed = false;
        stopSound();
        makeChannels(c);
        String t = new java.text.SimpleDateFormat("h:mm a", new java.util.Locale("ar", "EG")).format(new java.util.Date());
        String txt = "الحمد لله على السلامة، وسفر سعيد، وشكراً إنك استخدمت قطاري\nصُنع بواسطة محمد عبدالناصر";
        Notification n = builder(c, CH_ARRIVE).setSmallIcon(android.R.drawable.ic_dialog_map).setContentTitle("وصلت محطة " + nm + " · " + t)
                .setContentText(txt).setStyle(new Notification.BigTextStyle().bigText(txt)).setCategory(Notification.CATEGORY_MESSAGE)
                .setPriority(Notification.PRIORITY_MAX).setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE).setAutoCancel(true)
                .setContentIntent(open(c, false)).build();
        ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).notify(ID_ARRIVE, n);
        try { Vibrator vb = (Vibrator) c.getSystemService(VIBRATOR_SERVICE); vb.vibrate(new long[]{0, 500, 200, 500}, -1); } catch (Exception e) { }
        refresh();
    }

    static synchronized void stopSound() {
        try { if (player != null) { player.stop(); player.release(); } } catch (Exception e) { }
        player = null;
        try { if (vib != null) vib.cancel(); } catch (Exception e) { }
        TripService s = inst; if (s != null) ((NotificationManager) s.getSystemService(NOTIFICATION_SERVICE)).cancel(ID_ALARM);
    }

    void shutdown() {
        armed = false; stopSound();
        try { NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE); nm.cancel(ID_ARRIVE); nm.cancel(ID_TRIP); } catch (Exception e) { }
        try { if (lm != null) lm.removeUpdates(this); } catch (Exception e) { }
        if (wl != null && wl.isHeld()) wl.release();
        stopForeground(true); stopSelf(); inst = null;
        MainActivity u = ui; if (u != null) u.js("window.__nativeStopped&&window.__nativeStopped()");
    }
    @Override public void onDestroy() { try { if (lm != null) lm.removeUpdates(this); } catch (Exception e) { } if (wl != null && wl.isHeld()) wl.release(); inst = null; super.onDestroy(); }
}
