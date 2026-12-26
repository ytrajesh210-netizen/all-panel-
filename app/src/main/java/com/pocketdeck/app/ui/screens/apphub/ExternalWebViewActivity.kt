package com.pocketdeck.app.ui.screens.apphub

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.ClipDrawable
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import kotlin.math.abs

private class SwipeBackFrameLayout(
    context: Context,
    private val edgeWidthPx: Float,
    private val swipeThresholdPx: Float,
    private val onSwipeBack: () -> Unit
) : FrameLayout(context) {

    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop.toFloat()
    private var trackingEdge = false
    private var fromLeftEdge = false
    private var startX = 0f
    private var startY = 0f
    private var triggered = false

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                triggered = false
                startX = ev.x
                startY = ev.y
                val isLeft = startX <= edgeWidthPx
                val isRight = width > 0 && startX >= (width - edgeWidthPx)
                trackingEdge = isLeft || isRight
                fromLeftEdge = isLeft
            }
            MotionEvent.ACTION_MOVE -> {
                if (trackingEdge && !triggered) {
                    val dx = ev.x - startX
                    val dy = ev.y - startY
                    val inward = if (fromLeftEdge) dx > 0f else dx < 0f
                    if (inward && abs(dx) > touchSlop && abs(dx) > abs(dy) * 1.2f) {
                        return true
                    }
                }
            }
            MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_UP -> {
                trackingEdge = false
            }
        }
        return super.onInterceptTouchEvent(ev)
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> {
                if (trackingEdge && !triggered) {
                    val dx = event.x - startX
                    val inwardDistance = if (fromLeftEdge) dx else -dx
                    if (inwardDistance >= swipeThresholdPx) {
                        triggered = true
                        trackingEdge = false
                        onSwipeBack()
                        return true
                    }
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                trackingEdge = false
                triggered = false
            }
        }
        return super.onTouchEvent(event)
    }
}

class ExternalWebViewActivity : ComponentActivity() {

    private var webView: WebView? = null
    private var rootLayoutRef: View? = null
    private var verticalHostRef: View? = null
    private var webContainerRef: View? = null
    private var statusBarSpacerRef: View? = null
    private var navBarSpacerRef: View? = null
    private var lastScrollBarSyncMs: Long = 0L
    private var lastAppliedTopColor: Int = 0
    private var lastAppliedBottomColor: Int = 0
    private var connectivityManager: ConnectivityManager? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var pageLoadFailed = false
    private var expiresAtMs: Long = -1L
    private var isPaidApp: Boolean = false
    private var currentAppId: String = ""
    private var initialTargetUrl: String = ""
    private var needsInitialLogoutCleanup: Boolean = false
    private var inAppLogoutTriggered: Boolean = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private var expiryRunnable: Runnable? = null
    private var forceCloseReceiver: BroadcastReceiver? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingGeolocationCallback: GeolocationPermissions.Callback? = null
    private var pendingGeolocationOrigin: String? = null
    private var pendingFilePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingFileChooserParams: WebChromeClient.FileChooserParams? = null
    private var pendingCameraCapture: PendingCameraCapture? = null
    private var customVideoView: View? = null
    private var customVideoCallback: WebChromeClient.CustomViewCallback? = null

    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        val request = pendingPermissionRequest
        pendingPermissionRequest = null
        if (request == null || isFinishing || isDestroyed) return@registerForActivityResult
        grantAvailableMediaResources(request)
    }

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        val callback = pendingGeolocationCallback
        val origin = pendingGeolocationOrigin
        pendingGeolocationCallback = null
        pendingGeolocationOrigin = null
        if (callback == null || origin == null || isFinishing || isDestroyed) return@registerForActivityResult
        val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarseGranted = results[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        runCatching { callback.invoke(origin, fineGranted || coarseGranted, false) }
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = pendingFilePathCallback
        val capture = pendingCameraCapture
        pendingFilePathCallback = null
        pendingFileChooserParams = null
        pendingCameraCapture = null
        if (callback != null) {
            val uris = WebViewPlatformSupport.resolveFileChooserResult(
                resultCode = result.resultCode,
                data = result.data,
                pendingCamera = capture
            )
            callback.onReceiveValue(uris)
        }
    }

    private val captureCameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val callback = pendingFilePathCallback
        val params = pendingFileChooserParams
        if (callback == null || isFinishing || isDestroyed) return@registerForActivityResult
        launchFileChooserWithCamera(params, granted && params?.isCaptureEnabled == true)
    }

    private fun launchFileChooserWithCamera(
        params: WebChromeClient.FileChooserParams?,
        preferCameraOnly: Boolean
    ): Boolean {
        val isVideo = WebViewPlatformSupport.acceptsVideoOnly(params)
        val allowCamera = WebViewPlatformSupport.isCameraGranted(this) &&
            (isVideo || WebViewPlatformSupport.acceptsImageOrAny(params))
        val capture = if (allowCamera) {
            WebViewPlatformSupport.createCameraCapture(this, isVideo)
        } else {
            null
        }
        pendingCameraCapture = capture
        val chooserIntent = WebViewPlatformSupport.buildFileChooserIntent(
            context = this,
            params = params,
            pendingCamera = capture,
            preferCameraOnly = preferCameraOnly && capture != null
        )
        return try {
            fileChooserLauncher.launch(chooserIntent)
            true
        } catch (_: Exception) {
            pendingFilePathCallback?.onReceiveValue(null)
            pendingFilePathCallback = null
            pendingFileChooserParams = null
            pendingCameraCapture = null
            false
        }
    }

    private fun exitFullscreenVideo() {
        val view = customVideoView
        val cb = customVideoCallback
        customVideoView = null
        customVideoCallback = null
        if (view != null) {
            runCatching { (view.parent as? ViewGroup)?.removeView(view) }
            runCatching { view.keepScreenOn = false }
        }
        runCatching { cb?.onCustomViewHidden() }
        if (!isFinishing && !isDestroyed) {
            val ctrl = WindowCompat.getInsetsController(window, window.decorView)
            ctrl.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun grantAvailableMediaResources(request: PermissionRequest) {
        val granted = mutableListOf<String>()
        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        granted.add(resource)
                    }
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        granted.add(resource)
                    }
                }
                PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID,
                PermissionRequest.RESOURCE_MIDI_SYSEX -> {
                    granted.add(resource)
                }
            }
        }
        if (granted.isNotEmpty()) {
            runCatching { request.grant(granted.toTypedArray()) }
        } else {
            runCatching { request.deny() }
        }
    }

    private fun handleWebViewPermissionRequest(request: PermissionRequest) {
        val missingPermissions = mutableListOf<String>()
        for (resource in request.resources) {
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        missingPermissions.add(Manifest.permission.CAMERA)
                    }
                }
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        missingPermissions.add(Manifest.permission.RECORD_AUDIO)
                    }
                }
            }
        }
        if (missingPermissions.isEmpty()) {
            grantAvailableMediaResources(request)
            return
        }
        pendingPermissionRequest?.let { oldReq ->
            runCatching { oldReq.deny() }
        }
        pendingPermissionRequest = request
        mediaPermissionLauncher.launch(missingPermissions.distinct().toTypedArray())
    }

    private fun handleGeolocationRequest(origin: String, callback: GeolocationPermissions.Callback) {
        val hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (hasFine || hasCoarse) {
            runCatching { callback.invoke(origin, true, false) }
            return
        }
        val prevCallback = pendingGeolocationCallback
        val prevOrigin = pendingGeolocationOrigin
        if (prevCallback != null && prevOrigin != null) {
            runCatching { prevCallback.invoke(prevOrigin, false, false) }
        }
        pendingGeolocationCallback = callback
        pendingGeolocationOrigin = origin
        locationPermissionLauncher.launch(
            arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
        )
    }

    private fun isLightBarColor(colorInt: Int): Boolean {
        fun linearize(channel: Int): Double {
            val c = channel / 255.0
            return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
        }
        val lum = 0.2126 * linearize(Color.red(colorInt)) +
            0.7152 * linearize(Color.green(colorInt)) +
            0.0722 * linearize(Color.blue(colorInt))
        return lum > 0.40
    }

    private fun applySystemBarColors(topColor: Int, bottomColor: Int) {
        if (isFinishing || isDestroyed) return
        if (topColor == lastAppliedTopColor && bottomColor == lastAppliedBottomColor) return
        lastAppliedTopColor = topColor
        lastAppliedBottomColor = bottomColor

        window.decorView.setBackgroundColor(topColor)
        rootLayoutRef?.setBackgroundColor(topColor)
        verticalHostRef?.setBackgroundColor(topColor)
        statusBarSpacerRef?.setBackgroundColor(topColor)
        navBarSpacerRef?.setBackgroundColor(bottomColor)
        webContainerRef?.setBackgroundColor(topColor)
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLightBarColor(topColor)
        controller.isAppearanceLightNavigationBars = isLightBarColor(bottomColor)
    }

    private inner class MexiBarBridge {
        @JavascriptInterface
        fun onBars(topHex: String?, bottomHex: String?) {
            val cleanTop = topHex?.trim().orEmpty()
            if (!Regex("^#[0-9A-Fa-f]{6}$").matches(cleanTop)) return
            val cleanBottom = bottomHex?.trim().orEmpty().ifEmpty { cleanTop }
            if (!Regex("^#[0-9A-Fa-f]{6}$").matches(cleanBottom)) return
            val topColor = runCatching { Color.parseColor(cleanTop) }.getOrNull() ?: return
            val bottomColor = runCatching { Color.parseColor(cleanBottom) }.getOrNull() ?: topColor
            mainHandler.post {
                applySystemBarColors(topColor, bottomColor)
            }
        }
    }

    private fun installSystemBarColorWatcher(view: WebView?, forceReset: Boolean = false) {
        if (view == null || isFinishing || isDestroyed) return
        val resetJs = if (forceReset) "window.__mexiLastBarKey = '';" else ""
        val js = """
            (function() {
              try {
                $resetJs
                function parseAnyColor(str) {
                  if (!str) return null;
                  var s = String(str).trim();
                  if (!s || s === 'transparent' || s === 'none' || s === 'initial' || s === 'inherit') return null;
                  var m = s.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,\/]\s*([\d.]+))?\s*\)/i);
                  if (m) {
                    var a = m[4] !== undefined ? parseFloat(m[4]) : 1;
                    if (isNaN(a) || a < 0.15) return null;
                    return [Math.round(parseFloat(m[1])), Math.round(parseFloat(m[2])), Math.round(parseFloat(m[3])), Math.min(1, a)];
                  }
                  var h6 = s.match(/#([0-9a-f]{6})\b/i);
                  if (h6) {
                    var v = h6[1];
                    return [parseInt(v.slice(0,2),16), parseInt(v.slice(2,4),16), parseInt(v.slice(4,6),16), 1];
                  }
                  var h3 = s.match(/#([0-9a-f]{3})\b/i);
                  if (h3) {
                    var c = h3[1];
                    return [parseInt(c[0]+c[0],16), parseInt(c[1]+c[1],16), parseInt(c[2]+c[2],16), 1];
                  }
                  return null;
                }
                function extractElColor(el) {
                  var st = window.getComputedStyle(el);
                  var bg = parseAnyColor(st.backgroundColor);
                  if (bg) return bg;
                  var bi = st.backgroundImage || '';
                  if (bi.indexOf('gradient(') !== -1) {
                    var gm = bi.match(/rgba?\([^)]+\)|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/i);
                    if (gm) {
                      var gc = parseAnyColor(gm[0]);
                      if (gc) return gc;
                    }
                  }
                  return null;
                }
                function resolveEffectiveBg(startEl) {
                  var layers = [];
                  var cur = startEl;
                  while (cur && cur.nodeType === 1) {
                    var c = extractElColor(cur);
                    if (c) {
                      layers.push(c);
                      if (c[3] >= 0.96) break;
                    }
                    cur = cur.parentElement;
                  }
                  if (!layers.length) return null;
                  var out;
                  if (layers[layers.length - 1][3] >= 0.96) {
                    var base = layers.pop();
                    out = [base[0], base[1], base[2]];
                  } else {
                    var last = layers[layers.length - 1];
                    out = [last[0], last[1], last[2]];
                  }
                  for (var i = layers.length - 1; i >= 0; i--) {
                    var l = layers[i];
                    var a = l[3];
                    out = [
                      Math.round(l[0] * a + out[0] * (1 - a)),
                      Math.round(l[1] * a + out[1] * (1 - a)),
                      Math.round(l[2] * a + out[2] * (1 - a))
                    ];
                  }
                  return out;
                }
                function pickDominant(points) {
                  var buckets = {};
                  var bestKey = '';
                  var bestCount = 0;
                  for (var i = 0; i < points.length; i++) {
                    var el = document.elementFromPoint(points[i][0], points[i][1]);
                    if (!el) continue;
                    var rgb = resolveEffectiveBg(el);
                    if (!rgb) continue;
                    var key = Math.round(rgb[0] / 8) + ',' + Math.round(rgb[1] / 8) + ',' + Math.round(rgb[2] / 8);
                    if (!buckets[key]) buckets[key] = { count: 0, rgb: rgb };
                    buckets[key].count++;
                    if (buckets[key].count > bestCount) {
                      bestCount = buckets[key].count;
                      bestKey = key;
                    }
                  }
                  return bestKey ? buckets[bestKey].rgb : null;
                }
                function toHex(rgb) {
                  if (!rgb) return '';
                  function p(n) { var h = Math.max(0, Math.min(255, n)).toString(16); return h.length === 1 ? '0' + h : h; }
                  return ('#' + p(rgb[0]) + p(rgb[1]) + p(rgb[2])).toUpperCase();
                }
                function sampleBars(forceEmit) {
                  try {
                    var w = Math.max(1, window.innerWidth || 0);
                    var h = Math.max(1, window.innerHeight || 0);
                    var topRgb = pickDominant([
                      [Math.round(w * 0.5), 4],
                      [Math.round(w * 0.15), 4],
                      [Math.round(w * 0.85), 4],
                      [Math.round(w * 0.5), 14],
                      [Math.round(w * 0.25), 14]
                    ]);
                    var botRgb = pickDominant([
                      [Math.round(w * 0.5), Math.max(1, h - 4)],
                      [Math.round(w * 0.2), Math.max(1, h - 4)],
                      [Math.round(w * 0.8), Math.max(1, h - 4)]
                    ]);
                    var bodyRgb = (document.body && resolveEffectiveBg(document.body)) ||
                      (document.documentElement && resolveEffectiveBg(document.documentElement)) || null;
                    var meta = document.querySelector('meta[name="theme-color"]');
                    var mc = meta && parseAnyColor(meta.getAttribute('content'));
                    var metaHex = mc ? toHex([mc[0], mc[1], mc[2]]) : '';
                    var topHex = toHex(topRgb) || metaHex || toHex(bodyRgb);
                    var bottomHex = toHex(botRgb) || toHex(bodyRgb) || topHex;
                    if (!topHex) return '';
                    var barKey = topHex + '|' + bottomHex;
                    if (forceEmit || window.__mexiLastBarKey !== barKey) {
                      window.__mexiLastBarKey = barKey;
                      if (window.MexiBarUi && typeof window.MexiBarUi.onBars === 'function') {
                        window.MexiBarUi.onBars(topHex, bottomHex);
                      }
                    }
                    return barKey;
                  } catch (err) {
                    return '';
                  }
                }
                window.__mexiSampleBars = sampleBars;
                sampleBars(true);

                if (!window.__mexiBarWatcherInstalled) {
                  window.__mexiBarWatcherInstalled = true;
                  var scheduleBurst = function() {
                    setTimeout(function() { sampleBars(false); }, 60);
                    setTimeout(function() { sampleBars(false); }, 220);
                    setTimeout(function() { sampleBars(false); }, 520);
                  };
                  document.addEventListener('click', scheduleBurst, true);
                  document.addEventListener('change', scheduleBurst, true);
                  document.addEventListener('transitionend', function() { sampleBars(false); }, true);
                  document.addEventListener('animationend', function() { sampleBars(false); }, true);
                  window.addEventListener('hashchange', scheduleBurst);
                  window.addEventListener('popstate', scheduleBurst);
                  if (window.matchMedia) {
                    try {
                      var mq = window.matchMedia('(prefers-color-scheme: dark)');
                      if (mq.addEventListener) mq.addEventListener('change', scheduleBurst);
                    } catch (e) {}
                  }
                  if (typeof MutationObserver === 'function') {
                    var attrObs = new MutationObserver(scheduleBurst);
                    var watchAttrs = ['class', 'style', 'data-theme', 'data-color-mode', 'data-color-scheme'];
                    if (document.documentElement) {
                      attrObs.observe(document.documentElement, { attributes: true, attributeFilter: watchAttrs });
                    }
                    if (document.body) {
                      attrObs.observe(document.body, { attributes: true, attributeFilter: watchAttrs });
                    }
                    var metaObs = new MutationObserver(scheduleBurst);
                    if (document.head) {
                      metaObs.observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
                    }
                  }
                  setInterval(function() {
                    if (!document.hidden) sampleBars(false);
                  }, 350);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        view.evaluateJavascript(js, null)
    }

    private fun syncSystemBarsToPage(view: WebView?, forceReset: Boolean = false) {
        if (view == null || isFinishing || isDestroyed) return
        installSystemBarColorWatcher(view, forceReset)
    }

    private fun hideOmarThingSections(view: WebView?) {
        if (view == null) return
        val js = """
            (function() {
              try {
                var STYLE_ID = 'mexi-omar-hide-style';

                function isOmarThingPage() {
                  try {
                    var host = (window.location.hostname || '').toLowerCase();
                    var href = (window.location.href || '').toLowerCase();
                    if (host.indexOf('omar-thing') !== -1 || href.indexOf('omar-thing') !== -1) {
                      window.__mexiIsOmarThing = true;
                      return true;
                    }
                    var title = (document.title || '').toLowerCase();
                    if (title.indexOf('omar-thing') !== -1) {
                      window.__mexiIsOmarThing = true;
                      return true;
                    }
                    var bodyText = (document.body ? (document.body.innerText || '') : '').slice(0, 1200).toLowerCase();
                    if (bodyText.indexOf('omar-thing') !== -1) {
                      window.__mexiIsOmarThing = true;
                      return true;
                    }
                  } catch (e) {}
                  window.__mexiIsOmarThing = false;
                  return false;
                }

                if (!isOmarThingPage()) {
                  var staleStyle = document.getElementById(STYLE_ID);
                  if (staleStyle && staleStyle.parentNode) {
                    staleStyle.parentNode.removeChild(staleStyle);
                  }
                  return;
                }

                if (!document.getElementById(STYLE_ID)) {
                  var st = document.createElement('style');
                  st.id = STYLE_ID;
                  st.textContent =
                    '[data-mexi-hidden="1"] { display: none !important; visibility: hidden !important; height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: hidden !important; }' +
                    ':root {' +
                    ' --bg: #0B1117 !important;' +
                    ' --bg-primary: #0B1117 !important;' +
                    ' --bg-secondary: #111A27 !important;' +
                    ' --base: #0B1117 !important;' +
                    ' --mantle: #0E1621 !important;' +
                    ' --crust: #080D12 !important;' +
                    ' --surface: #111A27 !important;' +
                    ' --surface0: #111A27 !important;' +
                    ' --surface1: #162233 !important;' +
                    ' --surface2: #1E2D42 !important;' +
                    ' --overlay0: #334155 !important;' +
                    ' --overlay1: #475569 !important;' +
                    ' --border: #243248 !important;' +
                    ' --text: #F1F5F9 !important;' +
                    ' --muted: #94A3B8 !important;' +
                    ' --accent: #10B981 !important;' +
                    ' --primary: #10B981 !important;' +
                    ' --pink: #10B981 !important;' +
                    ' --mauve: #10B981 !important;' +
                    ' --lavender: #34D399 !important;' +
                    '}' +
                    'html, body { background: #0B1117 !important; background-color: #0B1117 !important; color: #F1F5F9 !important; }' +
                    'header { background: #0E1621 !important; background-color: #0E1621 !important; border-color: #1E293B !important; }' +
                    'main, main > div { background-color: transparent !important; }' +
                    '[data-mexi-surface="1"] { background: #111A27 !important; background-color: #111A27 !important; border-color: #243248 !important; color: #F1F5F9 !important; }' +
                    '[data-mexi-surface="1"]:focus-within { border-color: #10B981 !important; box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.22) !important; }' +
                    'input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]) { color: #F8FAFC !important; caret-color: #34D399 !important; }' +
                    'input::placeholder { color: #64748B !important; opacity: 1 !important; }' +
                    '[data-mexi-accent-btn="1"] {' +
                    ' background: #10B981 !important;' +
                    ' background-color: #10B981 !important;' +
                    ' background-image: none !important;' +
                    ' border: 1px solid #059669 !important;' +
                    ' color: #FFFFFF !important;' +
                    ' gap: 8px !important;' +
                    ' box-shadow: 0 6px 18px rgba(16, 185, 129, 0.28) !important;' +
                    '}' +
                    '[data-mexi-accent-btn="1"] *, [data-mexi-accent-btn="1"] svg { color: #FFFFFF !important; }' +
                    '[data-mexi-accent-btn="1"] svg[fill="none"], [data-mexi-accent-btn="1"] svg[fill="none"] * { fill: none !important; stroke: #FFFFFF !important; }' +
                    '[data-mexi-accent-btn="1"] svg:not([fill="none"]) { fill: #FFFFFF !important; }' +
                    '[data-mexi-accent-text="1"] { color: #34D399 !important; -webkit-text-fill-color: #34D399 !important; }' +
                    '[data-mexi-accent-dot="1"] { background: #10B981 !important; background-color: #10B981 !important; box-shadow: 0 0 8px rgba(16, 185, 129, 0.65) !important; }';
                  (document.head || document.documentElement).appendChild(st);
                }

                var skipTags = { BODY: 1, HTML: 1, MAIN: 1, HEADER: 1, SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, NOSCRIPT: 1, HEAD: 1 };
                var tabKeywords = [
                  'user lookup',
                  'story viewer',
                  'live viewer',
                  'url tracker',
                  'user tracker',
                  'full analysis',
                  'reposts viewer',
                  'reposts & posts',
                  'downloader'
                ];
                var subtitleRe = /^look\s+up\s+public\s+info\s+for\s+any\s+tiktok\s+account\.?$/i;
                var tgTextRe = /^join\s+(our\s+)?telegram(\s+channel)?\s*[\u2190-\u21ff\u2700-\u27bf\ufe0f]*$/i;
                var tgHrefRe = /^(tg:|https?:\/\/(www\.)?(t\.me|telegram\.me|telegram\.dog|telegram\.org)\b)/i;
                var devApiRe = /^developer\s+api$/i;
                var navApiRe = /^api$/i;
                var apiKeyHintRe = /(have\s+an\s+api\s+key|unlock\s+unlimited\s+viewing|see\s+up\s+to\s+100\s+lives)/i;
                var headingFullRe = /omar[\s-]*thing\s+user\s+finder/ig;
                var liveBrandRe = /omar[\s-]*thing\s*\/\s*live/ig;
                var headingBrandRe = /omar[\s-]*thing/ig;
                var accentBtnRe = /\b(fetch\s*(data|user)|watch\s*live|view\s*stories|view\s*highlights|download|lookup|search|analyze|track)\b/i;

                function cleanText(el) {
                  return (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
                }

                function replaceHeadingTextNodes(node) {
                  if (!node) return;
                  if (node.nodeType === 3) {
                    var val = node.nodeValue || '';
                    if (/omar[\s-]*thing/i.test(val)) {
                      var updated = val
                        .replace(liveBrandRe, 'Dk thing live')
                        .replace(headingFullRe, 'TikTok User Finder')
                        .replace(headingBrandRe, 'TikTok');
                      if (updated !== val) node.nodeValue = updated;
                    }
                    return;
                  }
                  if (node.nodeType === 1 && node.childNodes) {
                    for (var i = 0; i < node.childNodes.length; i++) {
                      replaceHeadingTextNodes(node.childNodes[i]);
                    }
                  }
                }

                function renameOmarThingTitle() {
                  try {
                    if (document.title && /omar[\s-]*thing\s*\/\s*live/i.test(document.title)) {
                      document.title = document.title.replace(liveBrandRe, 'Dk thing live');
                    } else if (document.title && /omar[\s-]*thing\s+user\s+finder/i.test(document.title)) {
                      document.title = document.title.replace(headingFullRe, 'TikTok User Finder');
                    } else if (document.title && /omar[\s-]*thing/i.test(document.title)) {
                      document.title = document.title.replace(headingBrandRe, 'TikTok');
                    }
                  } catch (e) {}

                  var headings = document.querySelectorAll('h1, h2, h3, [role="heading"], header a, header span, header div, nav a, nav span');
                  for (var hi = 0; hi < headings.length; hi++) {
                    var h = headings[hi];
                    var ht = cleanText(h);
                    if (!ht || ht.length > 100 || !/omar[\s-]*thing/i.test(ht)) continue;
                    replaceHeadingTextNodes(h);
                  }
                }

                function replaceOsintPlaceholder() {
                  var inputs = document.querySelectorAll('input[placeholder]');
                  for (var i = 0; i < inputs.length; i++) {
                    var ph = (inputs[i].getAttribute('placeholder') || '').trim().toLowerCase();
                    if (ph === 'osint' || ph === '@osint') {
                      inputs[i].setAttribute('placeholder', 'Enter TikTok username');
                    }
                  }
                }

                function hideApiNavAndKeyRow() {
                  // Hide top-right "api" link/button in header/nav (without touching "tools" or gear icon)
                  var navItems = document.querySelectorAll('header a, header button, header [role="button"], nav a, nav button');
                  for (var ni = 0; ni < navItems.length; ni++) {
                    var item = navItems[ni];
                    if (item.getAttribute('data-mexi-hidden') === '1') continue;
                    var nt = cleanText(item);
                    if (nt && navApiRe.test(nt)) {
                      hideEl(item);
                    }
                  }

                  // Hide "have an API key? unlock unlimited viewing" and "see up to 100 LIVEs" rows,
                  // even if the row wraps a hidden/collapsible API-key <input>.
                  var mainInput = findMainInput();
                  var keyEls = document.querySelectorAll('details, summary, a, button, [role="button"], label, p, div, span');
                  for (var ki = 0; ki < keyEls.length; ki++) {
                    var kel = keyEls[ki];
                    if (kel.getAttribute('data-mexi-hidden') === '1') continue;
                    if (kel.closest && kel.closest('[data-mexi-hidden="1"]')) continue;
                    if (skipTags[kel.tagName]) continue;
                    if (kel.id === 'mexi-paid-status-wrap') continue;
                    if (kel.closest && kel.closest('#mexi-paid-status-wrap, [role="dialog"], [aria-modal="true"]')) continue;
                    if (mainInput && kel.contains && kel.contains(mainInput)) continue;
                    if (kel.querySelector && kel.querySelector('h1, video, canvas')) continue;
                    var kt = cleanText(kel);
                    if (!kt || kt.length > 140) continue;
                    if (!apiKeyHintRe.test(kt)) continue;
                    if (liveContentKeepRe.test(kt) || /\bto\s+watch\b|\bchat\s*[-–—]\s*@/i.test(kt)) continue;
                    var target = kel;
                    var base = kt.toLowerCase();
                    var par = kel.parentElement;
                    for (var d = 0; d < 3 && par && par !== document.body && par !== document.documentElement; d++) {
                      if (skipTags[par.tagName]) break;
                      if (mainInput && par.contains && par.contains(mainInput)) break;
                      if (par.querySelector && par.querySelector('h1, video, canvas')) break;
                      var pt = cleanText(par).toLowerCase();
                      if (pt !== base) break;
                      target = par;
                      par = par.parentElement;
                    }
                    if (target.getAttribute('data-mexi-hidden') !== '1') {
                      target.setAttribute('data-mexi-hidden', '1');
                      target.style.setProperty('display', 'none', 'important');
                    }
                  }
                }

                function isPinkOrPurpleColor(colorStr) {
                  if (!colorStr) return false;
                  var m = colorStr.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
                  if (!m) return false;
                  var r = parseInt(m[1], 10);
                  var g = parseInt(m[2], 10);
                  var b = parseInt(m[3], 10);
                  // Pink/rose (high R, lower G, moderate-high B) or lavender/purple (moderate-high R, lower G, high B)
                  if (r >= 170 && b >= 120 && g <= r - 25 && g <= b - 10) return true;
                  return false;
                }

                function applyFreshUiTheme() {
                  // Primary action buttons -> emerald green #10B981 with crisp white text & icon
                  var btns = document.querySelectorAll('button, [role="button"], input[type="submit"]');
                  for (var bi = 0; bi < btns.length; bi++) {
                    var btn = btns[bi];
                    if (btn.closest && btn.closest('#mexi-paid-status-wrap, [data-mexi-hidden="1"]')) continue;
                    var bt = cleanText(btn);
                    if (!bt || bt.length > 40) continue;
                    if (!accentBtnRe.test(bt)) continue;
                    if (/developer\s*api|telegram|feedback|api\s*key|copy|paste|history|tools/i.test(bt)) continue;
                    if (btn.getAttribute('data-mexi-accent-btn') !== '1') {
                      btn.setAttribute('data-mexi-accent-btn', '1');
                      btn.style.setProperty('background', '#10B981', 'important');
                      btn.style.setProperty('background-color', '#10B981', 'important');
                      btn.style.setProperty('background-image', 'none', 'important');
                      btn.style.setProperty('border-color', '#059669', 'important');
                      btn.style.setProperty('color', '#FFFFFF', 'important');
                    }
                  }

                  // Headings & pink/purple accent spans -> crisp emerald #34D399
                  var headingEls = document.querySelectorAll('h1, h1 span, h2, h2 span');
                  for (var hi = 0; hi < headingEls.length; hi++) {
                    var hel = headingEls[hi];
                    if (hel.closest && hel.closest('[data-mexi-hidden="1"]')) continue;
                    var hText = cleanText(hel);
                    if (!hText) continue;
                    var isFullFinder = /^tiktok\s+user\s+finder$/i.test(hText);
                    var isLiveSpan = hel.tagName === 'SPAN' && /tiktok\s+live/i.test(hText);
                    var isTarget = isFullFinder || isLiveSpan;
                    if (!isTarget && hel.tagName === 'SPAN' && window.getComputedStyle) {
                      try {
                        isTarget = isPinkOrPurpleColor(window.getComputedStyle(hel).color);
                      } catch (e) {}
                    }
                    if (!isTarget && (hel.tagName === 'H1' || hel.tagName === 'H2') && (!hel.querySelector || !hel.querySelector('span')) && window.getComputedStyle) {
                      try {
                        isTarget = isPinkOrPurpleColor(window.getComputedStyle(hel).color);
                      } catch (e) {}
                    }
                    if (isTarget) {
                      hel.setAttribute('data-mexi-accent-text', '1');
                    }
                  }

                  // Status dot beside "Dk thing live" in header -> emerald dot
                  var headerNodes = document.querySelectorAll('header span, header i, header div');
                  for (var di = 0; di < headerNodes.length; di++) {
                    var hn = headerNodes[di];
                    if (cleanText(hn)) continue;
                    if (!hn.getBoundingClientRect) continue;
                    var hr = hn.getBoundingClientRect();
                    if (hr.width >= 4 && hr.width <= 18 && hr.height >= 4 && hr.height <= 18) {
                      try {
                        var bg = window.getComputedStyle(hn).backgroundColor;
                        if (isPinkOrPurpleColor(bg)) {
                          hn.setAttribute('data-mexi-accent-dot', '1');
                        }
                      } catch (e) {}
                    }
                  }

                  // Input wrapper & main results/player card -> clean obsidian slate surface
                  var mainInput = findMainInput();
                  if (mainInput) {
                    var wrap = mainInput.parentElement;
                    for (var wi = 0; wi < 2 && wrap && wrap !== document.body; wi++) {
                      var wr = wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : null;
                      if (wr && wr.height <= 80 && cleanText(wrap).length <= 60) {
                        wrap.setAttribute('data-mexi-surface', '1');
                        break;
                      }
                      wrap = wrap.parentElement;
                    }
                    var resBox = findResultsBox(mainInput);
                    if (resBox && resBox.getAttribute('data-mexi-hidden') !== '1') {
                      resBox.setAttribute('data-mexi-surface', '1');
                    }
                  }
                }

                function isProtected(el) {
                  if (!el || el.nodeType !== 1) return true;
                  if (el.id === 'mexi-paid-status-wrap') return true;
                  if (el.closest && el.closest('#mexi-paid-status-wrap, [role="dialog"], [aria-modal="true"]')) return true;
                  if (el.querySelector && el.querySelector('input, textarea, video, canvas, h1')) return true;
                  return false;
                }

                function hideEl(el) {
                  if (!el || el.nodeType !== 1) return;
                  if (skipTags[el.tagName]) return;
                  if (isProtected(el)) return;
                  if (el.getAttribute('data-mexi-hidden') === '1') return;
                  el.setAttribute('data-mexi-hidden', '1');
                  el.style.setProperty('display', 'none', 'important');
                }

                function hideWithEmptyWrapper(el) {
                  if (!el || el.nodeType !== 1) return;
                  var target = el;
                  var baseText = cleanText(el).toLowerCase();
                  var cur = el.parentElement;
                  for (var d = 0; d < 3 && cur && cur !== document.body && cur !== document.documentElement; d++) {
                    if (skipTags[cur.tagName] || isProtected(cur)) break;
                    var pt = cleanText(cur).toLowerCase();
                    if (pt !== baseText) break;
                    var links = cur.querySelectorAll ? cur.querySelectorAll('a, button, [role="button"]') : [];
                    var maxAllowed = 1;
                    if (links.length > maxAllowed) break;
                    target = cur;
                    cur = cur.parentElement;
                  }
                  hideEl(target);
                }

                function countTabMatches(lowerText) {
                  var hits = 0;
                  for (var i = 0; i < tabKeywords.length; i++) {
                    if (lowerText.indexOf(tabKeywords[i]) !== -1) hits++;
                  }
                  return hits;
                }

                function hideTabsBar() {
                  var cands = document.querySelectorAll('nav, ul, div');
                  var best = null;
                  for (var i = 0; i < cands.length; i++) {
                    var el = cands[i];
                    if (el.getAttribute('data-mexi-hidden') === '1') continue;
                    if (skipTags[el.tagName] || isProtected(el)) continue;
                    var t = cleanText(el);
                    if (!t || t.length > 260) continue;
                    var lt = t.toLowerCase();
                    if (lt.indexOf('omar-thing') !== -1 || lt.indexOf('tiktok user finder') !== -1 || lt.indexOf('fetch data') !== -1 || lt.indexOf('developer api') !== -1) continue;
                    if (countTabMatches(lt) >= 3) {
                      if (!best || (best.contains && best.contains(el))) {
                        best = el;
                      }
                    }
                  }
                  if (best) {
                    var target = best;
                    var baseText = cleanText(best).toLowerCase();
                    var cur = best.parentElement;
                    for (var d = 0; d < 3 && cur && cur !== document.body && cur !== document.documentElement; d++) {
                      if (skipTags[cur.tagName] || isProtected(cur)) break;
                      var pt = cleanText(cur).toLowerCase();
                      if (pt !== baseText) break;
                      target = cur;
                      cur = cur.parentElement;
                    }
                    hideEl(target);
                  }
                }

                function hideMiddleItems() {
                  var links = document.querySelectorAll('a[href]');
                  for (var li = 0; li < links.length; li++) {
                    var a = links[li];
                    if (a.getAttribute('data-mexi-hidden') === '1') continue;
                    var href = (a.getAttribute('href') || '').trim();
                    var at = cleanText(a);
                    if ((href && tgHrefRe.test(href) && at.length <= 60) || tgTextRe.test(at)) {
                      hideWithEmptyWrapper(a);
                    } else if (devApiRe.test(at)) {
                      hideWithEmptyWrapper(a);
                    }
                  }

                  var els = document.querySelectorAll('p, div, span, h2, h3, h4, small, button, [role="button"], a');
                  for (var i = 0; i < els.length; i++) {
                    var el = els[i];
                    if (el.getAttribute('data-mexi-hidden') === '1') continue;
                    if (el.closest && el.closest('[data-mexi-hidden="1"]')) continue;
                    if (skipTags[el.tagName] || isProtected(el)) continue;
                    var t = cleanText(el);
                    if (!t || t.length > 90) continue;
                    if (subtitleRe.test(t) || tgTextRe.test(t) || devApiRe.test(t)) {
                      hideWithEmptyWrapper(el);
                    }
                  }
                }

                var bottomSectionRe = /\b(what\s+this\s+tool\s+does|how\s+to\s+watch\s+a\s+tiktok\s+live|live\s+viewer\s+features|send\s+feedback|buy\s+me\s+a\s+coffee|powered\s+by\s+klujo|how\s+well\s+do\s+you\s+know|this\s+site\s+is\s+an\s+independent\s+tool|all\s+rights\s+reserved|la\s+revue\s+des\s+m[\u00e9e]tiers|mugglenet|do\s+i\s+need\s+an\s+account\s+to\s+use\s+it|what\s+information\s+does\s+it\s+show|where\s+does\s+the\s+data\s+come\s+from|is\s+it\s+free\?)\b|\|\s*ad\b/i;

                function findMainInput() {
                  var inputs = document.querySelectorAll('input');
                  var fallback = null;
                  for (var i = 0; i < inputs.length; i++) {
                    var inp = inputs[i];
                    var t = (inp.getAttribute('type') || 'text').toLowerCase();
                    if (t === 'hidden' || t === 'checkbox' || t === 'radio' || t === 'submit' || t === 'button' || t === 'password') continue;
                    if (inp.closest && inp.closest('header, nav, footer, [role="dialog"], [aria-modal="true"], [data-mexi-hidden="1"]')) continue;
                    var ph = ((inp.getAttribute('placeholder') || '') + ' ' + (inp.getAttribute('aria-label') || '') + ' ' + (inp.getAttribute('name') || '')).toLowerCase();
                    if (ph.indexOf('feedback') !== -1 || ph.indexOf('message') !== -1) continue;
                    if (ph.indexOf('username') !== -1 || ph.indexOf('osint') !== -1 || ph.indexOf('tiktok') !== -1 || ph.indexOf('user') !== -1 || ph.indexOf('id') !== -1) {
                      return inp;
                    }
                    if (!fallback) fallback = inp;
                  }
                  return fallback;
                }

                function isLikelyAdOrBottomEl(el) {
                  if (!el || el.nodeType !== 1) return false;
                  if (el.tagName === 'FOOTER') return true;
                  var t = cleanText(el);
                  if (t && bottomSectionRe.test(t)) return true;
                  var meta = ((el.id || '') + ' ' + (el.className || '')).toString().toLowerCase();
                  if (/(^|[\s_-])(ads|adsense|adslot|advert|klujo|feedback|faq)([\s_-]|$)/i.test(meta)) return true;
                  if (el.tagName === 'INS' && el.className && el.className.toString().indexOf('adsbygoogle') !== -1) return true;
                  return false;
                }

                function findResultsBox(mainInput) {
                  if (!mainInput) return null;
                  var cur = mainInput;
                  for (var up = 0; up < 6 && cur && cur !== document.body && cur !== document.documentElement; up++) {
                    var sib = cur.nextElementSibling;
                    var steps = 0;
                    while (sib && steps < 5) {
                      if (skipTags[sib.tagName] || sib.getAttribute('data-mexi-hidden') === '1') {
                        sib = sib.nextElementSibling;
                        continue;
                      }
                      if (isLikelyAdOrBottomEl(sib)) {
                        return null;
                      }
                      var st = cleanText(sib);
                      // Skip the Fetch Data / Fetch User / watch live button if it's a sibling of the input row
                      if (sib.tagName === 'BUTTON' || (sib.querySelector && sib.querySelector('button') && st.length <= 36 && /fetch\s*(data|user)|watch\s*live|lookup|search|view\s*stories|download/i.test(st))) {
                        sib = sib.nextElementSibling;
                        steps++;
                        continue;
                      }
                      // Skip small API key hint row if present
                      if (/api\s*key/i.test(st) && st.length <= 120) {
                        sib = sib.nextElementSibling;
                        steps++;
                        continue;
                      }
                      var r = sib.getBoundingClientRect ? sib.getBoundingClientRect() : null;
                      var hasResultsHint = /enter a (tiktok )?username|click fetch (data|user)|hit watch live|open their live|followers|following|likes|bio|profile|results|loading|not found/i.test(st);
                      var hasMedia = Boolean(sib.querySelector && sib.querySelector('video, canvas'));
                      if (hasResultsHint || hasMedia || (r && r.height >= 120 && r.width >= 160)) {
                        return sib;
                      }
                      sib = sib.nextElementSibling;
                      steps++;
                    }
                    cur = cur.parentElement;
                  }
                  return null;
                }

                var liveContentKeepRe = /\b(past\s+lives|waiting\s+for\s+gifts|free\s+time\s+left|loading\s+past|show\s+all\s+\d+\s+lives|watching|joined|fullscreen|buffer|export)\b/i;

                function hasProtectedLiveContent(el, mainInput, resultsBox) {
                  if (!el || el.nodeType !== 1) return true;
                  if (skipTags[el.tagName]) return true;
                  if (el.id === 'mexi-paid-status-wrap') return true;
                  if (el.closest && el.closest('#mexi-paid-status-wrap, [role="dialog"], [aria-modal="true"]')) return true;
                  if (mainInput && el.contains && el.contains(mainInput)) return true;
                  if (resultsBox && el.contains && el.contains(resultsBox)) return true;
                  if (el.querySelector && el.querySelector('h1, video, canvas, audio')) return true;
                  var t = cleanText(el);
                  if (t && liveContentKeepRe.test(t) && !bottomSectionRe.test(t)) return true;
                  if (t && /\bchat\s*[-–—]\s*@/i.test(t)) return true;
                  return false;
                }

                function hideBelowResults() {
                  var mainInput = findMainInput();
                  var resultsBox = findResultsBox(mainInput);

                  // Explicitly hide ONLY known unwanted bottom/ad/info/footer sections.
                  // NEVER blindly hide siblings after resultsBox, so dynamic LIVE player,
                  // CHAT, GIFTS, and PAST LIVES panels always work normally!
                  var hardAds = document.querySelectorAll('footer, ins.adsbygoogle, [data-google-query-id], [class*="glia" i], [id*="glia" i], iframe[src*="doubleclick" i], iframe[src*="googlesyndication" i]');
                  for (var fi = 0; fi < hardAds.length; fi++) {
                    var adEl = hardAds[fi];
                    if (adEl.getAttribute('data-mexi-hidden') === '1') continue;
                    if (hasProtectedLiveContent(adEl, mainInput, resultsBox)) continue;
                    adEl.setAttribute('data-mexi-hidden', '1');
                    adEl.style.setProperty('display', 'none', 'important');
                  }

                  var blocks = document.querySelectorAll('section, article, div, p, a, h2, h3, h4');
                  for (var bi = 0; bi < blocks.length; bi++) {
                    var el = blocks[bi];
                    if (el.getAttribute('data-mexi-hidden') === '1') continue;
                    if (el.closest && el.closest('[data-mexi-hidden="1"]')) continue;
                    if (hasProtectedLiveContent(el, mainInput, resultsBox)) continue;
                    var t = cleanText(el);
                    if (!t || t.length > 700) continue;
                    var isFaqHeading = /^\s*faq\s*$/i.test(t);
                    if (!isFaqHeading && !bottomSectionRe.test(t)) continue;
                    // Never hide a wrapper that also contains live stream/chat/gifts/past lives
                    if (liveContentKeepRe.test(t)) continue;
                    var target = el;
                    if (!isFaqHeading) {
                      var par = el.parentElement;
                      for (var d = 0; d < 3 && par && par !== document.body && par !== document.documentElement; d++) {
                        if (hasProtectedLiveContent(par, mainInput, resultsBox)) break;
                        var pt = cleanText(par);
                        if (!pt || pt.length > 900) break;
                        if (liveContentKeepRe.test(pt)) break;
                        if (resultsBox && par.contains && par.contains(resultsBox)) break;
                        target = par;
                        par = par.parentElement;
                      }
                    }
                    if (target.getAttribute('data-mexi-hidden') !== '1') {
                      target.setAttribute('data-mexi-hidden', '1');
                      target.style.setProperty('display', 'none', 'important');
                    }
                  }

                  // Hard cutoff on Live Viewer: keep "45 free minutes / hour. Watch free, or paste an API key for unlimited access."
                  // as the very last visible item and hide FAQ / everything below it so scroll stops cleanly right there.
                  var freeMinRe = /45\s+free\s+minutes\s*\/\s*hour/i;
                  var stopCard = null;
                  var candNodes = document.querySelectorAll('div, li, article, p, section');
                  for (var ci = 0; ci < candNodes.length; ci++) {
                    var cn = candNodes[ci];
                    if (cn.getAttribute('data-mexi-hidden') === '1') continue;
                    if (skipTags[cn.tagName]) continue;
                    var ct = cleanText(cn);
                    if (!ct || ct.length > 220 || !freeMinRe.test(ct)) continue;
                    if (liveContentKeepRe.test(ct)) continue;
                    stopCard = cn;
                    var upNode = cn.parentElement;
                    for (var u = 0; u < 3 && upNode && upNode !== document.body && upNode !== document.documentElement; u++) {
                      if (skipTags[upNode.tagName]) break;
                      var ut = cleanText(upNode);
                      if (!ut || ut.length > 220 || liveContentKeepRe.test(ut)) break;
                      stopCard = upNode;
                      upNode = upNode.parentElement;
                    }
                    break;
                  }
                  if (stopCard) {
                    var walk = stopCard;
                    while (walk && walk !== document.documentElement) {
                      var next = walk.nextElementSibling;
                      while (next) {
                        if (!hasProtectedLiveContent(next, mainInput, resultsBox) && next.getAttribute('data-mexi-hidden') !== '1') {
                          next.setAttribute('data-mexi-hidden', '1');
                          next.style.setProperty('display', 'none', 'important');
                        }
                        next = next.nextElementSibling;
                      }
                      if (walk.parentElement && walk.parentElement !== document.documentElement) {
                        walk.parentElement.style.setProperty('padding-bottom', '16px', 'important');
                        walk.parentElement.style.setProperty('margin-bottom', '0px', 'important');
                      }
                      walk = walk.parentElement;
                    }
                    if (document.body) {
                      document.body.style.setProperty('padding-bottom', '16px', 'important');
                    }
                  }
                }

                function replaceFetchDataTextNodes(node) {
                  if (!node) return;
                  if (node.nodeType === 3) {
                    var val = node.nodeValue || '';
                    if (/fetch\s+data/i.test(val)) {
                      var updated = val.replace(/fetch\s+data/ig, 'Fetch User');
                      if (updated !== val) node.nodeValue = updated;
                    }
                    return;
                  }
                  if (node.nodeType === 1 && node.childNodes) {
                    for (var i = 0; i < node.childNodes.length; i++) {
                      replaceFetchDataTextNodes(node.childNodes[i]);
                    }
                  }
                }

                function renameFetchDataButton() {
                  var btns = document.querySelectorAll('button, [role="button"], input[type="submit"]');
                  for (var i = 0; i < btns.length; i++) {
                    var b = btns[i];
                    if (b.tagName === 'INPUT') {
                      var iv = b.getAttribute('value') || '';
                      if (/fetch\s+data/i.test(iv)) {
                        b.setAttribute('value', iv.replace(/fetch\s+data/ig, 'Fetch User'));
                      }
                      continue;
                    }
                    var bt = cleanText(b);
                    if (bt && bt.length <= 40 && /fetch\s+data/i.test(bt)) {
                      replaceFetchDataTextNodes(b);
                    }
                  }
                }

                function runHideScan() {
                  if (!isOmarThingPage()) return;
                  renameOmarThingTitle();
                  renameFetchDataButton();
                  replaceOsintPlaceholder();
                  hideTabsBar();
                  hideMiddleItems();
                  hideApiNavAndKeyRow();
                  hideBelowResults();
                  applyFreshUiTheme();
                }

                runHideScan();

                if (!window.__mexiOmarHideInstalled) {
                  window.__mexiOmarHideInstalled = true;
                  var scheduled = false;
                  function scheduleScan() {
                    if (scheduled) return;
                    scheduled = true;
                    setTimeout(function() {
                      scheduled = false;
                      runHideScan();
                    }, 100);
                  }
                  var obs = new MutationObserver(function(mutations) {
                    for (var m = 0; m < mutations.length; m++) {
                      if (mutations[m].type === 'attributes') continue;
                      scheduleScan();
                      break;
                    }
                  });
                  if (document.body || document.documentElement) {
                    obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
                  }
                  setInterval(runHideScan, 1200);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        view.evaluateJavascript(js, null)
    }

    private inner class MexiPaidBridge {
        @JavascriptInterface
        fun onInAppLogout() {
            mainHandler.post {
                if (inAppLogoutTriggered || isFinishing || isDestroyed) return@post
                inAppLogoutTriggered = true
                mainHandler.postDelayed({
                    if (!isFinishing && !isDestroyed) {
                        clearExternalAppDataNow(initialTargetUrl)
                        if (currentAppId.isNotBlank()) {
                            sendBroadcast(
                                Intent(ACTION_APP_LOGOUT).apply {
                                    setPackage(packageName)
                                    putExtra(EXTRA_APP_ID, currentAppId)
                                }
                            )
                        }
                        finish()
                    }
                }, 120L)
            }
        }
    }

    private fun checkOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun injectPaidStatusAndLogoutHook(view: WebView?) {
        if (!isPaidApp || view == null) return
        val expMs = expiresAtMs
        val js = """
            (function() {
              try {
                var EXP_MS = $expMs;
                function formatStatus(exp) {
                  if (exp < 0) return { active: true, text: 'Account Active \u00b7 Lifetime' };
                  var diffMs = exp - Date.now();
                  if (diffMs <= 0) return { active: false, text: 'Access Expired' };
                  if (diffMs < 60000) {
                    var secs = Math.max(1, Math.ceil(diffMs / 1000));
                    return { active: true, text: 'Account Active \u00b7 ' + secs + 's remaining' };
                  }
                  if (diffMs < 3600000) {
                    var mins = Math.max(1, Math.ceil(diffMs / 60000));
                    return { active: true, text: 'Account Active \u00b7 ' + mins + ' ' + (mins === 1 ? 'minute' : 'minutes') + ' remaining' };
                  }
                  if (diffMs < 86400000) {
                    var hrs = Math.max(1, Math.ceil(diffMs / 3600000));
                    return { active: true, text: 'Account Active \u00b7 ' + hrs + ' ' + (hrs === 1 ? 'hour' : 'hours') + ' remaining' };
                  }
                  var days = Math.max(1, Math.ceil(diffMs / 86400000));
                  return { active: true, text: 'Account Active \u00b7 ' + days + ' ' + (days === 1 ? 'day' : 'days') + ' remaining' };
                }

                function isVisible(el) {
                  if (!el || !el.getBoundingClientRect) return false;
                  var rect = el.getBoundingClientRect();
                  if (rect.width <= 0 || rect.height <= 0) return false;
                  var st = window.getComputedStyle(el);
                  if (!st || st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') <= 0.02) return false;
                  return true;
                }

                function isLightBg(el) {
                  var cur = el;
                  while (cur && cur.nodeType === 1) {
                    var bg = window.getComputedStyle(cur).backgroundColor;
                    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
                      var m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
                      if (m) {
                        var alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
                        if (alpha > 0.15) {
                          var lum = 0.299 * parseInt(m[1], 10) + 0.587 * parseInt(m[2], 10) + 0.114 * parseInt(m[3], 10);
                          return lum > 140;
                        }
                      }
                    }
                    cur = cur.parentElement;
                  }
                  return true;
                }

                function findLogoutButtons() {
                  var results = [];
                  var seen = [];
                  var re = /^(log\s*out|logout|sign\s*out|signout)$/i;
                  var candidates = document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]');
                  for (var i = 0; i < candidates.length; i++) {
                    var el = candidates[i];
                    if (el.id === 'mexi-paid-status-wrap' || el.closest('#mexi-paid-status-wrap')) continue;
                    if (!isVisible(el)) continue;
                    var txt = (el.innerText || el.textContent || el.value || '').replace(/\s+/g, ' ').trim();
                    if (txt && txt.length <= 24 && re.test(txt)) {
                      results.push(el);
                      seen.push(el);
                    }
                  }
                  if (results.length === 0) {
                    var leaves = document.querySelectorAll('div, span, p');
                    for (var j = 0; j < leaves.length; j++) {
                      var leaf = leaves[j];
                      if (leaf.children.length > 2 || leaf.closest('#mexi-paid-status-wrap') || !isVisible(leaf)) continue;
                      var ltxt = (leaf.innerText || leaf.textContent || '').replace(/\s+/g, ' ').trim();
                      if (!ltxt || ltxt.length > 24 || !re.test(ltxt)) continue;
                      var clickable = leaf.closest('button, a, [role="button"]');
                      if (!clickable && leaf.parentElement && window.getComputedStyle(leaf.parentElement).cursor === 'pointer') {
                        clickable = leaf.parentElement;
                      }
                      if (!clickable) clickable = leaf;
                      if (seen.indexOf(clickable) === -1 && isVisible(clickable)) {
                        var cst = window.getComputedStyle(clickable);
                        if (cst && (cst.cursor === 'pointer' || clickable !== leaf || clickable.tagName === 'DIV')) {
                          results.push(clickable);
                          seen.push(clickable);
                        }
                      }
                    }
                  }
                  return results;
                }

                function applyBadgeTheme(pill, light, active) {
                  if (active) {
                    pill.style.background = light ? 'rgba(16, 185, 129, 0.11)' : 'rgba(16, 185, 129, 0.15)';
                    pill.style.border = light ? '1px solid rgba(16, 185, 129, 0.34)' : '1px solid rgba(16, 185, 129, 0.38)';
                    pill.style.color = light ? '#047857' : '#34D399';
                  } else {
                    pill.style.background = light ? 'rgba(239, 68, 68, 0.11)' : 'rgba(239, 68, 68, 0.16)';
                    pill.style.border = light ? '1px solid rgba(239, 68, 68, 0.34)' : '1px solid rgba(239, 68, 68, 0.38)';
                    pill.style.color = light ? '#B91C1C' : '#F87171';
                  }
                }

                function scanAndSync() {
                  var buttons = findLogoutButtons();
                  for (var i = 0; i < buttons.length; i++) {
                    var btn = buttons[i];
                    if (!btn.dataset.mexiLogoutHooked) {
                      btn.dataset.mexiLogoutHooked = '1';
                      btn.addEventListener('click', function() {
                        try {
                          if (window.MexiPaidUi && typeof window.MexiPaidUi.onInAppLogout === 'function') {
                            window.MexiPaidUi.onInAppLogout();
                          }
                        } catch (err) {}
                      }, true);
                    }
                  }

                  var existingWrap = document.getElementById('mexi-paid-status-wrap');
                  var primaryBtn = null;
                  for (var k = 0; k < buttons.length; k++) {
                    if (!buttons[k].closest('[role="dialog"], [aria-modal="true"]')) {
                      primaryBtn = buttons[k];
                      break;
                    }
                  }
                  if (!primaryBtn && buttons.length > 0) {
                    primaryBtn = buttons[0];
                  }

                  if (!primaryBtn) {
                    if (existingWrap && existingWrap.parentElement) {
                      existingWrap.parentElement.removeChild(existingWrap);
                    }
                    return;
                  }

                  var insertTarget = primaryBtn;
                  while (insertTarget.parentElement && insertTarget.parentElement !== document.body && insertTarget.parentElement !== document.documentElement) {
                    var pStyle = window.getComputedStyle(insertTarget.parentElement);
                    var isRowFlex = (pStyle.display === 'flex' || pStyle.display === 'inline-flex') &&
                      (pStyle.flexDirection === 'row' || pStyle.flexDirection === 'row-reverse');
                    if (isRowFlex || pStyle.display === 'inline' || pStyle.display === 'inline-block') {
                      insertTarget = insertTarget.parentElement;
                    } else {
                      break;
                    }
                  }

                  var parentEl = insertTarget.parentElement;
                  if (!parentEl) return;

                  var targetStyle = window.getComputedStyle(insertTarget);
                  var isFixedTarget = targetStyle.position === 'fixed';

                  var status = formatStatus(typeof window.__mexiPaidExpMs === 'number' ? window.__mexiPaidExpMs : EXP_MS);
                  var light = isLightBg(parentEl);

                  if (!existingWrap) {
                    existingWrap = document.createElement('div');
                    existingWrap.id = 'mexi-paid-status-wrap';
                    var pill = document.createElement('div');
                    pill.id = 'mexi-paid-status-pill';
                    pill.style.display = 'inline-flex';
                    pill.style.alignItems = 'center';
                    pill.style.gap = '7px';
                    pill.style.padding = '6px 14px';
                    pill.style.borderRadius = '9999px';
                    pill.style.fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
                    pill.style.fontSize = '12.5px';
                    pill.style.fontWeight = '600';
                    pill.style.lineHeight = '1.25';
                    pill.style.letterSpacing = '0.01em';
                    pill.style.fontVariantNumeric = 'tabular-nums';
                    pill.style.whiteSpace = 'nowrap';
                    pill.style.maxWidth = '100%';
                    pill.style.overflow = 'hidden';
                    pill.style.textOverflow = 'ellipsis';
                    pill.style.boxSizing = 'border-box';

                    var dot = document.createElement('span');
                    dot.style.width = '7px';
                    dot.style.height = '7px';
                    dot.style.borderRadius = '9999px';
                    dot.style.background = 'currentColor';
                    dot.style.flexShrink = '0';

                    var labelSpan = document.createElement('span');
                    labelSpan.id = 'mexi-paid-status-text';
                    labelSpan.style.overflow = 'hidden';
                    labelSpan.style.textOverflow = 'ellipsis';

                    pill.appendChild(dot);
                    pill.appendChild(labelSpan);
                    existingWrap.appendChild(pill);
                  }

                  if (isFixedTarget) {
                    var rect = insertTarget.getBoundingClientRect();
                    existingWrap.style.position = 'fixed';
                    existingWrap.style.left = '0';
                    existingWrap.style.right = '0';
                    existingWrap.style.bottom = Math.max(12, Math.round(window.innerHeight - rect.top + 10)) + 'px';
                    existingWrap.style.zIndex = '9999';
                    existingWrap.style.pointerEvents = 'none';
                    existingWrap.style.margin = '0';
                  } else {
                    existingWrap.style.position = 'static';
                    existingWrap.style.left = '';
                    existingWrap.style.right = '';
                    existingWrap.style.bottom = '';
                    existingWrap.style.zIndex = '';
                    existingWrap.style.pointerEvents = '';
                    existingWrap.style.margin = '10px 0 12px 0';
                  }
                  existingWrap.style.display = 'flex';
                  existingWrap.style.justifyContent = 'center';
                  existingWrap.style.alignItems = 'center';
                  existingWrap.style.width = '100%';
                  existingWrap.style.padding = '0 16px';
                  existingWrap.style.boxSizing = 'border-box';

                  var pillEl = existingWrap.querySelector('#mexi-paid-status-pill');
                  var textEl = existingWrap.querySelector('#mexi-paid-status-text');
                  if (pillEl) applyBadgeTheme(pillEl, light, status.active);
                  if (textEl && textEl.textContent !== status.text) {
                    textEl.textContent = status.text;
                  }

                  if (existingWrap.parentElement !== parentEl || existingWrap.nextElementSibling !== insertTarget) {
                    parentEl.insertBefore(existingWrap, insertTarget);
                  }
                }

                window.__mexiPaidExpMs = EXP_MS;
                window.__mexiPaidScan = scanAndSync;
                scanAndSync();

                if (!window.__mexiPaidInstalled) {
                  window.__mexiPaidInstalled = true;
                  var scheduled = false;
                  function scheduleScan() {
                    if (scheduled) return;
                    scheduled = true;
                    setTimeout(function() {
                      scheduled = false;
                      scanAndSync();
                    }, 90);
                  }
                  var obs = new MutationObserver(function(mutations) {
                    for (var m = 0; m < mutations.length; m++) {
                      var t = mutations[m].target;
                      if (t && t.nodeType === 1 && (t.id === 'mexi-paid-status-wrap' || (t.closest && t.closest('#mexi-paid-status-wrap')))) {
                        continue;
                      }
                      scheduleScan();
                      break;
                    }
                  });
                  if (document.body || document.documentElement) {
                    obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
                  }
                  setInterval(function() {
                    scanAndSync();
                  }, 1000);
                }
              } catch (e) {}
            })();
        """.trimIndent()
        view.evaluateJavascript(js, null)
    }

    private fun scheduleExpiryCheck(): Boolean {
        expiryRunnable?.let { mainHandler.removeCallbacks(it) }
        expiryRunnable = null
        val targetExpiry = expiresAtMs
        if (targetExpiry < 0L) return true
        val remaining = targetExpiry - System.currentTimeMillis()
        if (remaining <= 0L) {
            finish()
            return false
        }
        val runnable = object : Runnable {
            override fun run() {
                val left = expiresAtMs - System.currentTimeMillis()
                if (left <= 0L) {
                    finish()
                } else {
                    mainHandler.postDelayed(this, minOf(left + 30L, 86_400_000L))
                }
            }
        }
        expiryRunnable = runnable
        mainHandler.postDelayed(runnable, minOf(remaining + 30L, 86_400_000L))
        return true
    }

    private fun isMexiShellHost(host: String): Boolean {
        val clean = host.trim().lowercase()
        return clean == "ytrajesh210-netizen.github.io" ||
            clean.endsWith(".run.app") ||
            clean == "localhost"
    }

    private fun appSessionPrefKey(url: String): String {
        val parsed = runCatching { Uri.parse(url) }.getOrNull()
        val raw = "${parsed?.host.orEmpty()}${parsed?.path.orEmpty()}"
        return "app_gen_${raw.hashCode()}"
    }

    private fun markAppSessionCleaned(url: String) {
        val prefs = getSharedPreferences(PREFS_SESSIONS, Context.MODE_PRIVATE)
        val globalGen = prefs.getLong(KEY_LOGOUT_GEN, 0L)
        prefs.edit().putLong(appSessionPrefKey(url), globalGen).apply()
    }

    private fun clearExternalAppDataNow(targetUrl: String) {
        val web = webView
        val jsWipe = """
            try { sessionStorage.clear(); } catch(e) {}
            try {
                Object.keys(localStorage).forEach(function(k) {
                    if (k.indexOf('mexi_') !== 0 && k.indexOf('pocketdeck_') !== 0) {
                        localStorage.removeItem(k);
                    }
                });
            } catch(e) {}
            try {
                document.cookie.split(';').forEach(function(c) {
                    var eq = c.indexOf('=');
                    var name = (eq > -1 ? c.substr(0, eq) : c).trim();
                    if (name) {
                        document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
                    }
                });
            } catch(e) {}
            try {
                if (window.indexedDB && indexedDB.databases) {
                    indexedDB.databases().then(function(dbs) {
                        dbs.forEach(function(d) {
                            if (d && d.name && d.name.indexOf('firebase') !== 0) {
                                indexedDB.deleteDatabase(d.name);
                            }
                        });
                    });
                }
            } catch(e) {}
        """.trimIndent()
        if (web != null) {
            runCatching { web.evaluateJavascript(jsWipe, null) }
            runCatching { web.clearCache(true) }
        }
        val parsed = runCatching { Uri.parse(targetUrl) }.getOrNull()
        val host = parsed?.host.orEmpty()
        val scheme = parsed?.scheme.orEmpty()
        if (host.isNotBlank() && scheme.isNotBlank() && !isMexiShellHost(host)) {
            runCatching {
                WebStorage.getInstance().deleteOrigin("$scheme://$host")
            }
        }
        markAppSessionCleaned(targetUrl)
    }

    private fun loadTargetUrlCleanly(web: WebView, targetUrl: String) {
        if (needsInitialLogoutCleanup) {
            needsInitialLogoutCleanup = false
            val parsed = runCatching { Uri.parse(targetUrl) }.getOrNull()
            val host = parsed?.host.orEmpty()
            val scheme = parsed?.scheme.orEmpty()
            if (host.isNotBlank() && scheme.isNotBlank() && !isMexiShellHost(host)) {
                runCatching {
                    WebStorage.getInstance().deleteOrigin("$scheme://$host")
                }
            }
            markAppSessionCleaned(targetUrl)
            val quotedUrl = JSONObject.quote(targetUrl)
            val cleanupHtml = """
                <!doctype html>
                <html><head><meta charset="utf-8"></head>
                <body style="background:#0A0C10;margin:0;">
                <script>
                  try { sessionStorage.clear(); } catch(e) {}
                  try {
                    Object.keys(localStorage).forEach(function(k) {
                      if (k.indexOf('mexi_') !== 0 && k.indexOf('pocketdeck_') !== 0) {
                        localStorage.removeItem(k);
                      }
                    });
                  } catch(e) {}
                  try {
                    document.cookie.split(';').forEach(function(c) {
                      var eq = c.indexOf('=');
                      var name = (eq > -1 ? c.substr(0, eq) : c).trim();
                      if (name) {
                        document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
                      }
                    });
                  } catch(e) {}
                  try {
                    if (window.indexedDB && indexedDB.databases) {
                      indexedDB.databases().then(function(dbs) {
                        dbs.forEach(function(d) {
                          if (d && d.name && d.name.indexOf('firebase') !== 0) {
                            indexedDB.deleteDatabase(d.name);
                          }
                        });
                      }).catch(function(){}).finally(function() {
                        window.location.replace($quotedUrl);
                      });
                    } else {
                      window.location.replace($quotedUrl);
                    }
                  } catch(e) {
                    window.location.replace($quotedUrl);
                  }
                </script>
                </body></html>
            """.trimIndent()
            web.loadDataWithBaseURL(targetUrl, cleanupHtml, "text/html", "utf-8", targetUrl)
            return
        }
        web.loadUrl(targetUrl)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.decorView.setBackgroundColor(Color.parseColor("#0A0C10"))
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )

        val initialUrl = intent.getStringExtra(EXTRA_URL)?.trim().orEmpty()
        initialTargetUrl = initialUrl
        expiresAtMs = intent.getLongExtra(EXTRA_EXPIRES_AT, -1L)
        isPaidApp = intent.getBooleanExtra(EXTRA_IS_PAID, false)
        currentAppId = intent.getStringExtra(EXTRA_APP_ID)?.trim().orEmpty()

        if (initialUrl.isBlank() || !scheduleExpiryCheck()) {
            finish()
            return
        }

        val prefs = getSharedPreferences(PREFS_SESSIONS, Context.MODE_PRIVATE)
        val globalGen = prefs.getLong(KEY_LOGOUT_GEN, 0L)
        val appGen = prefs.getLong(appSessionPrefKey(initialUrl), 0L)
        needsInitialLogoutCleanup = globalGen > appGen

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action == ACTION_FORCE_CLOSE) {
                    val shouldClear = intent.getBooleanExtra(EXTRA_CLEAR_SESSION, false)
                    if (shouldClear) {
                        clearExternalAppDataNow(initialTargetUrl)
                    }
                    finish()
                }
            }
        }
        forceCloseReceiver = receiver
        ContextCompat.registerReceiver(
            this,
            receiver,
            IntentFilter(ACTION_FORCE_CLOSE),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        val density = resources.displayMetrics.density
        val edgeWidthPx = 18f * density
        val swipeThresholdPx = 40f * density
        val progressHeightPx = (2f * density).toInt().coerceAtLeast(1)

        val rootLayout = SwipeBackFrameLayout(
            context = this,
            edgeWidthPx = edgeWidthPx,
            swipeThresholdPx = swipeThresholdPx,
            onSwipeBack = { handleBackNavigation() }
        ).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0A0C10"))
        }

        val verticalHost = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0A0C10"))
        }


        val statusBarSpacer = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0
            )
            setBackgroundColor(Color.parseColor("#0A0C10"))
        }

        val navBarSpacer = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0
            )
            setBackgroundColor(Color.parseColor("#0A0C10"))
        }

        val webContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            setBackgroundColor(Color.parseColor("#0A0C10"))
        }

        val progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                progressHeightPx,
                Gravity.TOP
            )
            max = 100
            progress = 0
            visibility = View.GONE
            val bg = ColorDrawable(Color.TRANSPARENT)
            val fill = ClipDrawable(
                ColorDrawable(Color.parseColor("#818CF8")),
                Gravity.START,
                ClipDrawable.HORIZONTAL
            )
            progressDrawable = LayerDrawable(arrayOf(bg, fill)).apply {
                setId(0, android.R.id.background)
                setId(1, android.R.id.progress)
            }
        }

        val retryBtn = Button(this).apply {
            text = "Try Again"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#5458F7"))
                cornerRadius = 14f * density
            }
            val pH = (20 * density).toInt()
            val pV = (10 * density).toInt()
            setPadding(pH, pV, pH, pV)
        }

        val offlineOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0A0C10"))
            val hPad = (28 * density).toInt()
            setPadding(hPad, hPad, hPad, hPad)
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            visibility = if (checkOnline()) View.GONE else View.VISIBLE

            val titleView = TextView(context).apply {
                text = "You're Offline"
                setTextColor(Color.WHITE)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
                gravity = Gravity.CENTER
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            }
            val descView = TextView(context).apply {
                text = "No internet connection detected. Turn on Wi-Fi or mobile data to continue."
                setTextColor(Color.parseColor("#94A3B8"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                gravity = Gravity.CENTER
                setPadding(0, (10 * density).toInt(), 0, (22 * density).toInt())
            }
            val btnRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
            }
            val backBtn = Button(context).apply {
                text = "Back"
                isAllCaps = false
                setTextColor(Color.parseColor("#CBD5E1"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#171E2E"))
                    cornerRadius = 14f * density
                }
                val pH = (18 * density).toInt()
                val pV = (10 * density).toInt()
                setPadding(pH, pV, pH, pV)
                setOnClickListener { finish() }
            }
            val spacer = View(context).apply {
                layoutParams = LinearLayout.LayoutParams((10 * density).toInt(), 1)
            }
            btnRow.addView(retryBtn)
            btnRow.addView(spacer)
            btnRow.addView(backBtn)

            addView(titleView)
            addView(descView)
            addView(btnRow)
        }

        val syncOfflineUi: (Boolean) -> Unit = { online ->
            val blocked = !online || pageLoadFailed
            offlineOverlay.visibility = if (blocked) View.VISIBLE else View.GONE
            webView?.visibility = if (blocked) View.GONE else View.VISIBLE
            if (blocked) {
                progressBar.visibility = View.GONE
            }
        }

        val retryAction = {
            if (checkOnline()) {
                pageLoadFailed = false
                syncOfflineUi(true)
                val current = webView
                if (current != null) {
                    if (current.url.isNullOrBlank()) {
                        loadTargetUrlCleanly(current, initialUrl)
                    } else {
                        current.reload()
                    }
                }
            } else {
                syncOfflineUi(false)
            }
        }

        retryBtn.setOnClickListener { retryAction() }

        val web = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            visibility = if (checkOnline()) View.VISIBLE else View.GONE
            isFocusable = true
            isFocusableInTouchMode = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                defaultFocusHighlightEnabled = false
            }
            descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS
            setBackgroundColor(Color.WHITE)
            setOnTouchListener { view, event ->
                if (event.action == MotionEvent.ACTION_DOWN) {
                    if (!view.isFocusable) view.isFocusable = true
                    if (!view.isFocusableInTouchMode) view.isFocusableInTouchMode = true
                    if (!view.hasFocus()) {
                        view.requestFocus()
                    }
                }
                false
            }

            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.setSupportZoom(true)
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(false)
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.mediaPlaybackRequiresUserGesture = false
            settings.setGeolocationEnabled(true)
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                settings.safeBrowsingEnabled = true
            }
            settings.userAgentString = settings.userAgentString
                .replace("; wv", "")
                .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")

            val currentWebView = this
            CookieManager.getInstance().apply {
                setAcceptCookie(true)
                setAcceptThirdPartyCookies(currentWebView, true)
            }

            addJavascriptInterface(MexiBarBridge(), "MexiBarUi")
            if (isPaidApp) {
                addJavascriptInterface(MexiPaidBridge(), "MexiPaidUi")
            }

            ViewCompat.setOnApplyWindowInsetsListener(this) { _, windowInsets ->
                WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .build()
            }

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val targetUri = request?.url ?: return false
                    val scheme = targetUri.scheme?.lowercase()
                    val host = targetUri.host?.lowercase() ?: ""
                    val isWhatsappHttp = (scheme == "http" || scheme == "https") &&
                        (host == "wa.me" || host == "api.whatsapp.com" || host == "chat.whatsapp.com")
                    if ((scheme == "http" || scheme == "https") && !isWhatsappHttp) {
                        return false
                    }
                    WebViewPlatformSupport.openExternalUri(this@ExternalWebViewActivity, targetUri)
                    return true
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    progressBar.visibility = View.VISIBLE
                    lastAppliedTopColor = 0
                    lastAppliedBottomColor = 0
                }

                override fun onPageCommitVisible(view: WebView?, url: String?) {
                    super.onPageCommitVisible(view, url)
                    injectPaidStatusAndLogoutHook(view)
                    hideOmarThingSections(view)
                    syncSystemBarsToPage(view, forceReset = true)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    progressBar.visibility = View.GONE
                    injectPaidStatusAndLogoutHook(view)
                    hideOmarThingSections(view)
                    syncSystemBarsToPage(view)
                    mainHandler.postDelayed({ syncSystemBarsToPage(view) }, 250L)
                    mainHandler.postDelayed({ syncSystemBarsToPage(view) }, 800L)
                    mainHandler.postDelayed({ syncSystemBarsToPage(view) }, 1800L)
                }

                override fun doUpdateVisitedHistory(
                    view: WebView?,
                    url: String?,
                    isReload: Boolean
                ) {
                    super.doUpdateVisitedHistory(view, url, isReload)
                    syncSystemBarsToPage(view)
                    mainHandler.postDelayed({ syncSystemBarsToPage(view) }, 300L)
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    super.onReceivedError(view, request, error)
                    if (request?.isForMainFrame == true) {
                        pageLoadFailed = true
                        syncOfflineUi(checkOnline())
                    }
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                }

                override fun onPermissionRequest(request: PermissionRequest?) {
                    if (request == null) return
                    mainHandler.post {
                        if (!isFinishing && !isDestroyed) {
                            handleWebViewPermissionRequest(request)
                        } else {
                            runCatching { request.deny() }
                        }
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                    if (pendingPermissionRequest === request) {
                        pendingPermissionRequest = null
                    }
                }

                override fun onGeolocationPermissionsShowPrompt(
                    origin: String?,
                    callback: GeolocationPermissions.Callback?
                ) {
                    if (origin.isNullOrBlank() || callback == null) return
                    mainHandler.post {
                        if (!isFinishing && !isDestroyed) {
                            handleGeolocationRequest(origin, callback)
                        } else {
                            runCatching { callback.invoke(origin, false, false) }
                        }
                    }
                }

                override fun onGeolocationPermissionsHidePrompt() {
                    pendingGeolocationCallback = null
                    pendingGeolocationOrigin = null
                }

                override fun onShowCustomView(
                    view: View?,
                    callback: CustomViewCallback?
                ) {
                    if (view == null) return
                    if (customVideoView != null) {
                        runCatching { callback?.onCustomViewHidden() }
                        return
                    }
                    customVideoView = view
                    customVideoCallback = callback
                    view.keepScreenOn = true
                    view.setBackgroundColor(Color.BLACK)
                    (window.decorView as? ViewGroup)?.addView(
                        view,
                        ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    )
                    val ctrl = WindowCompat.getInsetsController(window, window.decorView)
                    ctrl.systemBarsBehavior =
                        androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    ctrl.hide(WindowInsetsCompat.Type.systemBars())
                }

                override fun onHideCustomView() {
                    exitFullscreenVideo()
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    pendingFilePathCallback?.onReceiveValue(null)
                    val callback = filePathCallback ?: return false
                    pendingFilePathCallback = callback
                    pendingFileChooserParams = fileChooserParams
                    if (fileChooserParams?.isCaptureEnabled == true && !WebViewPlatformSupport.isCameraGranted(this@ExternalWebViewActivity)) {
                        captureCameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                        return true
                    }
                    return launchFileChooserWithCamera(
                        fileChooserParams,
                        fileChooserParams?.isCaptureEnabled == true
                    )
                }
            }

            WebViewPlatformSupport.attachDownloadListener(this@ExternalWebViewActivity, this)

            if (checkOnline()) {
                loadTargetUrlCleanly(this, initialUrl)
            }
        }

        rootLayoutRef = rootLayout
        verticalHostRef = verticalHost
        webContainerRef = webContainer
        statusBarSpacerRef = statusBarSpacer
        navBarSpacerRef = navBarSpacer
        webView = web
        web.setOnScrollChangeListener { _, _, _, _, _ ->
            val now = System.currentTimeMillis()
            if (now - lastScrollBarSyncMs >= 220L) {
                lastScrollBarSyncMs = now
                syncSystemBarsToPage(web)
            }
        }
        webContainer.addView(web)
        webContainer.addView(progressBar)
        webContainer.addView(offlineOverlay)
        verticalHost.addView(statusBarSpacer)
        verticalHost.addView(webContainer)
        verticalHost.addView(navBarSpacer)
        rootLayout.addView(verticalHost)

        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { view, windowInsets ->
            val sysInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.setPadding(sysInsets.left, 0, sysInsets.right, 0)
            (statusBarSpacer.layoutParams as? LinearLayout.LayoutParams)?.let { lp ->
                if (lp.height != sysInsets.top) {
                    lp.height = sysInsets.top
                    statusBarSpacer.layoutParams = lp
                }
            }
            (navBarSpacer.layoutParams as? LinearLayout.LayoutParams)?.let { lp ->
                if (lp.height != sysInsets.bottom) {
                    lp.height = sysInsets.bottom
                    navBarSpacer.layoutParams = lp
                }
            }
            WindowInsetsCompat.Builder(windowInsets)
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build()
        }

        setContentView(rootLayout)

        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        connectivityManager = cm
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                mainHandler.post {
                    if (pageLoadFailed || webView?.url.isNullOrBlank()) {
                        retryAction()
                    } else {
                        syncOfflineUi(true)
                    }
                }
            }

            override fun onLost(network: Network) {
                mainHandler.post {
                    syncOfflineUi(checkOnline())
                }
            }

            override fun onCapabilitiesChanged(
                network: Network,
                networkCapabilities: NetworkCapabilities
            ) {
                mainHandler.post {
                    val online = networkCapabilities.hasCapability(
                        NetworkCapabilities.NET_CAPABILITY_INTERNET
                    )
                    if (online && (pageLoadFailed || webView?.url.isNullOrBlank())) {
                        retryAction()
                    } else {
                        syncOfflineUi(online)
                    }
                }
            }
        }
        networkCallback = callback
        if (cm != null) {
            runCatching {
                val req = NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()
                cm.registerNetworkCallback(req, callback)
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                handleBackNavigation()
            }
        })
    }

    private fun handleBackNavigation() {
        if (customVideoView != null) {
            exitFullscreenVideo()
            return
        }
        val web = webView
        if (web != null && web.visibility == View.VISIBLE && web.canGoBack()) {
            web.goBack()
        } else {
            finish()
        }
    }

    override fun onResume() {
        super.onResume()
        scheduleExpiryCheck()
        injectPaidStatusAndLogoutHook(webView)
        hideOmarThingSections(webView)
        syncSystemBarsToPage(webView)
    }

    override fun onDestroy() {
        expiryRunnable?.let { mainHandler.removeCallbacks(it) }
        expiryRunnable = null

        forceCloseReceiver?.let { receiver ->
            runCatching { unregisterReceiver(receiver) }
        }
        forceCloseReceiver = null

        pendingPermissionRequest?.let { req ->
            runCatching { req.deny() }
        }
        pendingPermissionRequest = null

        val geoCb = pendingGeolocationCallback
        val geoOrigin = pendingGeolocationOrigin
        if (geoCb != null && geoOrigin != null) {
            runCatching { geoCb.invoke(geoOrigin, false, false) }
        }
        pendingGeolocationCallback = null
        pendingGeolocationOrigin = null

        exitFullscreenVideo()
        pendingFilePathCallback?.onReceiveValue(null)
        pendingFilePathCallback = null
        pendingFileChooserParams = null
        pendingCameraCapture = null

        val cm = connectivityManager
        val cb = networkCallback
        if (cm != null && cb != null) {
            runCatching { cm.unregisterNetworkCallback(cb) }
        }
        networkCallback = null
        connectivityManager = null

        webView?.let { web ->
            ViewCompat.setOnApplyWindowInsetsListener(web, null)
            runCatching { web.removeJavascriptInterface("MexiBarUi") }
            runCatching { web.removeJavascriptInterface("MexiPaidUi") }
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        webView = null
        rootLayoutRef = null
        verticalHostRef = null
        webContainerRef = null
        statusBarSpacerRef = null
        navBarSpacerRef = null
        super.onDestroy()
    }

    companion object {
        const val ACTION_FORCE_CLOSE = "com.pocketdeck.app.ACTION_FORCE_CLOSE_EXTERNAL"
        const val ACTION_APP_LOGOUT = "com.pocketdeck.app.ACTION_EXTERNAL_APP_LOGOUT"
        const val EXTRA_APP_ID = "extra_app_id"
        const val EXTRA_CLEAR_SESSION = "extra_clear_session"
        const val PREFS_SESSIONS = "mexi_external_sessions"
        const val KEY_LOGOUT_GEN = "global_logout_gen"

        private const val EXTRA_TITLE = "extra_title"
        private const val EXTRA_URL = "extra_url"
        private const val EXTRA_EXPIRES_AT = "extra_expires_at"
        private const val EXTRA_IS_PAID = "extra_is_paid"

        fun launch(
            context: Context,
            title: String,
            url: String,
            expiresAtMs: Long = -1L,
            isPaid: Boolean = false,
            appId: String = ""
        ) {
            if (url.isBlank()) return
            val intent = Intent(context, ExternalWebViewActivity::class.java).apply {
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_URL, url)
                putExtra(EXTRA_EXPIRES_AT, expiresAtMs)
                putExtra(EXTRA_IS_PAID, isPaid)
                putExtra(EXTRA_APP_ID, appId)
            }
            context.startActivity(intent)
        }
    }
}
