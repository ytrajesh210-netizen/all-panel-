package com.pocketdeck.app.ui.screens.apphub

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import org.json.JSONObject

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private class MexiJsBridge(
    private val mainHandler: Handler,
    private val onOpenSite: (String, String) -> Unit,
    private val onCloseShell: () -> Unit,
    private val onStartGoogleSignIn: (String) -> Unit
) {
    @JavascriptInterface
    fun openWebsite(name: String, url: String) {
        if (url.isBlank()) return
        mainHandler.post { onOpenSite(name.ifBlank { url }, url) }
    }

    @JavascriptInterface
    fun closeLiveShell() {
        mainHandler.post { onCloseShell() }
    }

    @JavascriptInterface
    fun startGoogleSignIn(webClientId: String) {
        mainHandler.post { onStartGoogleSignIn(webClientId) }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebViewScreen(
    title: String,
    initialUrl: String,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    isLiveShell: Boolean = false,
    isVisible: Boolean = true,
    onPageReady: (() -> Unit)? = null,
    onOpenExternalSite: ((name: String, url: String) -> Unit)? = null
) {
    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var loadProgress by remember { mutableIntStateOf(0) }
    var isLoading by remember { mutableStateOf(true) }
    var canWebViewGoBack by remember { mutableStateOf(false) }
    var hasReportedReady by remember { mutableStateOf(false) }
    val coroutineScope = rememberCoroutineScope()

    val dispatchGoogleAuthResult: (String?, String?) -> Unit = { idToken, errorMsg ->
        val tokenLiteral = if (idToken != null) JSONObject.quote(idToken) else "null"
        val errorLiteral = if (errorMsg != null) JSONObject.quote(errorMsg) else "null"
        webViewRef?.evaluateJavascript(
            "window.__mexiResolveGoogleAuth && window.__mexiResolveGoogleAuth($tokenLiteral, $errorLiteral);",
            null
        )
    }

    val launchGoogleSignIn: (String) -> Unit = { rawClientId ->
        val clientId = rawClientId.trim()
        val activity = webViewRef?.context?.findActivity()
        if (clientId.isEmpty()) {
            dispatchGoogleAuthResult(null, "missing_web_client_id")
        } else if (activity == null) {
            dispatchGoogleAuthResult(null, "no_activity_context")
        } else {
            coroutineScope.launch {
                val credentialManager = CredentialManager.create(activity)
                try {
                    val signInOption = GetSignInWithGoogleOption.Builder(clientId).build()
                    val request = GetCredentialRequest.Builder()
                        .addCredentialOption(signInOption)
                        .build()
                    val response = try {
                        credentialManager.getCredential(
                            context = activity,
                            request = request
                        )
                    } catch (_: NoCredentialException) {
                        val fallbackOption = GetGoogleIdOption.Builder()
                            .setFilterByAuthorizedAccounts(false)
                            .setServerClientId(clientId)
                            .setAutoSelectEnabled(false)
                            .build()
                        val fallbackRequest = GetCredentialRequest.Builder()
                            .addCredentialOption(fallbackOption)
                            .build()
                        credentialManager.getCredential(
                            context = activity,
                            request = fallbackRequest
                        )
                    }

                    val credential = response.credential
                    if (credential is CustomCredential &&
                        credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                    ) {
                        val googleCredential = GoogleIdTokenCredential.createFrom(credential.data)
                        dispatchGoogleAuthResult(googleCredential.idToken, null)
                    } else {
                        dispatchGoogleAuthResult(null, "unexpected_credential_type")
                    }
                } catch (_: GetCredentialCancellationException) {
                    dispatchGoogleAuthResult(null, "cancelled")
                } catch (e: GetCredentialException) {
                    dispatchGoogleAuthResult(null, e.errorMessage?.toString() ?: e.type)
                } catch (e: Exception) {
                    dispatchGoogleAuthResult(null, e.message ?: "google_signin_failed")
                }
            }
        }
    }

    val handleBackNavigation: () -> Unit = {
        val webView = webViewRef
        if (webView != null && webView.canGoBack()) {
            webView.goBack()
        } else {
            onClose()
        }
    }

    BackHandler(enabled = !isLiveShell || (isVisible && canWebViewGoBack)) {
        handleBackNavigation()
    }

    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.destroy()
        }
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .then(
                if (isVisible) {
                    Modifier.background(if (isLiveShell) Color(0xFF0A0C10) else MaterialTheme.colorScheme.background)
                } else {
                    Modifier
                }
            )
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                WebView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                    visibility = if (isVisible) View.VISIBLE else View.INVISIBLE
                    setBackgroundColor(0xFF0A0C10.toInt())
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.useWideViewPort = true
                    settings.loadWithOverviewMode = true
                    settings.setSupportZoom(!isLiveShell)
                    settings.builtInZoomControls = !isLiveShell
                    settings.displayZoomControls = false
                    settings.cacheMode = WebSettings.LOAD_DEFAULT
                    if (isLiveShell) {
                        settings.javaScriptCanOpenWindowsAutomatically = true
                        settings.setSupportMultipleWindows(false)
                        settings.userAgentString = settings.userAgentString
                            .replace("; wv", "")
                            .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")
                        val currentWebView = this
                        CookieManager.getInstance().apply {
                            setAcceptCookie(true)
                            setAcceptThirdPartyCookies(currentWebView, true)
                        }
                    }

                    if (isLiveShell) {
                        addJavascriptInterface(
                            MexiJsBridge(
                                mainHandler = Handler(Looper.getMainLooper()),
                                onOpenSite = { siteName, siteUrl ->
                                    onOpenExternalSite?.invoke(siteName, siteUrl)
                                },
                                onCloseShell = onClose,
                                onStartGoogleSignIn = launchGoogleSignIn
                            ),
                            "MexiNative"
                        )
                    }

                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            view: WebView?,
                            request: WebResourceRequest?
                        ): Boolean {
                            val targetUri = request?.url ?: return false
                            val scheme = targetUri.scheme?.lowercase()
                            if (scheme == "http" || scheme == "https") {
                                return false
                            }
                            runCatching {
                                ctx.startActivity(Intent(Intent.ACTION_VIEW, targetUri))
                            }
                            return true
                        }

                        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                            isLoading = true
                            canWebViewGoBack = view?.canGoBack() == true
                        }

                        override fun onPageCommitVisible(view: WebView?, url: String?) {
                            super.onPageCommitVisible(view, url)
                            if (!hasReportedReady && !url.isNullOrBlank() && url != "about:blank") {
                                hasReportedReady = true
                                onPageReady?.invoke()
                            }
                        }

                        override fun onPageFinished(view: WebView?, url: String?) {
                            isLoading = false
                            canWebViewGoBack = view?.canGoBack() == true
                            if (!hasReportedReady && !url.isNullOrBlank() && url != "about:blank") {
                                hasReportedReady = true
                                onPageReady?.invoke()
                            }
                        }

                        override fun doUpdateVisitedHistory(
                            view: WebView?,
                            url: String?,
                            isReload: Boolean
                        ) {
                            super.doUpdateVisitedHistory(view, url, isReload)
                            canWebViewGoBack = view?.canGoBack() == true
                        }

                        override fun onReceivedError(
                            view: WebView?,
                            request: WebResourceRequest?,
                            error: WebResourceError?
                        ) {
                            super.onReceivedError(view, request, error)
                            if (isLiveShell && !hasReportedReady && request?.isForMainFrame == true) {
                                onClose()
                            }
                        }

                        override fun onReceivedHttpError(
                            view: WebView?,
                            request: WebResourceRequest?,
                            errorResponse: WebResourceResponse?
                        ) {
                            super.onReceivedHttpError(view, request, errorResponse)
                            val status = errorResponse?.statusCode ?: 0
                            if (isLiveShell && !hasReportedReady && request?.isForMainFrame == true && status >= 400) {
                                onClose()
                            }
                        }
                    }

                    webChromeClient = object : WebChromeClient() {
                        override fun onProgressChanged(view: WebView?, newProgress: Int) {
                            loadProgress = newProgress
                            if (newProgress >= 100) isLoading = false
                        }
                    }

                    loadUrl(initialUrl)
                    webViewRef = this
                }
            },
            update = { view ->
                webViewRef = view
                val targetVisibility = if (isVisible) View.VISIBLE else View.INVISIBLE
                if (view.visibility != targetVisibility) {
                    view.visibility = targetVisibility
                }
            }
        )

        // Left & right side-edge swipe fallback so swiping inward always returns to App Hub
        if (!isLiveShell || (isVisible && canWebViewGoBack)) {
            Box(
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .fillMaxHeight()
                    .width(18.dp)
                    .pointerInput(Unit) {
                        var dragSum = 0f
                        var triggered = false
                        detectHorizontalDragGestures(
                            onDragStart = {
                                dragSum = 0f
                                triggered = false
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                dragSum += dragAmount
                                if (!triggered && dragSum > 40f) {
                                    triggered = true
                                    handleBackNavigation()
                                }
                            }
                        )
                    }
            )

            Box(
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .fillMaxHeight()
                    .width(18.dp)
                    .pointerInput(Unit) {
                        var dragSum = 0f
                        var triggered = false
                        detectHorizontalDragGestures(
                            onDragStart = {
                                dragSum = 0f
                                triggered = false
                            },
                            onHorizontalDrag = { _, dragAmount ->
                                dragSum += dragAmount
                                if (!triggered && dragSum < -40f) {
                                    triggered = true
                                    handleBackNavigation()
                                }
                            }
                        )
                    }
            )
        }

        if (!isLiveShell && isLoading && loadProgress in 1..99) {
            LinearProgressIndicator(
                progress = { loadProgress / 100f },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(2.dp)
                    .align(Alignment.TopCenter),
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}
