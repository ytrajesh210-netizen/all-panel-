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
        pendingFilePathCallback = null
        if (callback != null) {
            val uris = runCatching {
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            }.getOrNull()
            callback.onReceiveValue(uris)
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

    private fun injectTelegramBlur(view: WebView?) {
        if (view == null) return
        val js = """
            (function() {
              try {
                var STYLE_ID = 'mexi-tg-blur-style';
                if (!document.getElementById(STYLE_ID)) {
                  var st = document.createElement('style');
                  st.id = STYLE_ID;
                  st.textContent =
                    'a[href*="t.me/" i], a[href*="telegram.me/" i], a[href*="telegram.dog/" i], a[href^="tg:" i], a[href*="telegram.org" i], [data-mexi-tg-blurred="1"], [data-mexi-focus-blur="1"] {' +
                    ' filter: blur(10px) !important;' +
                    ' -webkit-filter: blur(10px) !important;' +
                    ' pointer-events: none !important;' +
                    ' user-select: none !important;' +
                    ' -webkit-user-select: none !important;' +
                    ' cursor: default !important;' +
                    '}' +
                    ' [data-mexi-green-btn="1"] {' +
                    ' background: #10B981 !important;' +
                    ' background-color: #10B981 !important;' +
                    ' background-image: none !important;' +
                    ' border-color: #059669 !important;' +
                    ' color: #FFFFFF !important;' +
                    ' box-shadow: 0 4px 14px rgba(16, 185, 129, 0.28) !important;' +
                    '}' +
                    ' [data-mexi-green-btn="1"] *, [data-mexi-green-btn="1"] svg {' +
                    ' color: #FFFFFF !important;' +
                    '}' +
                    ' [data-mexi-green-btn="1"] svg[fill="none"], [data-mexi-green-btn="1"] svg[fill="none"] * {' +
                    ' fill: none !important;' +
                    ' stroke: #FFFFFF !important;' +
                    '}' +
                    ' [data-mexi-green-btn="1"] svg:not([fill="none"]) {' +
                    ' fill: #FFFFFF !important;' +
                    '}';
                  (document.head || document.documentElement).appendChild(st);
                }

                var tgHrefRe = /^(tg:|https?:\/\/(www\.)?(t\.me|telegram\.me|telegram\.dog|telegram\.org)\b)/i;
                var tgTextStrictRe = /\b(join\s+(our\s+)?telegram(\s+channel)?|telegram\s+channel)\b/i;
                var tgShortLinkRe = /^(join\s+(our\s+)?telegram(\s+channel)?|telegram(\s+channel)?)\s*[\u2190-\u21ff\u2700-\u27bf\ufe0f]*$/i;
                var forbiddenTags = { BODY: 1, HTML: 1, MAIN: 1, HEADER: 1, NAV: 1, FOOTER: 1 };
                var skipTags = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, NOSCRIPT: 1, HEAD: 1 };
                var bannedFocusRe = /\b(join\s+(our\s+)?telegram|telegram\s+channel|developer\s+api|how\s+to\s+watch|how\s+it\s+works|live\s+viewer\s+features|what\s+this\s+tool\s+does|send\s+feedback|buy\s+me\s+a\s+coffee|catppuccin|ros[\u00e9e]\s+pine|made\s+with|independent\s+tool|not\s+affiliated|terms\s+of\s+service|privacy\s+policy|disclaimer|anonymous\s*,\s*no\s*login|real\s*chat\s*&\s*gifts|past\s*live\s*replays|enter\s+the\s+username\.)\b/i;
                var actionBtnRe = /\b(watch\s*live|view\s*stories|view\s*highlights|fetch\s*data|lookup|search|download|analyze|track|check|get\s*info|submit|go)\b/i;
                var nonActionBtnRe = /\b(developer\s*api|telegram|feedback|api\s*key|copy|paste|clear|history|theme|close|cancel|contact|tools)\b/i;
                var resultsHintRe = /\b(enter a (tiktok )?username|click fetch data|fetch data|hit watch live|open their live|results|profile|followers|following|likes|bio|stories|highlights|live|replays|chat|gifts|loading|searching|fetching|not found|offline|no live|no stories)\b/i;
                var enterLabelRe = /^enter\s+(a\s+)?(tiktok\s+)?username\s*:?$/i;

                var activeKeepList = [];

                function cleanText(el) {
                  return (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
                }

                function isVisible(el) {
                  if (!el || !el.getBoundingClientRect) return false;
                  var r = el.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  var cs = window.getComputedStyle(el);
                  if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
                  return true;
                }

                function isOmarThingPage() {
                  try {
                    var host = (window.location.hostname || '').toLowerCase();
                    var href = (window.location.href || '').toLowerCase();
                    if (host.indexOf('omar-thing') !== -1 || href.indexOf('omar-thing') !== -1) return true;
                    var title = (document.title || '').toLowerCase();
                    if (title.indexOf('omar-thing') !== -1) return true;
                    var bodyText = (document.body ? (document.body.innerText || '') : '').slice(0, 1200).toLowerCase();
                    if (bodyText.indexOf('omar-thing') !== -1) return true;
                  } catch (e) {}
                  return false;
                }

                function isProtectedKeep(el) {
                  if (!el || el.nodeType !== 1) return false;
                  if (el.id === 'mexi-paid-status-wrap') return true;
                  if (el.closest && el.closest('#mexi-paid-status-wrap')) return true;
                  if (el.getAttribute && (el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal') === 'true')) return true;
                  if (el.closest && el.closest('[role="dialog"], [aria-modal="true"]')) return true;
                  return false;
                }

                function isInsideOrEqual(el, list) {
                  for (var i = 0; i < list.length; i++) {
                    var item = list[i];
                    if (el === item) return true;
                    if (item && item.contains && item.contains(el)) return true;
                  }
                  return false;
                }

                function containsAny(el, list) {
                  for (var i = 0; i < list.length; i++) {
                    var item = list[i];
                    if (el === item) return true;
                    if (el && el.contains && el.contains(item)) return true;
                  }
                  return false;
                }

                function setFocusBlur(el) {
                  if (!el || el.nodeType !== 1) return;
                  if (skipTags[el.tagName]) return;
                  if (el === document.body || el === document.documentElement) return;
                  if (isProtectedKeep(el)) return;
                  if (isInsideOrEqual(el, activeKeepList)) return;
                  if (containsAny(el, activeKeepList)) return;
                  if (el.getAttribute('data-mexi-focus-blur') === '1') return;
                  el.setAttribute('data-mexi-focus-blur', '1');
                  el.setAttribute('aria-hidden', 'true');
                  el.style.setProperty('filter', 'blur(10px)', 'important');
                  el.style.setProperty('-webkit-filter', 'blur(10px)', 'important');
                  el.style.setProperty('pointer-events', 'none', 'important');
                  el.style.setProperty('user-select', 'none', 'important');
                  el.style.setProperty('-webkit-user-select', 'none', 'important');
                  el.style.setProperty('cursor', 'default', 'important');
                }

                function clearFocusBlur(el) {
                  if (!el || el.nodeType !== 1) return;
                  if (el.getAttribute('data-mexi-focus-blur') !== '1') return;
                  el.removeAttribute('data-mexi-focus-blur');
                  el.removeAttribute('aria-hidden');
                  el.style.removeProperty('filter');
                  el.style.removeProperty('-webkit-filter');
                  el.style.removeProperty('pointer-events');
                  el.style.removeProperty('user-select');
                  el.style.removeProperty('-webkit-user-select');
                  el.style.removeProperty('cursor');
                }

                function isMainToolInput(inp) {
                  if (!inp || !isVisible(inp)) return false;
                  var t = (inp.getAttribute('type') || 'text').toLowerCase();
                  if (t === 'hidden' || t === 'checkbox' || t === 'radio' || t === 'submit' || t === 'button' || t === 'password') return false;
                  if (inp.closest && inp.closest('header, nav, footer, [role="dialog"], [aria-modal="true"]')) return false;
                  var ph = ((inp.getAttribute('placeholder') || '') + ' ' + (inp.getAttribute('aria-label') || '') + ' ' + (inp.getAttribute('name') || '')).toLowerCase();
                  if (ph.indexOf('feedback') !== -1 || ph.indexOf('message') !== -1) return false;
                  if (ph.indexOf('api') !== -1 && ph.indexOf('key') !== -1) return false;
                  return true;
                }

                function findBestInput() {
                  var inputs = document.querySelectorAll('input');
                  var fallback = null;
                  for (var i = 0; i < inputs.length; i++) {
                    var inp = inputs[i];
                    if (!isMainToolInput(inp)) continue;
                    var ph = ((inp.getAttribute('placeholder') || '') + ' ' + (inp.getAttribute('aria-label') || '') + ' ' + (inp.getAttribute('name') || '')).toLowerCase();
                    if (ph.indexOf('username') !== -1 || ph.indexOf('osint') !== -1 || ph.indexOf('tiktok') !== -1 || ph.indexOf('user') !== -1 || ph.indexOf('id') !== -1) {
                      return inp;
                    }
                    if (!fallback) fallback = inp;
                  }
                  return fallback;
                }

                function isActionButtonCandidate(btn) {
                  if (!btn || !isVisible(btn)) return false;
                  if (btn.closest && btn.closest('header, nav, footer, [role="dialog"], [aria-modal="true"]')) return false;
                  var bt = cleanText(btn);
                  if (!bt || bt.length > 36) return false;
                  if (!actionBtnRe.test(bt)) return false;
                  if (nonActionBtnRe.test(bt)) return false;
                  return true;
                }

                function containsBannedSection(el) {
                  if (!el || el.nodeType !== 1) return false;
                  if (el.tagName === 'HEADER' || el.tagName === 'NAV' || el.tagName === 'FOOTER') return true;
                  var t = cleanText(el);
                  if (!t) return false;
                  if (enterLabelRe.test(t)) return true;
                  if (bannedFocusRe.test(t) && t.length > 10) return true;
                  if (/^\s*faq\s*$/i.test(t)) return true;
                  if (el.querySelector && el.querySelector('textarea')) return true;
                  if (t.length <= 220 && el.querySelector && el.querySelector('a[href*="t.me/" i], a[href*="telegram.me/" i], a[href*="telegram.dog/" i], a[href^="tg:" i]')) return true;
                  return false;
                }

                function isAdElement(el) {
                  if (!el || el.nodeType !== 1) return false;
                  var meta = ((el.id || '') + ' ' + (el.className || '')).toString().toLowerCase();
                  if (/(^|[\s_-])(ad|ads|adsense|adslot|advert|banner-ad|sponsor|glia|gliastudios)([\s_-]|$)/i.test(meta)) return true;
                  if (el.tagName === 'INS' && el.className && el.className.toString().indexOf('adsbygoogle') !== -1) return true;
                  if (el.hasAttribute && (el.hasAttribute('data-google-query-id') || el.hasAttribute('data-ad-client') || el.hasAttribute('data-ad-slot'))) return true;
                  if (el.tagName === 'IFRAME') {
                    var src = (el.getAttribute('src') || '').toLowerCase();
                    if (src.indexOf('doubleclick') !== -1 || src.indexOf('googlesyndication') !== -1 || src.indexOf('adservice') !== -1 || src.indexOf('gliastudios') !== -1) return true;
                  }
                  if (el.querySelector && el.querySelector('ins.adsbygoogle, [data-google-query-id], iframe[src*="doubleclick" i], iframe[src*="googlesyndication" i]')) {
                    var qt = cleanText(el);
                    if (!qt || qt.length < 260) return true;
                  }
                  var t = cleanText(el);
                  if (t && (/\|\s*ad\b/i.test(t) || /powered\s+by\s+gliastudios/i.test(t) || /google\s+ai\s+studio/i.test(t))) return true;
                  return false;
                }

                function isApiKeyRowEl(el) {
                  if (!el || el.nodeType !== 1) return false;
                  var t = cleanText(el);
                  if (!t || t.length > 120) return false;
                  return /api\s*key/i.test(t) && !/developer\s*api/i.test(t);
                }

                function isResultsBoxEl(el) {
                  if (!el || el.nodeType !== 1) return false;
                  if (isAdElement(el) || containsBannedSection(el)) return false;
                  if (el.querySelector && el.querySelector('video, canvas')) return true;
                  var t = cleanText(el);
                  if (t && resultsHintRe.test(t)) return true;
                  var r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                  if (r && r.height >= 100 && r.width >= 180) return true;
                  return false;
                }

                function runOmarThingFocusBlur() {
                  var input = findBestInput();
                  if (!input) {
                    activeKeepList = [];
                    return false;
                  }

                  var inputRawRect = input.getBoundingClientRect();
                  var actionBtn = null;
                  var allBtns = document.querySelectorAll('button, [role="button"]');
                  var bestScore = 99999;
                  for (var bi = 0; bi < allBtns.length; bi++) {
                    var btn = allBtns[bi];
                    if (!isActionButtonCandidate(btn)) continue;
                    if (btn.contains && btn.contains(input)) continue;
                    var br = btn.getBoundingClientRect();
                    var vGap = br.top - inputRawRect.bottom;
                    var sameRow = Math.abs(br.top - inputRawRect.top) < 60 && br.left >= inputRawRect.left - 12;
                    var stackedBelow = br.top >= inputRawRect.top - 12 && vGap >= -80 && vGap < 260;
                    if (!sameRow && !stackedBelow) continue;
                    var score = sameRow ? Math.abs(br.left - inputRawRect.right) : (Math.max(0, vGap) + 40);
                    if (score < bestScore) {
                      bestScore = score;
                      actionBtn = btn;
                    }
                  }

                  // Climb from <input> to include its prefix (@/search icon) and trailing history/paste buttons,
                  // stopping before the action button, any banned section, or the "ENTER USERNAME" label.
                  var inputBlock = input;
                  var cur = input.parentElement;
                  for (var d = 0; d < 4 && cur && cur !== document.body && cur !== document.documentElement; d++) {
                    if (actionBtn && cur.contains && cur.contains(actionBtn)) break;
                    if (containsBannedSection(cur)) break;
                    var txt = cleanText(cur);
                    if (txt && txt.length > 80) break;
                    var r = cur.getBoundingClientRect ? cur.getBoundingClientRect() : null;
                    if (r && r.height > 96) break;
                    var hasOtherAction = false;
                    var subBtns = cur.querySelectorAll ? cur.querySelectorAll('button, [role="button"]') : [];
                    for (var sb = 0; sb < subBtns.length; sb++) {
                      if (isActionButtonCandidate(subBtns[sb])) {
                        hasOtherAction = true;
                        break;
                      }
                    }
                    if (hasOtherAction) break;
                    inputBlock = cur;
                    cur = cur.parentElement;
                  }

                  var keepList = [];
                  function addKeep(node) {
                    if (!node || node.nodeType !== 1) return;
                    if (node === document.body || node === document.documentElement) return;
                    if (keepList.indexOf(node) === -1) keepList.push(node);
                  }

                  addKeep(inputBlock);
                  if (actionBtn) addKeep(actionBtn);

                  // Find the highest single-row wrapper containing inputBlock (+ actionBtn if present)
                  // without capturing unrelated headings/results above or below.
                  var rowAnchor = inputBlock;
                  if (actionBtn) {
                    var p = inputBlock;
                    while (p && p !== document.body && p !== document.documentElement) {
                      if (p.contains && p.contains(actionBtn)) {
                        rowAnchor = p;
                        break;
                      }
                      p = p.parentElement;
                    }
                  }

                  // Scan siblings right after rowAnchor (walking up if rowAnchor is tightly wrapped
                  // with no next sibling yet) to keep the optional API key row and main results/player box.
                  var foundResults = false;
                  var scanAnchor = rowAnchor;
                  for (var up = 0; up < 4 && scanAnchor && scanAnchor !== document.body && scanAnchor !== document.documentElement && !foundResults; up++) {
                    var sib = scanAnchor.nextElementSibling;
                    var steps = 0;
                    while (sib && steps < 5) {
                      if (skipTags[sib.tagName]) {
                        sib = sib.nextElementSibling;
                        continue;
                      }
                      if (isAdElement(sib) || containsBannedSection(sib)) {
                        foundResults = true;
                        break;
                      }
                      var sTxt = cleanText(sib);
                      var sRect = sib.getBoundingClientRect ? sib.getBoundingClientRect() : null;
                      if (!sTxt && sRect && sRect.height < 40 && !(sib.querySelector && sib.querySelector('video, canvas, img, svg'))) {
                        sib = sib.nextElementSibling;
                        steps++;
                        continue;
                      }
                      if (isApiKeyRowEl(sib)) {
                        addKeep(sib);
                        sib = sib.nextElementSibling;
                        steps++;
                        continue;
                      }
                      if (isResultsBoxEl(sib)) {
                        addKeep(sib);
                        foundResults = true;
                        break;
                      }
                      // Stop on any unknown section right after the control row so we don't leak unrelated content.
                      break;
                    }
                    if (!foundResults) {
                      if (scanAnchor.parentElement && scanAnchor.parentElement !== document.body && !containsBannedSection(scanAnchor.parentElement)) {
                        scanAnchor = scanAnchor.parentElement;
                      } else {
                        break;
                      }
                    }
                  }

                  activeKeepList = keepList;
                  if (keepList.length === 0) return false;

                  // Collect strict ANCESTORS only (NEVER include keepList items themselves!),
                  // otherwise children INSIDE inputBlock / actionBtn / resultsBox would get blurred.
                  var ancestorKeep = [];
                  for (var ki = 0; ki < keepList.length; ki++) {
                    var ancNode = keepList[ki].parentElement;
                    while (ancNode && ancNode !== document.documentElement) {
                      if (ancestorKeep.indexOf(ancNode) === -1) ancestorKeep.push(ancNode);
                      ancNode = ancNode.parentElement;
                    }
                  }

                  var toBlur = [];
                  function markBlur(node) {
                    if (!node || node.nodeType !== 1) return;
                    if (skipTags[node.tagName]) return;
                    if (node === document.body || node === document.documentElement) return;
                    if (isProtectedKeep(node)) return;
                    if (ancestorKeep.indexOf(node) !== -1) return;
                    if (isInsideOrEqual(node, keepList)) return;
                    if (containsAny(node, keepList)) return;
                    if (toBlur.indexOf(node) === -1) toBlur.push(node);
                  }

                  // Blur every sibling branch along the ancestor spine.
                  for (var ai = 0; ai < ancestorKeep.length; ai++) {
                    var anc = ancestorKeep[ai];
                    var sibs = anc.children;
                    if (!sibs) continue;
                    for (var si = 0; si < sibs.length; si++) {
                      markBlur(sibs[si]);
                    }
                  }

                  // Explicitly blur any fixed/sticky ad overlays or top-level chrome not in the spine.
                  var extraAds = document.querySelectorAll('header, nav, footer, ins.adsbygoogle, [data-google-query-id], [class*="glia" i], [id*="glia" i]');
                  for (var ea = 0; ea < extraAds.length; ea++) {
                    markBlur(extraAds[ea]);
                  }

                  // Diff-apply blur so kept content (and already-blurred elements) never flicker.
                  var prevBlurred = document.querySelectorAll('[data-mexi-focus-blur="1"]');
                  for (var pi = 0; pi < prevBlurred.length; pi++) {
                    if (toBlur.indexOf(prevBlurred[pi]) === -1) {
                      clearFocusBlur(prevBlurred[pi]);
                    }
                  }
                  for (var ni = 0; ni < toBlur.length; ni++) {
                    setFocusBlur(toBlur[ni]);
                  }

                  return true;
                }

                function isTelegramLink(a) {
                  if (!a || !a.getAttribute) return false;
                  var href = (a.getAttribute('href') || '').trim();
                  if (href && tgHrefRe.test(href)) return true;
                  var txt = cleanText(a);
                  if (txt && txt.length <= 42 && tgShortLinkRe.test(txt)) return true;
                  return false;
                }

                function hasNonTelegramLink(container) {
                  var links = container.querySelectorAll('a[href]');
                  for (var i = 0; i < links.length; i++) {
                    if (!isTelegramLink(links[i])) return true;
                  }
                  return false;
                }

                function hasInteractiveContent(container) {
                  return Boolean(container.querySelector('input, textarea, select, form, video, iframe'));
                }

                function findPromoCard(el) {
                  var best = null;
                  var cur = el.parentElement;
                  for (var depth = 0; depth < 4 && cur; depth++) {
                    if (forbiddenTags[cur.tagName]) break;
                    if (hasInteractiveContent(cur)) break;
                    if (hasNonTelegramLink(cur)) break;
                    var txt = cleanText(cur);
                    if (!txt || txt.length > 220 || !/telegram/i.test(txt)) break;
                    var rect = cur.getBoundingClientRect ? cur.getBoundingClientRect() : null;
                    if (rect && rect.height > 290) break;
                    best = cur;
                    cur = cur.parentElement;
                  }
                  return best;
                }

                function applyBlur(el) {
                  if (!el || el.nodeType !== 1) return;
                  if (forbiddenTags[el.tagName]) return;
                  if (el.getAttribute('data-mexi-tg-blurred') === '1') return;
                  el.setAttribute('data-mexi-tg-blurred', '1');
                  el.setAttribute('aria-hidden', 'true');
                  el.setAttribute('tabindex', '-1');
                  el.style.setProperty('filter', 'blur(8px)', 'important');
                  el.style.setProperty('-webkit-filter', 'blur(8px)', 'important');
                  el.style.setProperty('pointer-events', 'none', 'important');
                  el.style.setProperty('user-select', 'none', 'important');
                  el.style.setProperty('-webkit-user-select', 'none', 'important');
                  el.style.setProperty('cursor', 'default', 'important');
                }

                function replaceOsintPlaceholder() {
                  var inputs = document.querySelectorAll('input[placeholder]');
                  for (var r = 0; r < inputs.length; r++) {
                    var phVal = (inputs[r].getAttribute('placeholder') || '').trim().toLowerCase();
                    if (phVal === 'osint' || phVal === '@osint') {
                      inputs[r].setAttribute('placeholder', 'Enter TikTok username');
                    }
                  }
                }

                function styleActionButtonsGreen() {
                  var btns = document.querySelectorAll('button, [role="button"], input[type="submit"]');
                  for (var i = 0; i < btns.length; i++) {
                    var btn = btns[i];
                    if (btn.closest && btn.closest('#mexi-paid-status-wrap, [data-mexi-focus-blur="1"], [data-mexi-tg-blurred="1"]')) continue;
                    var t = cleanText(btn);
                    if (!t || t.length > 40) continue;
                    if (!actionBtnRe.test(t)) continue;
                    if (nonActionBtnRe.test(t)) continue;
                    if (btn.getAttribute('data-mexi-green-btn') !== '1') {
                      btn.setAttribute('data-mexi-green-btn', '1');
                      btn.style.setProperty('background', '#10B981', 'important');
                      btn.style.setProperty('background-color', '#10B981', 'important');
                      btn.style.setProperty('background-image', 'none', 'important');
                      btn.style.setProperty('border-color', '#059669', 'important');
                      btn.style.setProperty('color', '#FFFFFF', 'important');
                    }
                  }
                }

                function scanAndBlurTelegram() {
                  replaceOsintPlaceholder();

                  if (isOmarThingPage()) {
                    var focused = runOmarThingFocusBlur();
                    styleActionButtonsGreen();
                    if (focused) {
                      return;
                    }
                  }

                  var links = document.querySelectorAll('a[href]');
                  for (var i = 0; i < links.length; i++) {
                    var a = links[i];
                    if (isTelegramLink(a)) {
                      var card = findPromoCard(a);
                      if (card) {
                        applyBlur(card);
                      } else {
                        applyBlur(a);
                      }
                    }
                  }

                  var els = document.querySelectorAll('button, [role="button"], span, p, div, h1, h2, h3, h4');
                  for (var j = 0; j < els.length; j++) {
                    var el = els[j];
                    if (el.getAttribute('data-mexi-tg-blurred') === '1') continue;
                    if (el.closest && el.closest('[data-mexi-tg-blurred="1"]')) continue;
                    if (forbiddenTags[el.tagName]) continue;
                    if (el.children && el.children.length > 4) continue;
                    var txt = cleanText(el);
                    if (!txt || txt.length > 90) continue;
                    if (!tgTextStrictRe.test(txt)) continue;
                    if (hasInteractiveContent(el)) continue;
                    var promoCard = findPromoCard(el);
                    if (promoCard) {
                      applyBlur(promoCard);
                    } else {
                      applyBlur(el);
                    }
                  }
                }

                scanAndBlurTelegram();

                if (!window.__mexiTgBlurInstalled) {
                  window.__mexiTgBlurInstalled = true;
                  document.addEventListener('click', function(ev) {
                    var t = ev.target;
                    if (t && t.closest) {
                      var blocked = t.closest('[data-mexi-focus-blur="1"], [data-mexi-tg-blurred="1"], a[href*="t.me/" i], a[href*="telegram.me/" i], a[href*="telegram.dog/" i], a[href^="tg:" i]');
                      if (blocked) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        return false;
                      }
                    }
                  }, true);

                  var tgScheduled = false;
                  function scheduleTgScan() {
                    if (tgScheduled) return;
                    tgScheduled = true;
                    setTimeout(function() {
                      tgScheduled = false;
                      scanAndBlurTelegram();
                    }, 120);
                  }
                  var tgObs = new MutationObserver(function(mutations) {
                    for (var m = 0; m < mutations.length; m++) {
                      if (mutations[m].type === 'attributes') continue;
                      scheduleTgScan();
                      break;
                    }
                  });
                  if (document.body || document.documentElement) {
                    tgObs.observe(document.body || document.documentElement, { childList: true, subtree: true });
                  }
                  setInterval(function() {
                    scanAndBlurTelegram();
                  }, 1200);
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
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.mediaPlaybackRequiresUserGesture = false
            settings.setGeolocationEnabled(true)
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            settings.userAgentString = settings.userAgentString
                .replace("; wv", "")
                .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")

            val currentWebView = this
            CookieManager.getInstance().apply {
                setAcceptCookie(true)
                setAcceptThirdPartyCookies(currentWebView, true)
            }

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
                    runCatching {
                        startActivity(
                            Intent(Intent.ACTION_VIEW, targetUri).apply {
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                        )
                    }
                    return true
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                    progressBar.visibility = View.VISIBLE
                }

                override fun onPageCommitVisible(view: WebView?, url: String?) {
                    super.onPageCommitVisible(view, url)
                    injectPaidStatusAndLogoutHook(view)
                    injectTelegramBlur(view)
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    progressBar.visibility = View.GONE
                    injectPaidStatusAndLogoutHook(view)
                    injectTelegramBlur(view)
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

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    pendingFilePathCallback?.onReceiveValue(null)
                    val callback = filePathCallback ?: return false
                    pendingFilePathCallback = callback
                    val chooserIntent = runCatching { fileChooserParams?.createIntent() }.getOrNull()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                    return try {
                        fileChooserLauncher.launch(chooserIntent)
                        true
                    } catch (_: Exception) {
                        pendingFilePathCallback?.onReceiveValue(null)
                        pendingFilePathCallback = null
                        false
                    }
                }
            }

            if (checkOnline()) {
                loadTargetUrlCleanly(this, initialUrl)
            }
        }

        webView = web
        webContainer.addView(web)
        webContainer.addView(progressBar)
        webContainer.addView(offlineOverlay)
        verticalHost.addView(webContainer)
        rootLayout.addView(verticalHost)

        ViewCompat.setOnApplyWindowInsetsListener(rootLayout) { view, windowInsets ->
            val sysInsets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            view.setPadding(sysInsets.left, sysInsets.top, sysInsets.right, sysInsets.bottom)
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
        injectTelegramBlur(webView)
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

        pendingFilePathCallback?.onReceiveValue(null)
        pendingFilePathCallback = null

        val cm = connectivityManager
        val cb = networkCallback
        if (cm != null && cb != null) {
            runCatching { cm.unregisterNetworkCallback(cb) }
        }
        networkCallback = null
        connectivityManager = null

        webView?.let { web ->
            ViewCompat.setOnApplyWindowInsetsListener(web, null)
            (web.parent as? ViewGroup)?.removeView(web)
            web.destroy()
        }
        webView = null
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
