package com.mohamed.qatary;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.Location;
import android.os.Build;
import android.os.Bundle;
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
        w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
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
        web.setWebViewClient(new WebViewClient());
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
            alarmUi();
        }
    }

    void js(final String code) {
        runOnUiThread(new Runnable() { public void run() { if (web != null) web.evaluateJavascript(code, null); } });
    }
    void status(String c) { js("window.__nativeStatus&&window.__nativeStatus('" + c + "')"); }
    void alarmUi() { js("window.__nativeAlarm&&window.__nativeAlarm()"); }
    void deliver(Location l) {
        float acc = l.hasAccuracy() ? l.getAccuracy() : 50f;
        String sp = l.hasSpeed() ? String.format(Locale.US, "%.2f", l.getSpeed()) : "null";
        js(String.format(Locale.US, "window.__nativeFix&&window.__nativeFix(%.7f,%.7f,%.1f,%s,%d)", l.getLatitude(), l.getLongitude(), acc, sp, System.currentTimeMillis()));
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
            TripService.name = name; TripService.minutes = minutes; TripService.dLat = lat; TripService.dLon = lon;
            TripService.fired = false; TripService.arrivedN = false; TripService.armed = true; TripService.lastTick = System.currentTimeMillis();
            TripService.refresh();
        }
        @JavascriptInterface public void disarm() { TripService.armed = false; TripService.refresh(); }
        @JavascriptInterface public void tick() { TripService.lastTick = System.currentTimeMillis(); }
        @JavascriptInterface public void fire(String name, int remM, int etaMin) {
            if (TripService.inst != null) TripService.fire(TripService.inst, name, remM, etaMin);
            else TripService.fire(MainActivity.this, name, remM, etaMin);
        }
        @JavascriptInterface public void arrived(String name, String detail) {
            TripService.arrive(TripService.inst != null ? TripService.inst : MainActivity.this, name, detail);
        }
        @JavascriptInterface public void stopAlarm() { TripService.stopSound(); }
        @JavascriptInterface public void stop() {
            TripService.armed = false;
            TripService s = TripService.inst;
            if (s != null) s.shutdown(); else TripService.stopSound();
        }
    }
}
