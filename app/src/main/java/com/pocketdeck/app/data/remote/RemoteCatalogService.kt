package com.pocketdeck.app.data.remote

import com.pocketdeck.app.data.model.AppTier
import com.pocketdeck.app.data.model.SavedWebsite
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class RemoteCatalogService {

    private val json = Json {
        ignoreUnknownKeys = true
    }

    suspend fun checkLiveAppReachable(baseUrl: String): Boolean = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || cleanBase.endsWith(".json", ignoreCase = true)) {
            return@withContext false
        }

        val candidates = if (cleanBase.contains("github.io", ignoreCase = true)) {
            listOf("$cleanBase/hub-apps.json", "$cleanBase/api/hub-apps")
        } else {
            listOf("$cleanBase/api/hub-apps", "$cleanBase/hub-apps.json")
        }
        for (urlStr in candidates) {
            if (isValidCatalogEndpoint(urlStr)) {
                return@withContext true
            }
        }
        false
    }

    suspend fun fetchHubApps(baseUrl: String): Result<List<SavedWebsite>> = withContext(Dispatchers.IO) {
        val firestoreResult = fetchFromFirestoreRest()
        if (firestoreResult.isSuccess) {
            return@withContext firestoreResult
        }

        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank()) {
            return@withContext Result.failure(IllegalArgumentException("Server URL is blank"))
        }

        val candidates = if (cleanBase.endsWith(".json", ignoreCase = true)) {
            listOf(cleanBase)
        } else if (cleanBase.contains("github.io", ignoreCase = true)) {
            listOf("$cleanBase/hub-apps.json", "$cleanBase/api/hub-apps")
        } else {
            listOf("$cleanBase/api/hub-apps", "$cleanBase/hub-apps.json")
        }

        var lastError: Exception? = null
        for (urlStr in candidates) {
            try {
                val result = fetchCatalogFromUrl(urlStr)
                if (result.isSuccess) {
                    return@withContext result
                }
                lastError = result.exceptionOrNull() as? Exception
            } catch (e: Exception) {
                lastError = e
            }
        }

        Result.failure(
            lastError ?: IOException("Unable to reach remote catalog")
        )
    }

    private fun fetchFromFirestoreRest(): Result<List<SavedWebsite>> {
        return try {
            val endpoint = URL(
                "https://firestore.googleapis.com/v1/projects/all-app-f507d/databases/(default)/documents/hub_apps?pageSize=100"
            )
            val connection = (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 5_000
                readTimeout = 8_000
                useCaches = false
                setRequestProperty("Accept", "application/json")
            }
            try {
                if (connection.responseCode !in 200..299) {
                    return Result.failure(IOException("Firestore REST HTTP ${connection.responseCode}"))
                }
                val rawBody = connection.inputStream.bufferedReader().use { it.readText() }
                val payload = json.decodeFromString<FirestoreListResponse>(rawBody)
                var hideAll = false
                var hideFree = false
                var hidePaid = false

                val mapped = payload.documents.mapNotNull { doc ->
                    val fields = doc.fields ?: return@mapNotNull null
                    val id = fields["id"]?.stringValue?.trim()
                        ?.ifBlank { doc.name.substringAfterLast('/') }
                        ?: doc.name.substringAfterLast('/')
                    val name = fields["name"]?.stringValue?.trim().orEmpty()
                    val url = fields["url"]?.stringValue?.trim().orEmpty()
                    if (
                        id.startsWith("hub_pin_") ||
                        name == "SYS_APP_PIN" ||
                        id.startsWith("hub_access_") ||
                        name == "SYS_USER_ACCESS"
                    ) {
                        return@mapNotNull null
                    }
                    if (
                        id == "hub_visibility_config" ||
                        id == "__hub_visibility__" ||
                        name == "SYS_VISIBILITY_CONFIG" ||
                        name == "__SYS_VISIBILITY__"
                    ) {
                        hideAll = url.contains("hideAll=1")
                        hideFree = url.contains("hideFree=1")
                        hidePaid = url.contains("hidePaid=1")
                        return@mapNotNull null
                    }
                    if (id.isBlank() || name.isBlank() || url.isBlank()) {
                        null
                    } else {
                        val accent = fields["accentColor"]?.stringValue ?: "#7C3AED"
                        val tierRaw = fields["tier"]?.stringValue ?: "free"
                        val isStarter = fields["isStarter"]?.booleanValue ?: false
                        SavedWebsite(
                            id = id,
                            name = name,
                            url = normalizeUrl(url),
                            accentHex = parseHexColor(accent),
                            tier = if (tierRaw.equals("paid", ignoreCase = true)) AppTier.PAID else AppTier.FREE,
                            isStarter = isStarter
                        )
                    }
                }.filter { site ->
                    when {
                        hideAll -> false
                        site.tier == AppTier.FREE && hideFree -> false
                        site.tier == AppTier.PAID && hidePaid -> false
                        else -> true
                    }
                }
                if (mapped.isEmpty() && !hideAll && !hideFree && !hidePaid) {
                    Result.failure(IOException("Firestore hub_apps is empty"))
                } else {
                    Result.success(mapped)
                }
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun isValidCatalogEndpoint(urlStr: String): Boolean {
        return try {
            val endpoint = URL(urlStr)
            val connection = (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 5_000
                readTimeout = 5_000
                useCaches = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Cache-Control", "no-cache")
            }
            try {
                if (connection.responseCode !in 200..299) {
                    return false
                }
                val body = connection.inputStream.bufferedReader().use { it.readText() }
                body.trimStart().startsWith("{") && body.contains("\"apps\"")
            } finally {
                connection.disconnect()
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun fetchCatalogFromUrl(urlStr: String): Result<List<SavedWebsite>> {
        val endpoint = URL(urlStr)
        val connection = (endpoint.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8_000
            readTimeout = 10_000
            useCaches = false
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Cache-Control", "no-cache")
        }

        return try {
            val statusCode = connection.responseCode
            if (statusCode !in 200..299) {
                return Result.failure(IOException("Catalog sync failed (HTTP $statusCode)"))
            }

            val rawBody = connection.inputStream.bufferedReader().use { it.readText() }
            if (!rawBody.trimStart().startsWith("{")) {
                return Result.failure(IOException("Unexpected non-JSON catalog response"))
            }

            val payload = json.decodeFromString<RemoteCatalogResponse>(rawBody)
            val mapped = payload.apps.mapNotNull { dto ->
                val cleanUrl = dto.url.trim()
                val cleanName = dto.name.trim()
                if (dto.id.isBlank() || cleanUrl.isBlank() || cleanName.isBlank()) {
                    null
                } else {
                    SavedWebsite(
                        id = dto.id.trim(),
                        name = cleanName,
                        url = normalizeUrl(cleanUrl),
                        accentHex = parseHexColor(dto.accentColor),
                        tier = if (dto.tier.equals("paid", ignoreCase = true)) AppTier.PAID else AppTier.FREE,
                        isStarter = true
                    )
                }
            }

            if (mapped.isEmpty()) {
                Result.failure(IOException("Remote catalog is empty"))
            } else {
                Result.success(mapped)
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun normalizeUrl(input: String): String {
        return if (input.startsWith("http://", ignoreCase = true) ||
            input.startsWith("https://", ignoreCase = true)
        ) {
            input
        } else {
            "https://$input"
        }
    }

    private fun parseHexColor(raw: String): Long {
        val hex = raw.trim().removePrefix("#")
        return when (hex.length) {
            6 -> hex.toLongOrNull(16)?.let { 0xFF000000L or it } ?: 0xFF7C3AEDL
            8 -> hex.toLongOrNull(16) ?: 0xFF7C3AEDL
            else -> 0xFF7C3AEDL
        }
    }

    @Serializable
    private data class RemoteCatalogResponse(
        val version: Int = 1,
        val apps: List<RemoteAppDto> = emptyList()
    )

    @Serializable
    private data class RemoteAppDto(
        val id: String = "",
        val name: String = "",
        val url: String = "",
        val accentColor: String = "#7C3AED",
        val tier: String = "free",
        val isStarter: Boolean = true
    )

    @Serializable
    private data class FirestoreListResponse(
        val documents: List<FirestoreDocument> = emptyList()
    )

    @Serializable
    private data class FirestoreDocument(
        val name: String = "",
        val fields: Map<String, FirestoreFieldValue>? = null
    )

    @Serializable
    private data class FirestoreFieldValue(
        val stringValue: String? = null,
        val booleanValue: Boolean? = null
    )
}
