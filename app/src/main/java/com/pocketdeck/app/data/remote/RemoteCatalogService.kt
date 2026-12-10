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
}
