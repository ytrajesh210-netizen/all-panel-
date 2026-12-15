package com.pocketdeck.app.ui.screens.apphub

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.ClipDrawable
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.LayerDrawable
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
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

        val web = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            isFocusable = true
            isFocusableInTouchMode = true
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
            }

            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    progressBar.progress = newProgress
                    progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
                }
            }

            loadUrl(initialUrl)
        }

        webView = web
        rootLayout.addView(web)
        rootLayout.addView(progressBar)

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

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                handleBackNavigation()
            }
        })
    }

    private fun handleBackNavigation() {
        val web = webView
        if (web != null && web.canGoBack()) {
            web.goBack()
        } else {
            finish()
        }
    }

    override fun onDestroy() {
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
