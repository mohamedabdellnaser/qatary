package com.mohamed.qatary;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.*;

import java.text.NumberFormat;
import java.util.Locale;

/** Foreground service: keeps GPS + process alive with the screen off, owns the alarm sound, and runs a
 *  straight-line fallback check when the page stops reporting (web view throttled in background).
 *  Arm state is persisted so the fallback survives process death and reboots. */
public class TripService extends Service implements LocationListener {
    static volatile TripService inst;
    static volatile MainActivity ui;
    static volatile String name = "";
    static volatile int minutes = 10;
    static volatile double dLat, dLon;
    static volatile boolean armed = false, fired = false, arrivedN = false;
    static volatile String tripId = "";
    static volatile boolean prefRepeat = true, prefVibrate = true;
    static volatile int prefSound = 0; // 0 alarm, 1 notification, 2 ringtone
    static volatile int lastRemM = -1, lastEtaMin = -1;
    static volatile float lastSpeedMs = 0f;
    static volatile int tickRemM = -1; static volatile float tickSpeedMs = 0f;
    static volatile String lastNext = "";
    private int aHits = 0;
    static volatile long lastTick = 0;
    private static MediaPlayer player;
    private static Vibrator vib;
    private static Handler handler;
    private static int repeatCount = 0;
    private static int soundGen = 0;
    private LocationManager lm;
    private PowerManager.WakeLock wl;
    private float speed = 0f; private int hits = 0;
    static final String CH_TRIP = "trip", CH_ALARM = "alarm";
    static final int ID_TRIP = 1, ID_ALARM = 2, ID_ARRIVE = 3;
    static final String CH_ARRIVE = "arrive";
    private static final String PREFS = "qatary";

    // ---------- persistence ----------
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static synchronized void saveArm(Context c) {
        prefs(c).edit()
            .putBoolean("armed", armed).putString("name", name).putInt("minutes", minutes)
            .putLong("dLat", Double.doubleToLongBits(dLat)).putLong("dLon", Double.doubleToLongBits(dLon))
            .putBoolean("fired", fired).putBoolean("arrivedN", arrivedN).putString("tripId", tripId)
            .putBoolean("repeat", prefRepeat).putBoolean("vibrate", prefVibrate).putInt("sound", prefSound)
            .putLong("savedAt", System.currentTimeMillis()).apply();
    }

    static synchronized boolean loadArm(Context c) {
        SharedPreferences p = prefs(c);
        long savedAt = p.getLong("savedAt", 0);
        if (!p.getBoolean("armed", false) || System.currentTimeMillis() - savedAt > 12L * 3600 * 1000) return false;
        name = p.getString("name", ""); minutes = p.getInt("minutes", 10);
        dLat = Double.longBitsToDouble(p.getLong("dLat", 0)); dLon = Double.longBitsToDouble(p.getLong("dLon", 0));
        fired = p.getBoolean("fired", false); arrivedN = p.getBoolean("arrivedN", false);
        tripId = p.getString("tripId", ""); prefRepeat = p.getBoolean("repeat", true); prefVibrate = p.getBoolean("vibrate", true); prefSound = p.getInt("sound", 0);
        armed = true;
        return true;
    }

    static synchronized void armStatic(Context c, String nm, int mins, double lat, double lon) {
        boolean keepFired = fired && nm != null && nm.equals(name);
        name = nm; minutes = mins; dLat = lat; dLon = lon;
        fired = keepFired; arrivedN = false; armed = true; lastTick = System.currentTimeMillis();
        saveArm(c); refresh();
    }

    static synchronized void markEnded(Context c) {
        armed = false;
        prefs(c).edit().putBoolean("armed", false).putString("endedId", tripId).apply();
    }

    static String endedTripId(Context c) { return prefs(c).getString("endedId", ""); }

    static boolean playerPlaying() { try { return player != null && player.isPlaying(); } catch (Exception e) { return false; } }

    static String arNum(double v, int frac) {
        NumberFormat nf = NumberFormat.getInstance(new Locale("ar", "EG"));
        nf.setMinimumFractionDigits(frac); nf.setMaximumFractionDigits(frac);
        return nf.format(v);
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent in, int flags, int startId) {
        inst = this;
        if (in != null && "stop".equals(in.getAction())) { shutdown(); return START_NOT_STICKY; }
        if (in != null && "silence".equals(in.getAction())) { stopSound(); MainActivity u = ui; if (u != null) u.js("window.__stopAlarmUi&&window.__stopAlarmUi()"); return START_STICKY; }
        if (!armed) loadArm(this);
        makeChannels(this);
        startForeground(ID_TRIP, tripNotification(this), Build.VERSION.SDK_INT >= 29 ? android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION : 0);
        if (wl == null) { PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE); wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "qatary:trip"); wl.acquire(12 * 3600 * 1000L); }
        if (lm == null) {
            lm = (LocationManager) getSystemService(LOCATION_SERVICE);
            try { lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, this); } catch (Exception e) { }
            try { lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5000L, 30f, this); } catch (Exception e) { }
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
        String txt;
        if (armed && lastRemM >= 0) {
            txt = "فاضل " + arNum(lastRemM / 1000.0, lastRemM < 10000 ? 1 : 0) + " كم لـ " + name
                + (lastEtaMin >= 0 ? " · الوصول حوالي " + arNum(lastEtaMin, 0) + " دقيقة" : "")
                + (lastNext != null && !lastNext.isEmpty() ? " · الجاية: " + lastNext : "");
        } else {
            txt = armed ? ("التنبيه قبل " + arNum(minutes, 0) + " دقيقة من " + name) : "بيتابع مكانك";
        }
        return builder(c, CH_TRIP).setSmallIcon(android.R.drawable.ic_menu_mylocation).setContentTitle("قطاري شغال")
                .setContentText(txt).setOngoing(true)
                .setContentIntent(open(c, false)).addAction(android.R.drawable.ic_menu_close_clear_cancel, "إنهاء الرحلة", stopPi).build();
    }

    static void refresh() { TripService s = inst; if (s != null) ((NotificationManager) s.getSystemService(NOTIFICATION_SERVICE)).notify(ID_TRIP, tripNotification(s)); }

    static void updateTrip(int remM, int etaMin, String nextName) {
        lastRemM = remM; lastEtaMin = etaMin; lastNext = nextName == null ? "" : nextName;
        refresh();
    }

    @Override public void onLocationChanged(Location l) {
        if (wl != null && !wl.isHeld()) { try { wl.acquire(12 * 3600 * 1000L); } catch (Exception e) { } }
        MainActivity u = ui; if (u != null) u.deliver(l);
        if (l.hasSpeed()) speed = 0.5f * speed + 0.5f * l.getSpeed();
        // arrival fallback: page not ticking, train slow/stopped inside the 500 m station zone, twice
        if (armed && !arrivedN && System.currentTimeMillis() - lastTick >= 25000 && !(l.hasAccuracy() && l.getAccuracy() > 100)) {
            float[] ar = new float[1]; Location.distanceBetween(l.getLatitude(), l.getLongitude(), dLat, dLon, ar);
            float extRemA = tickRemM >= 0 ? Math.max(0f, tickRemM - tickSpeedMs * ((System.currentTimeMillis() - lastTick) / 1000f)) : -1f;
            aHits = ((ar[0] <= 500f && speed < 3.5f) || (extRemA >= 0 && extRemA <= 300f && speed < 3.5f)) ? aHits + 1 : 0;
            if (aHits >= 2) { arrive(this, name, ""); MainActivity u3 = ui; if (u3 != null) u3.js("window.__nativeArrived&&window.__nativeArrived()"); }
        }
        // alarm fallback: only when the page has not ticked for 25 s.
        // Prefer route-remaining extrapolated from the page's last tick (accurate
        // on bends); fall back to straight-line distance when no tick data exists.
        if (!armed || fired) return;
        long staleMs = System.currentTimeMillis() - lastTick;
        if (staleMs < 25000) { hits = 0; return; }
        if (l.hasAccuracy() && l.getAccuracy() > 100) return;
        float[] r = new float[1]; Location.distanceBetween(l.getLatitude(), l.getLongitude(), dLat, dLon, r);
        if (r[0] > 30000f) { hits = 0; return; }
        boolean hit; int remForFire = Math.round(r[0]);
        if (tickRemM >= 0 && tickSpeedMs >= 2.5f) {
            float extRem = Math.max(0f, tickRemM - tickSpeedMs * (staleMs / 1000f));
            hit = extRem / tickSpeedMs <= minutes * 60f || extRem <= 500f;
            remForFire = Math.round(extRem);
        } else {
            hit = (speed >= 2.5f && r[0] / speed <= minutes * 60f) || r[0] <= 500f;
        }
        hits = hit ? hits + 1 : Math.max(0, hits - 1);
        if (hits >= 2) { fire(this, name, remForFire, speed >= 2.5f ? Math.round(remForFire / speed / 60f) : -1); }
    }
    @Override public void onStatusChanged(String p, int s, Bundle e) {}
    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) { MainActivity u = ui; if (u != null) u.status("gps_off"); }

    private static Handler handler() { if (handler == null) handler = new Handler(Looper.getMainLooper()); return handler; }

    private static void playSound(final Context c) {
        final int gen = ++soundGen;
        try {
            int type = prefSound == 1 ? RingtoneManager.TYPE_NOTIFICATION : prefSound == 2 ? RingtoneManager.TYPE_RINGTONE : RingtoneManager.TYPE_ALARM;
            Uri u = RingtoneManager.getDefaultUri(type);
            if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            player.setDataSource(c, u); player.setLooping(true); player.prepare(); player.start();
        } catch (Exception e) { player = null; }
        if (prefVibrate) {
            try { vib = (Vibrator) c.getSystemService(VIBRATOR_SERVICE); vib.vibrate(new long[]{0, 700, 300, 700, 300, 1000}, 0); } catch (Exception e) { }
        }
        handler().postDelayed(new Runnable() { public void run() {
            if (gen != soundGen) return; // a newer fire owns the sound now
            stopSoundOnly();
            if (prefRepeat && fired && !arrivedN && repeatCount < 5) {
                repeatCount++;
                handler().postDelayed(new Runnable() { public void run() { if (fired && !arrivedN) playSound(c); } }, 60000);
            }
        } }, 90000);
    }

    static synchronized void fire(Context c, String nm, int remM, int etaMin) {
        if (fired && player != null) return;
        fired = true; repeatCount = 0;
        saveArm(c);
        makeChannels(c);
        String txt = "فاضل حوالي " + (etaMin >= 0 ? arNum(etaMin, 0) + " دقيقة، " : "") + arNum(remM / 1000.0, 1) + " كم";
        Intent si = new Intent(c, TripService.class).setAction("silence");
        PendingIntent silencePi = PendingIntent.getService(c, 8, si, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification n = builder(c, CH_ALARM).setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("قربت من " + nm + "!")
                .setContentText(txt).setCategory(Notification.CATEGORY_ALARM).setPriority(Notification.PRIORITY_MAX).setAutoCancel(true)
                .setContentIntent(open(c, true)).setFullScreenIntent(open(c, true), true)
                .addAction(android.R.drawable.ic_lock_silent_mode, "إسكات المنبه", silencePi).build();
        ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).notify(ID_ALARM, n);
        playSound(c);
        MainActivity u2 = ui; if (u2 != null) u2.alarmUi();
    }

    static synchronized void arrive(Context c, String nm, String detail) {
        if (arrivedN) return;
        arrivedN = true; armed = false;
        saveArm(c);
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
        // safety: if the user never taps anything, stop GPS after 5 minutes
        handler().postDelayed(new Runnable() { public void run() { TripService s = inst; if (s != null && arrivedN) s.shutdown(); } }, 300000);
    }

    private static synchronized void stopSoundOnly() {
        try { if (player != null) { player.stop(); player.release(); } } catch (Exception e) { }
        player = null;
        try { if (vib != null) vib.cancel(); } catch (Exception e) { }
    }

    static synchronized void stopSound() {
        soundGen++; // invalidate pending auto-stop/repeat handlers
        repeatCount = 99; // user silenced: no repeats
        stopSoundOnly();
        TripService s = inst; if (s != null) ((NotificationManager) s.getSystemService(NOTIFICATION_SERVICE)).cancel(ID_ALARM);
    }

    void shutdown() {
        markEnded(this);
        armed = false; stopSound();
        try { NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE); nm.cancel(ID_ARRIVE); nm.cancel(ID_TRIP); } catch (Exception e) { }
        try { if (lm != null) lm.removeUpdates(this); } catch (Exception e) { }
        if (wl != null && wl.isHeld()) wl.release();
        stopForeground(true); stopSelf(); inst = null;
        MainActivity u = ui; if (u != null) u.js("window.__nativeStopped&&window.__nativeStopped()");
    }
    @Override public void onDestroy() { try { if (lm != null) lm.removeUpdates(this); } catch (Exception e) { } if (wl != null && wl.isHeld()) wl.release(); inst = null; super.onDestroy(); }
}
