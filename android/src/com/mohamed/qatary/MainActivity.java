package com.mohamed.qatary;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.app.NotificationManager;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import android.graphics.Color;
import android.location.Location;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.util.ArrayList;
import java.util.Locale;

public class MainActivity extends Activity {
    private WebView web;
    private static final int REQ = 42;
    private boolean wantStart = false;
    private boolean pendingAlarm = false;
    private boolean pageLoaded = false;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 21) {
            w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            w.setStatusBarColor(Color.parseColor("#0B5D52"));
            w.setNavigationBarColor(Color.WHITE);
        }
        if (Build.VERSION.SDK_INT >= 26) w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setBackgroundColor(Color.parseColor("#EFE8D8"));
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                pageLoaded = true;
                if (pendingAlarm || (TripService.fired && !TripService.arrivedN)) { pendingAlarm = false; alarmUi(); }
            }
        });
        web.addJavascriptInterface(new Bridge(), "AndroidGPS");
        web.loadUrl("file:///android_asset/www/index.html");
        TripService.ui = this;
        handle(getIntent());
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); handle(i); }

    private void handle(Intent i) {
        if (i != null && i.getBooleanExtra("alarm", false)) {
            if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
            else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
            if (pageLoaded) alarmUi(); else pendingAlarm = true;
        }
    }

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        if ((e.getKeyCode() == KeyEvent.KEYCODE_VOLUME_UP || e.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN)
                && e.getAction() == KeyEvent.ACTION_DOWN && TripService.playerPlaying()) {
            TripService.stopSound();
            js("window.__stopAlarmUi&&window.__stopAlarmUi()");
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    void js(final String code) {
        runOnUiThread(new Runnable() { public void run() { if (web != null) web.evaluateJavascript(code, null); } });
    }
    void status(String c) { js("window.__nativeStatus&&window.__nativeStatus('" + c + "')"); }
    void alarmUi() { js("window.__nativeAlarm&&window.__nativeAlarm()"); }
    void deliver(Location l) {
        float acc = l.hasAccuracy() ? l.getAccuracy() : 50f;
        String sp = l.hasSpeed() ? String.format(Locale.US, "%.2f", l.getSpeed()) : "null";
        long ft = l.getTime() > 0 ? l.getTime() : System.currentTimeMillis();
        js(String.format(Locale.US, "window.__nativeFix&&window.__nativeFix(%.7f,%.7f,%.1f,%s,%d)", l.getLatitude(), l.getLongitude(), acc, sp, ft));
    }

    private boolean hasLoc() {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void startService() {
        if (!hasLoc()) { status("denied"); return; }
        Intent i = new Intent(this, TripService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
        } catch (Exception e) { status("gps_off"); }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        if (code == REQ) { if (hasLoc()) startService(); else status("denied"); }
    }

    @Override protected void onResume() { super.onResume(); TripService.ui = this; }
    @Override protected void onDestroy() { if (TripService.ui == this) TripService.ui = null; super.onDestroy(); }
    @Override public void onBackPressed() { moveTaskToBack(true); }

    private class Bridge {
        @JavascriptInterface public void start() {
            runOnUiThread(new Runnable() { public void run() {
                if (Build.VERSION.SDK_INT >= 23) {
                    ArrayList<String> need = new ArrayList<String>();
                    if (!hasLoc()) { need.add(Manifest.permission.ACCESS_FINE_LOCATION); need.add(Manifest.permission.ACCESS_COARSE_LOCATION); }
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.POST_NOTIFICATIONS);
                    if (!need.isEmpty()) { requestPermissions(need.toArray(new String[0]), REQ); return; }
                }
                startService();
            } });
        }
        @JavascriptInterface public void arm(String name, int minutes, double lat, double lon) {
            TripService.armStatic(MainActivity.this, name, minutes, lat, lon);
        }
        @JavascriptInterface public void disarm() { TripService.armed = false; TripService.saveArm(MainActivity.this); TripService.refresh(); }
        @JavascriptInterface public void setTripId(String id) { TripService.tripId = id == null ? "" : id; }
        @JavascriptInterface public String endedTripId() { return TripService.endedTripId(MainActivity.this); }
        @JavascriptInterface public void setAlarmPrefs(boolean repeat, boolean vibrate, int sound) {
            TripService.prefRepeat = repeat; TripService.prefVibrate = vibrate; TripService.prefSound = sound; TripService.saveArm(MainActivity.this);
        }
        @JavascriptInterface public void updateTrip(int remM, int etaMin, String nextName) { TripService.updateTrip(remM, etaMin, nextName); }
        @JavascriptInterface public void keepScreen(final boolean on) {
            runOnUiThread(new Runnable() { public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } });
        }
        @JavascriptInterface public String locPerm() {
            if (Build.VERSION.SDK_INT < 23) return "fine";
            if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) return "fine";
            if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) return "coarse";
            return "none";
        }
        @JavascriptInterface public boolean notifEnabled() {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            return Build.VERSION.SDK_INT < 24 || nm.areNotificationsEnabled();
        }
        @JavascriptInterface public boolean canFsi() {
            if (Build.VERSION.SDK_INT < 34) return true;
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            return nm.canUseFullScreenIntent();
        }
        @JavascriptInterface public boolean batteryOk() {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            return Build.VERSION.SDK_INT < 23 || pm.isIgnoringBatteryOptimizations(getPackageName());
        }
        @JavascriptInterface public void openSettings(final String kind) {
            runOnUiThread(new Runnable() { public void run() {
                try {
                    Intent i;
                    if ("location".equals(kind)) {
                        i = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                    } else if ("notifications".equals(kind) && Build.VERSION.SDK_INT >= 26) {
                        i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    } else if ("fsi".equals(kind) && Build.VERSION.SDK_INT >= 34) {
                        i = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + getPackageName()));
                    } else if ("battery".equals(kind)) {
                        i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()));
                    } else {
                        i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                    }
                    startActivity(i);
                } catch (Exception e) {
                    try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception e2) { }
                }
            } });
        }
        @JavascriptInterface public void tick(int remM, double speedMs) { TripService.lastTick = System.currentTimeMillis(); TripService.tickRemM = remM; TripService.tickSpeedMs = (float) speedMs; }
        @JavascriptInterface public void fire(String name, int remM, int etaMin) {
            if (TripService.inst != null) TripService.fire(TripService.inst, name, remM, etaMin);
            else TripService.fire(MainActivity.this, name, remM, etaMin);
        }
        @JavascriptInterface public void arrived(String name, String detail) {
            TripService.arrive(TripService.inst != null ? TripService.inst : MainActivity.this, name, detail);
        }
        @JavascriptInterface public void stopAlarm() { TripService.stopSound(); }
        @JavascriptInterface public void stop() {
            TripService s = TripService.inst;
            if (s != null) s.shutdown(); else { TripService.markEnded(MainActivity.this); TripService.stopSound(); }
        }
    }
}
