package com.pocketdeck.app.ui.screens.apphub

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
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
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.webkit.CookieManager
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
    private val mainHandler = Handler(Looper.getMainLooper())
    private var expiryRunnable: Runnable? = null
    private var statusTickRunnable: Runnable? = null
    private var statusBadgeView: TextView? = null
    private var forceCloseReceiver: BroadcastReceiver? = null

    private fun checkOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun formatPaidStatusLabel(): String {
        val exp = expiresAtMs
        if (exp < 0L) {
            return "Account Active · Lifetime"
        }
        val diffMs = exp - System.currentTimeMillis()
        if (diffMs <= 0L) {
            return "Access Expired"
        }
        if (diffMs < 60_000L) {
            val secs = ((diffMs + 999L) / 1000L).coerceAtLeast(1L)
            return "Account Active · ${secs}s remaining"
        }
        if (diffMs < 3_600_000L) {
            val mins = ((diffMs + 59_999L) / 60_000L).coerceAtLeast(1L)
            return "Account Active · $mins ${if (mins == 1L) "minute" else "minutes"} remaining"
        }
        if (diffMs < 86_400_000L) {
            val hrs = ((diffMs + 3_599_999L) / 3_600_000L).coerceAtLeast(1L)
            return "Account Active · $hrs ${if (hrs == 1L) "hour" else "hours"} remaining"
        }
        val days = ((diffMs + 86_399_999L) / 86_400_000L).coerceAtLeast(1L)
        return "Account Active · $days ${if (days == 1L) "day" else "days"} remaining"
    }

    private fun updateStatusBadgeUi() {
        val badge = statusBadgeView ?: return
        val label = formatPaidStatusLabel()
        badge.text = label
        val expired = label == "Access Expired"
        val density = resources.displayMetrics.density
        badge.setTextColor(Color.parseColor(if (expired) "#F87171" else "#34D399"))
        badge.background = GradientDrawable().apply {
            setColor(Color.parseColor(if (expired) "#2D151B" else "#113128"))
            setStroke(
                (1f * density).toInt().coerceAtLeast(1),
                Color.parseColor(if (expired) "#6E2331" else "#1D634E")
            )
            cornerRadius = 999f * density
        }
    }

    private fun startStatusTicker() {
        statusTickRunnable?.let { mainHandler.removeCallbacks(it) }
        statusTickRunnable = null
        if (!isPaidApp || statusBadgeView == null) return
        updateStatusBadgeUi()
        if (expiresAtMs <= 0L) return

        val runnable = object : Runnable {
            override fun run() {
                updateStatusBadgeUi()
                val left = expiresAtMs - System.currentTimeMillis()
                if (left > 0L) {
                    val step = if (left <= 86_400_000L) 1_000L else 30_000L
                    mainHandler.postDelayed(this, step)
                }
            }
        }
        statusTickRunnable = runnable
        val left = expiresAtMs - System.currentTimeMillis()
        if (left > 0L) {
            val step = if (left <= 86_400_000L) 1_000L else 30_000L
            mainHandler.postDelayed(runnable, step)
        }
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

        if (isPaidApp) {
            val headerBar = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setBackgroundColor(Color.parseColor("#0B0F19"))
                val hPad = (12 * density).toInt()
                val vPad = (8 * density).toInt()
                setPadding(hPad, vPad, hPad, vPad)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                )
            }

            val badgeHolder = FrameLayout(this).apply {
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            }

            val badgeView = TextView(this).apply {
                layoutParams = FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    Gravity.START or Gravity.CENTER_VERTICAL
                )
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                val pH = (12 * density).toInt()
                val pV = (6 * density).toInt()
                setPadding(pH, pV, pH, pV)
            }
            statusBadgeView = badgeView
            badgeHolder.addView(badgeView)

            val logoutBtn = TextView(this).apply {
                text = "Logout"
                gravity = Gravity.CENTER
                setTextColor(Color.parseColor("#F87171"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                minHeight = (36 * density).toInt()
                val pH = (14 * density).toInt()
                val pV = (6 * density).toInt()
                setPadding(pH, pV, pH, pV)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#24141A"))
                    setStroke(
                        (1f * density).toInt().coerceAtLeast(1),
                        Color.parseColor("#4C1D24")
                    )
                    cornerRadius = 10f * density
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply {
                    marginStart = (10 * density).toInt()
                }
                setOnClickListener {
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
            }

            headerBar.addView(badgeHolder)
            headerBar.addView(logoutBtn)

            val divider = View(this).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    (1f * density).toInt().coerceAtLeast(1)
                )
                setBackgroundColor(Color.parseColor("#1E293B"))
            }

            verticalHost.addView(headerBar)
            verticalHost.addView(divider)
            startStatusTicker()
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
            settings.userAgentString = settings.userAgentString
                .replace("; wv", "")
                .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")

            val currentWebView = this
            CookieManager.getInstance().apply {
                setAcceptCookie(true)
                setAcceptThirdPartyCookies(currentWebView, true)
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

                override fun onPageFinished(view: WebView?, url: String?) {
                    progressBar.visibility = View.GONE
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
        startStatusTicker()
    }

    override fun onDestroy() {
        expiryRunnable?.let { mainHandler.removeCallbacks(it) }
        expiryRunnable = null

        statusTickRunnable?.let { mainHandler.removeCallbacks(it) }
        statusTickRunnable = null
        statusBadgeView = null

        forceCloseReceiver?.let { receiver ->
            runCatching { unregisterReceiver(receiver) }
        }
        forceCloseReceiver = null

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
