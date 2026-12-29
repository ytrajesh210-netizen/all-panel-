package com.pocketdeck.app.ui.screens.apphub

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.pocketdeck.app.BuildConfig
import com.pocketdeck.app.MainActivity
import com.pocketdeck.app.R
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

internal data class ApkUpdateProgressEvent(
    val state: String,
    val progress: Int = 0,
    val downloadedBytes: Long = 0L,
    val totalBytes: Long = 0L,
    val message: String = ""
)

internal object InAppApkUpdater {
    private const val UPDATES_DIR = "updates"
    private const val APK_FILE_NAME = "mexi-update.apk"
    private const val PART_FILE_NAME = "mexi-update.apk.part"
    private const val NOTIF_CHANNEL_ID = "mexi_app_updates"
    private const val NOTIF_ID_UPDATE = 4102
    private const val MAX_APK_BYTES = 180L * 1024L * 1024L
    private const val MAX_REDIRECTS = 8
    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 30_000
    private const val PROGRESS_THROTTLE_MS = 120L

    private const val TRUSTED_REPO_PREFIX = "/ytrajesh210-netizen/all-panel-/releases/"

    private val mainHandler = Handler(Looper.getMainLooper())
    private val isDownloading = AtomicBoolean(false)
    private val cancelRequested = AtomicBoolean(false)
    private val activeConnection = AtomicReference<HttpURLConnection?>(null)

    @Volatile
    private var waitingForInstallPermission = false

    @Volatile
    private var readyApkFile: File? = null

    private fun isTrustedInitialUrl(urlString: String): Boolean {
        return runCatching {
            val uri = URL(urlString.trim())
            if (!uri.protocol.equals("https", ignoreCase = true)) return@runCatching false
            val host = uri.host.orEmpty().lowercase(Locale.ROOT)
            val path = uri.path.orEmpty()
            host == "github.com" && path.startsWith(TRUSTED_REPO_PREFIX, ignoreCase = true)
        }.getOrDefault(false)
    }

    private fun isTrustedRedirectUrl(urlString: String): Boolean {
        return runCatching {
            val uri = URL(urlString.trim())
            if (!uri.protocol.equals("https", ignoreCase = true)) return@runCatching false
            val host = uri.host.orEmpty().lowercase(Locale.ROOT)
            host == "github.com" ||
                host.endsWith(".github.com") ||
                host == "githubusercontent.com" ||
                host.endsWith(".githubusercontent.com")
        }.getOrDefault(false)
    }

    private fun getUpdateDir(context: Context): File {
        val dir = File(context.cacheDir, UPDATES_DIR)
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun hasApkMagicBytes(file: File): Boolean {
        if (!file.exists() || file.length() < 4L) return false
        return runCatching {
            FileInputStream(file).use { fis ->
                val header = ByteArray(4)
                val read = fis.read(header)
                read == 4 &&
                    header[0] == 0x50.toByte() &&
                    header[1] == 0x4B.toByte() &&
                    header[2] == 0x03.toByte() &&
                    header[3] == 0x04.toByte()
            }
        }.getOrDefault(false)
    }

    private fun verifyApkStatus(context: Context, file: File): String? {
        if (!hasApkMagicBytes(file)) {
            return "Downloaded file is not a valid Mexi APK update."
        }
        val info = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.packageManager.getPackageArchiveInfo(
                    file.absolutePath,
                    PackageManager.PackageInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                context.packageManager.getPackageArchiveInfo(file.absolutePath, 0)
            }
        }.getOrNull() ?: return "Downloaded file is not a valid Mexi APK update."

        if (info.packageName != context.packageName) {
            return "Downloaded file is not a valid Mexi APK update."
        }

        val remoteVersionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toLong()
        }
        if (remoteVersionCode < BuildConfig.VERSION_CODE.toLong()) {
            return "This release is older than your installed Mexi version. Upload a newer APK on GitHub Releases."
        }

        return null
    }

    private fun emit(onState: (ApkUpdateProgressEvent) -> Unit, event: ApkUpdateProgressEvent) {
        mainHandler.post { onState(event) }
    }

    private fun openConnectionFollowingSafeRedirects(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        for (hop in 0..MAX_REDIRECTS) {
            val allowed = if (hop == 0) isTrustedInitialUrl(currentUrl) else isTrustedRedirectUrl(currentUrl)
            if (!allowed) {
                throw SecurityException("Untrusted update source")
            }

            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*")
                setRequestProperty("User-Agent", "MexiAndroidUpdater/1.0")
            }

            val status = conn.responseCode
            if (status == HttpURLConnection.HTTP_MOVED_PERM ||
                status == HttpURLConnection.HTTP_MOVED_TEMP ||
                status == HttpURLConnection.HTTP_SEE_OTHER ||
                status == 307 ||
                status == 308
            ) {
                val location = conn.getHeaderField("Location").orEmpty().trim()
                conn.disconnect()
                if (location.isBlank()) {
                    throw IllegalStateException("Update redirect missing location")
                }
                currentUrl = URL(URL(currentUrl), location).toString()
                continue
            }

            if (status != HttpURLConnection.HTTP_OK) {
                conn.disconnect()
                throw IllegalStateException("Update file unavailable (HTTP $status)")
            }

            val contentType = conn.contentType.orEmpty().lowercase(Locale.ROOT)
            if (contentType.contains("text/html")) {
                conn.disconnect()
                throw IllegalStateException("Invalid update file response")
            }

            return conn
        }
        throw IllegalStateException("Too many redirects while fetching update")
    }

    fun startDownloadAndInstall(
        context: Context,
        rawUrl: String,
        onState: (ApkUpdateProgressEvent) -> Unit
    ) {
        val appCtx = context.applicationContext
        val cleanUrl = rawUrl.trim()
        if (!isTrustedInitialUrl(cleanUrl)) {
            emit(
                onState,
                ApkUpdateProgressEvent(
                    state = "error",
                    message = "Update link is not from the trusted Mexi release source."
                )
            )
            return
        }

        if (!isDownloading.compareAndSet(false, true)) {
            return
        }

        cancelRequested.set(false)
        waitingForInstallPermission = false
        readyApkFile = null
        emit(onState, ApkUpdateProgressEvent(state = "starting", progress = 0))

        Thread {
            val dir = getUpdateDir(appCtx)
            val partFile = File(dir, PART_FILE_NAME)
            val finalFile = File(dir, APK_FILE_NAME)
            var conn: HttpURLConnection? = null

            try {
                if (partFile.exists()) partFile.delete()
                if (finalFile.exists()) finalFile.delete()

                conn = openConnectionFollowingSafeRedirects(cleanUrl)
                activeConnection.set(conn)

                val totalBytes = conn.contentLengthLong.coerceAtLeast(0L)
                if (totalBytes > MAX_APK_BYTES) {
                    throw IllegalStateException("Update file is larger than expected")
                }

                var downloaded = 0L
                var lastEmitTime = 0L
                val buffer = ByteArray(16 * 1024)

                BufferedInputStream(conn.inputStream).use { input ->
                    FileOutputStream(partFile).use { output ->
                        while (true) {
                            if (cancelRequested.get()) {
                                throw InterruptedException("Download cancelled")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            downloaded += read
                            if (downloaded > MAX_APK_BYTES) {
                                throw IllegalStateException("Update file is larger than expected")
                            }
                            output.write(buffer, 0, read)

                            val now = System.currentTimeMillis()
                            if (now - lastEmitTime >= PROGRESS_THROTTLE_MS) {
                                lastEmitTime = now
                                val pct = if (totalBytes > 0L) {
                                    ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
                                } else {
                                    0
                                }
                                emit(
                                    onState,
                                    ApkUpdateProgressEvent(
                                        state = "downloading",
                                        progress = pct,
                                        downloadedBytes = downloaded,
                                        totalBytes = totalBytes
                                    )
                                )
                            }
                        }
                        output.flush()
                    }
                }

                if (cancelRequested.get()) {
                    throw InterruptedException("Download cancelled")
                }

                emit(
                    onState,
                    ApkUpdateProgressEvent(
                        state = "verifying",
                        progress = 100,
                        downloadedBytes = downloaded,
                        totalBytes = if (totalBytes > 0L) totalBytes else downloaded
                    )
                )

                if (!partFile.renameTo(finalFile)) {
                    partFile.copyTo(finalFile, overwrite = true)
                    partFile.delete()
                }

                val apkError = verifyApkStatus(appCtx, finalFile)
                if (apkError != null) {
                    finalFile.delete()
                    throw IllegalStateException(apkError)
                }

                readyApkFile = finalFile
                launchInstallerInternal(appCtx, finalFile, onState)
            } catch (_: InterruptedException) {
                partFile.delete()
                emit(onState, ApkUpdateProgressEvent(state = "idle"))
            } catch (e: Exception) {
                partFile.delete()
                val msg = when {
                    e is SecurityException -> "Update link was blocked for security."
                    e.message?.contains("HTTP 404") == true -> "Update APK was not found on release server."
                    e.message?.contains("valid Mexi APK") == true -> e.message.orEmpty()
                    e.message?.contains("older than your installed") == true -> e.message.orEmpty()
                    else -> "Could not download update. Check your internet and try again."
                }
                emit(onState, ApkUpdateProgressEvent(state = "error", message = msg))
            } finally {
                activeConnection.set(null)
                runCatching { conn?.disconnect() }
                isDownloading.set(false)
            }
        }.start()
    }

    fun cancelDownload() {
        cancelRequested.set(true)
        waitingForInstallPermission = false
        runCatching { activeConnection.getAndSet(null)?.disconnect() }
    }

    fun installReadyApk(
        context: Context,
        onState: (ApkUpdateProgressEvent) -> Unit
    ) {
        val appCtx = context.applicationContext
        val file = readyApkFile ?: File(getUpdateDir(appCtx), APK_FILE_NAME)
        val apkError = if (file.exists()) verifyApkStatus(appCtx, file) else "Update file is missing. Please tap Update App again."
        if (apkError != null) {
            emit(
                onState,
                ApkUpdateProgressEvent(
                    state = "error",
                    message = apkError
                )
            )
            return
        }
        readyApkFile = file
        launchInstallerInternal(appCtx, file, onState)
    }

    fun onHostResume(
        context: Context,
        onState: (ApkUpdateProgressEvent) -> Unit
    ) {
        if (!waitingForInstallPermission) return
        val appCtx = context.applicationContext
        val canInstall = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            appCtx.packageManager.canRequestPackageInstalls()
        } else {
            true
        }
        if (canInstall) {
            waitingForInstallPermission = false
            val file = readyApkFile ?: File(getUpdateDir(appCtx), APK_FILE_NAME)
            if (file.exists() && verifyApkStatus(appCtx, file) == null) {
                launchInstallerInternal(appCtx, file, onState)
            }
        }
    }

    private fun launchInstallerInternal(
        appCtx: Context,
        apkFile: File,
        onState: (ApkUpdateProgressEvent) -> Unit
    ) {
        mainHandler.post {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !appCtx.packageManager.canRequestPackageInstalls()
            ) {
                waitingForInstallPermission = true
                onState(
                    ApkUpdateProgressEvent(
                        state = "permission_needed",
                        progress = 100,
                        downloadedBytes = apkFile.length(),
                        totalBytes = apkFile.length(),
                        message = "Allow 'Install unknown apps' for Mexi to finish updating."
                    )
                )
                runCatching {
                    val settingsIntent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${appCtx.packageName}")
                    ).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    appCtx.startActivity(settingsIntent)
                }.onFailure {
                    onState(
                        ApkUpdateProgressEvent(
                            state = "error",
                            message = "Enable 'Install unknown apps' for Mexi in phone Settings."
                        )
                    )
                }
                return@post
            }

            runCatching {
                val apkUri = FileProvider.getUriForFile(
                    appCtx,
                    "${appCtx.packageName}.fileprovider",
                    apkFile
                )
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                appCtx.startActivity(installIntent)
                onState(
                    ApkUpdateProgressEvent(
                        state = "installing",
                        progress = 100,
                        downloadedBytes = apkFile.length(),
                        totalBytes = apkFile.length()
                    )
                )
            }.onFailure {
                onState(
                    ApkUpdateProgressEvent(
                        state = "error",
                        message = "Could not open the Android installer. Tap Install Update to retry."
                    )
                )
            }
        }
    }

    fun showUpdateNotification(
        context: Context,
        rawVersion: String,
        rawMessage: String = ""
    ): Boolean {
        val appCtx = context.applicationContext
        val cleanVer = rawVersion.trim().take(32)
        if (cleanVer.isEmpty()) return true

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                appCtx,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }

        val labelVer = if (cleanVer.startsWith("v", ignoreCase = true) || !cleanVer[0].isDigit()) {
            cleanVer
        } else {
            "v$cleanVer"
        }
        val body = rawMessage.trim().take(160).ifEmpty {
            "Update the latest version for new update"
        }

        runCatching {
            val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(
                    NOTIF_CHANNEL_ID,
                    "App Updates",
                    NotificationManager.IMPORTANCE_DEFAULT
                ).apply {
                    description = "Notifications when a new Mexi update is ready"
                }
                nm.createNotificationChannel(channel)
            }

            val launchIntent = Intent(appCtx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("open_update_prompt", true)
            }
            val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            val pendingIntent = PendingIntent.getActivity(
                appCtx,
                NOTIF_ID_UPDATE,
                launchIntent,
                pendingFlags
            )

            val notification = NotificationCompat.Builder(appCtx, NOTIF_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Update Available ($labelVer)")
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .build()

            nm.notify(NOTIF_ID_UPDATE, notification)
        }
        return true
    }

    fun clearUpdateNotification(context: Context) {
        val appCtx = context.applicationContext
        runCatching {
            val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIF_ID_UPDATE)
        }
    }
}
