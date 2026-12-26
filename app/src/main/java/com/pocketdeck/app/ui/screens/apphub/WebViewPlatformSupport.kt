package com.pocketdeck.app.ui.screens.apphub

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal data class PendingCameraCapture(
    val file: File,
    val uri: Uri,
    val isVideo: Boolean
)

internal object WebViewPlatformSupport {

    fun isCameraGranted(context: Context): Boolean {
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun isVideoRequest(params: WebChromeClient.FileChooserParams?): Boolean {
        val types = params?.acceptTypes ?: return false
        return types.any { it.contains("video", ignoreCase = true) }
    }

    fun acceptsImageOrAny(params: WebChromeClient.FileChooserParams?): Boolean {
        val types = params?.acceptTypes
        if (types.isNullOrEmpty()) return true
        return types.any { raw ->
            val t = raw.trim().lowercase(Locale.ROOT)
            t.isEmpty() || t == "*/*" || t.contains("image") || t.contains("jpg") || t.contains("jpeg") || t.contains("png") || t.contains("webp")
        }
    }

    fun acceptsVideoOnly(params: WebChromeClient.FileChooserParams?): Boolean {
        val types = params?.acceptTypes?.map { it.trim().lowercase(Locale.ROOT) }?.filter { it.isNotEmpty() }.orEmpty()
        if (types.isEmpty()) return false
        val hasVideo = types.any { it.contains("video") }
        val hasImageOrAny = types.any { it == "*/*" || it.contains("image") }
        return hasVideo && !hasImageOrAny
    }

    fun createCameraCapture(context: Context, isVideo: Boolean): PendingCameraCapture? {
        return runCatching {
            val dir = File(context.cacheDir, "camera_captures").apply { mkdirs() }
            // Best-effort cleanup of captures older than 1 hour
            val cutoff = System.currentTimeMillis() - 3_600_000L
            dir.listFiles()?.forEach { old ->
                if (old.isFile && old.lastModified() < cutoff) {
                    runCatching { old.delete() }
                }
            }
            val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
            val ext = if (isVideo) ".mp4" else ".jpg"
            val file = File.createTempFile("mexi_${stamp}_", ext, dir)
            val authority = "${context.packageName}.fileprovider"
            val uri = FileProvider.getUriForFile(context, authority, file)
            PendingCameraCapture(file = file, uri = uri, isVideo = isVideo)
        }.getOrNull()
    }

    private fun buildCameraIntent(context: Context, capture: PendingCameraCapture): Intent? {
        val action = if (capture.isVideo) {
            MediaStore.ACTION_VIDEO_CAPTURE
        } else {
            MediaStore.ACTION_IMAGE_CAPTURE
        }
        val intent = Intent(action).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, capture.uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            clipData = android.content.ClipData.newRawUri("camera_capture", capture.uri)
        }
        return if (intent.resolveActivity(context.packageManager) != null) intent else null
    }

    fun buildFileChooserIntent(
        context: Context,
        params: WebChromeClient.FileChooserParams?,
        pendingCamera: PendingCameraCapture?,
        preferCameraOnly: Boolean
    ): Intent {
        val cameraIntent = pendingCamera?.let { buildCameraIntent(context, it) }
        if (preferCameraOnly && cameraIntent != null) {
            return cameraIntent
        }

        val allowMultiple = params?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE
        val contentIntent = runCatching { params?.createIntent() }.getOrNull()?.apply {
            if (allowMultiple) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        } ?: Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            val rawAccept = params?.acceptTypes?.firstOrNull { it.isNotBlank() }?.trim().orEmpty()
            type = when {
                rawAccept.contains("/") -> rawAccept
                rawAccept.startsWith(".") -> MimeTypeMap.getSingleton()
                    .getMimeTypeFromExtension(rawAccept.removePrefix(".")) ?: "*/*"
                else -> "*/*"
            }
            if (allowMultiple) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }

        if (cameraIntent == null || pendingCamera == null) {
            return contentIntent
        }

        return Intent(Intent.ACTION_CHOOSER).apply {
            putExtra(Intent.EXTRA_INTENT, contentIntent)
            putExtra(Intent.EXTRA_TITLE, if (pendingCamera.isVideo) "Capture video or choose file" else "Take photo or choose file")
            putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(cameraIntent))
        }
    }

    fun resolveFileChooserResult(
        resultCode: Int,
        data: Intent?,
        pendingCamera: PendingCameraCapture?
    ): Array<Uri>? {
        if (resultCode != Activity.RESULT_OK) {
            pendingCamera?.file?.let { f ->
                if (f.exists() && f.length() == 0L) runCatching { f.delete() }
            }
            return null
        }

        // Check multiple selected files first
        val clip = data?.clipData
        if (clip != null && clip.itemCount > 0) {
            val list = mutableListOf<Uri>()
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { list.add(it) }
            }
            if (list.isNotEmpty()) return list.toTypedArray()
        }

        // Single picked file from gallery / file manager
        val singleUri = data?.data
        if (singleUri != null) {
            return arrayOf(singleUri)
        }

        // Camera capture output written to pendingCamera.file
        if (pendingCamera != null && pendingCamera.file.exists() && pendingCamera.file.length() > 0L) {
            return arrayOf(pendingCamera.uri)
        }

        return runCatching {
            WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        }.getOrNull()
    }

    fun attachDownloadListener(context: Context, webView: WebView) {
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.isNullOrBlank()) return@setDownloadListener
            val cleanUrl = url.trim()
            if (!cleanUrl.startsWith("https://", ignoreCase = true)) {
                openExternalUri(context, Uri.parse(cleanUrl))
                return@setDownloadListener
            }

            runCatching {
                val fileName = URLUtil.guessFileName(cleanUrl, contentDisposition, mimeType)
                    .ifBlank { "download_${System.currentTimeMillis()}" }
                val request = DownloadManager.Request(Uri.parse(cleanUrl)).apply {
                    setMimeType(mimeType)
                    val cookies = runCatching { CookieManager.getInstance().getCookie(cleanUrl) }.getOrNull()
                    if (!cookies.isNullOrBlank()) {
                        addRequestHeader("Cookie", cookies)
                    }
                    if (!userAgent.isNullOrBlank()) {
                        addRequestHeader("User-Agent", userAgent)
                    }
                    setTitle(fileName)
                    setDescription("Downloading with Mexi")
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                    setAllowedOverMetered(true)
                    setAllowedOverRoaming(true)
                }
                val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
                Toast.makeText(context, "Downloading $fileName", Toast.LENGTH_SHORT).show()
            }.onFailure {
                openExternalUri(context, Uri.parse(cleanUrl))
            }
        }
    }

    private val blockedSchemes = setOf(
        "file",
        "content",
        "javascript",
        "data",
        "blob",
        "about",
        "vbscript",
        "android-app"
    )

    private val allowedExternalSchemes = setOf(
        "https",
        "tel",
        "mailto",
        "sms",
        "whatsapp",
        "upi",
        "tg"
    )

    fun openExternalUri(context: Context, targetUri: Uri): Boolean {
        val scheme = targetUri.scheme?.lowercase(Locale.ROOT).orEmpty()
        if (scheme.isEmpty() || scheme in blockedSchemes) {
            return false
        }
        if (scheme == "intent") {
            return runCatching {
                val parsed = Intent.parseUri(targetUri.toString(), Intent.URI_INTENT_SCHEME).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    component = null
                    selector = null
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val parsedScheme = parsed.scheme?.lowercase(Locale.ROOT).orEmpty()
                if (parsedScheme in blockedSchemes) return@runCatching false
                context.startActivity(parsed)
                true
            }.recoverCatching {
                val fallback = Intent.parseUri(targetUri.toString(), Intent.URI_INTENT_SCHEME)
                    .getStringExtra("browser_fallback_url")
                    ?.trim()
                if (!fallback.isNullOrBlank() && fallback.startsWith("https://", ignoreCase = true)) {
                    context.startActivity(
                        Intent(Intent.ACTION_VIEW, Uri.parse(fallback)).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                    )
                    true
                } else {
                    false
                }
            }.getOrDefault(false)
        }
        if (scheme !in allowedExternalSchemes) {
            return false
        }

        val launched = runCatching {
            val intent = Intent(Intent.ACTION_VIEW, targetUri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        }.getOrDefault(false)

        if (!launched && scheme == "whatsapp") {
            val phone = targetUri.getQueryParameter("phone").orEmpty()
            val text = targetUri.getQueryParameter("text").orEmpty()
            val waUrl = buildString {
                append("https://wa.me/")
                append(phone)
                if (text.isNotBlank()) {
                    append("?text=")
                    append(Uri.encode(text))
                }
            }
            return runCatching {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse(waUrl)).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
                true
            }.getOrDefault(false)
        }

        if (!launched && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return runCatching {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, targetUri).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REQUIRE_DEFAULT)
                    }
                )
                true
            }.getOrDefault(false)
        }
        return launched
    }
}
