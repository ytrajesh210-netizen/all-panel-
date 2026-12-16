package com.pocketdeck.app.ui.screens.apphub

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.ClipDrawable
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.GradientDrawable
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
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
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
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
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

    private fun checkOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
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
        if (initialUrl.isBlank()) {
            finish()
            return
        }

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
                        current.loadUrl(initialUrl)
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
                loadUrl(initialUrl)
            }
        }

        webView = web
        rootLayout.addView(web)
        rootLayout.addView(progressBar)
        rootLayout.addView(offlineOverlay)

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

        val mainHandler = Handler(Looper.getMainLooper())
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

    override fun onDestroy() {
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
        private const val EXTRA_TITLE = "extra_title"
        private const val EXTRA_URL = "extra_url"

        fun launch(context: Context, title: String, url: String) {
            if (url.isBlank()) return
            val intent = Intent(context, ExternalWebViewActivity::class.java).apply {
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_URL, url)
            }
            context.startActivity(intent)
        }
    }
}
