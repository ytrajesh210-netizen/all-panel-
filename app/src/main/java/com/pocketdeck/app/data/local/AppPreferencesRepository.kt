package com.pocketdeck.app.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.pocketdeck.app.BuildConfig
import com.pocketdeck.app.data.model.AppTier
import com.pocketdeck.app.data.model.AvatarBadge
import com.pocketdeck.app.data.model.SavedWebsite
import com.pocketdeck.app.data.model.ThemeMode
import com.pocketdeck.app.data.model.UserProfile
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.util.UUID

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "pocketdeck_prefs")

class AppPreferencesRepository(private val context: Context) {

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private object Keys {
        val WEBSITES_JSON = stringPreferencesKey("websites_json_v2")
        val HIGH_SCORE = intPreferencesKey("game_2048_high_score")
        val PROFILE_NAME = stringPreferencesKey("profile_name")
        val PROFILE_BIO = stringPreferencesKey("profile_bio")
        val AVATAR_BADGE = stringPreferencesKey("avatar_badge")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val CUSTOM_GEMINI_KEY = stringPreferencesKey("custom_gemini_key")
        val AUTO_LIVE_CLOUD = booleanPreferencesKey("auto_live_cloud")
        val REMOTE_SERVER_URL = stringPreferencesKey("remote_server_url")
    }

    companion object {
        val STARTER_WEBSITES = listOf(
            SavedWebsite(
                id = "starter_wikipedia",
                name = "Wikipedia",
                url = "https://en.m.wikipedia.org",
                accentHex = 0xFF10B981,
                tier = AppTier.FREE,
                isStarter = true
            ),
            SavedWebsite(
                id = "starter_bbc",
                name = "BBC News",
                url = "https://www.bbc.com/news",
                accentHex = 0xFFEF4444,
                tier = AppTier.FREE,
                isStarter = true
            ),
            SavedWebsite(
                id = "starter_mdn",
                name = "MDN Docs",
                url = "https://developer.mozilla.org",
                accentHex = 0xFF3B82F6,
                tier = AppTier.FREE,
                isStarter = true
            ),
            SavedWebsite(
                id = "starter_wolfram",
                name = "WolframAlpha",
                url = "https://www.wolframalpha.com",
                accentHex = 0xFF8B5CF6,
                tier = AppTier.PAID,
                isStarter = true
            ),
            SavedWebsite(
                id = "starter_github",
                name = "GitHub",
                url = "https://github.com",
                accentHex = 0xFF6366F1,
                tier = AppTier.PAID,
                isStarter = true
            ),
            SavedWebsite(
                id = "starter_devdocs",
                name = "DevDocs",
                url = "https://devdocs.io",
                accentHex = 0xFF14B8A6,
                tier = AppTier.PAID,
                isStarter = true
            ),
            SavedWebsite(
                id = "starter_figma",
                name = "Figma",
                url = "https://www.figma.com",
                accentHex = 0xFFF59E0B,
                tier = AppTier.PAID,
                isStarter = true
            )
        )

        val WEBSITE_ACCENT_PALETTE = listOf(
            0xFF10B981,
            0xFF7C3AED,
            0xFF3B82F6,
            0xFFF59E0B,
            0xFF06B6D4,
            0xFFEF4444,
            0xFF14B8A6
        )
    }

    val websitesFlow: Flow<List<SavedWebsite>> = context.dataStore.data.map { prefs ->
        val raw = prefs[Keys.WEBSITES_JSON]
        if (raw.isNullOrBlank()) {
            STARTER_WEBSITES
        } else {
            runCatching { json.decodeFromString<List<SavedWebsite>>(raw) }
                .getOrDefault(STARTER_WEBSITES)
        }
    }

    val highScoreFlow: Flow<Int> = context.dataStore.data.map { prefs ->
        prefs[Keys.HIGH_SCORE] ?: 0
    }

    val profileFlow: Flow<UserProfile> = context.dataStore.data.map { prefs ->
        val badge = prefs[Keys.AVATAR_BADGE]?.let { name ->
            runCatching { AvatarBadge.valueOf(name) }.getOrDefault(AvatarBadge.COMPASS)
        } ?: AvatarBadge.COMPASS

        val theme = prefs[Keys.THEME_MODE]?.let { name ->
            runCatching { ThemeMode.valueOf(name) }.getOrDefault(ThemeMode.DARK)
        } ?: ThemeMode.DARK

        UserProfile(
            name = prefs[Keys.PROFILE_NAME] ?: "Alex Rivera",
            bio = prefs[Keys.PROFILE_BIO] ?: "Exploring quick web apps, crisp puzzles, and fast answers on mobile.",
            avatarBadge = badge,
            themeMode = theme
        )
    }

    val customApiKeyFlow: Flow<String> = context.dataStore.data.map { prefs ->
        prefs[Keys.CUSTOM_GEMINI_KEY] ?: ""
    }

    val autoLiveCloudFlow: Flow<Boolean> = context.dataStore.data.map { prefs ->
        prefs[Keys.AUTO_LIVE_CLOUD] ?: true
    }

    val remoteServerUrlFlow: Flow<String> = context.dataStore.data.map { prefs ->
        val saved = prefs[Keys.REMOTE_SERVER_URL]?.trim().orEmpty()
        val isLegacyPreview = saved.contains("ais-pre-", ignoreCase = true) ||
            saved.contains("ais-dev-", ignoreCase = true)
        val effective = if (saved.isBlank() || isLegacyPreview) {
            BuildConfig.REMOTE_HUB_URL
        } else {
            saved
        }
        effective.trimEnd('/')
    }

    suspend fun resolveRemoteServerUrl(): String {
        return remoteServerUrlFlow.first()
    }

    suspend fun resolveLiveWebUrl(): String {
        val base = resolveRemoteServerUrl()
        if (base.isBlank()) return ""
        return if (base.contains("github.io", ignoreCase = true) && !base.endsWith(".html", ignoreCase = true)) {
            "$base/"
        } else {
            base
        }
    }

    suspend fun setAutoLiveCloud(enabled: Boolean) {
        context.dataStore.edit { prefs ->
            prefs[Keys.AUTO_LIVE_CLOUD] = enabled
        }
    }

    suspend fun setRemoteServerUrl(url: String) {
        val trimmed = url.trim()
        context.dataStore.edit { prefs ->
            if (trimmed.isEmpty()) {
                prefs.remove(Keys.REMOTE_SERVER_URL)
            } else {
                prefs[Keys.REMOTE_SERVER_URL] = normalizeUrl(trimmed).trimEnd('/')
            }
        }
    }

    suspend fun resolveGeminiApiKey(): String {
        val customKey = customApiKeyFlow.first().trim()
        if (customKey.isNotEmpty()) return customKey
        return BuildConfig.GEMINI_API_KEY.trim()
    }

    suspend fun saveCustomGeminiApiKey(apiKey: String) {
        context.dataStore.edit { prefs ->
            val trimmed = apiKey.trim()
            if (trimmed.isEmpty()) {
                prefs.remove(Keys.CUSTOM_GEMINI_KEY)
            } else {
                prefs[Keys.CUSTOM_GEMINI_KEY] = trimmed
            }
        }
    }

    suspend fun addWebsite(name: String, rawUrl: String, tier: AppTier) {
        val normalizedUrl = normalizeUrl(rawUrl)
        val trimmedName = name.trim().ifBlank { normalizedUrl }
        context.dataStore.edit { prefs ->
            val current = prefs[Keys.WEBSITES_JSON]?.let {
                runCatching { json.decodeFromString<List<SavedWebsite>>(it) }.getOrNull()
            } ?: STARTER_WEBSITES

            val accent = WEBSITE_ACCENT_PALETTE[current.size % WEBSITE_ACCENT_PALETTE.size]
            val updated = current + SavedWebsite(
                id = UUID.randomUUID().toString(),
                name = trimmedName,
                url = normalizedUrl,
                accentHex = accent,
                tier = tier,
                isStarter = false
            )
            prefs[Keys.WEBSITES_JSON] = json.encodeToString(updated)
        }
    }

    suspend fun removeWebsite(id: String) {
        context.dataStore.edit { prefs ->
            val current = prefs[Keys.WEBSITES_JSON]?.let {
                runCatching { json.decodeFromString<List<SavedWebsite>>(it) }.getOrNull()
            } ?: STARTER_WEBSITES

            val updated = current.filterNot { it.id == id }
            prefs[Keys.WEBSITES_JSON] = json.encodeToString(updated)
        }
    }

    suspend fun restoreStarterWebsites() {
        context.dataStore.edit { prefs ->
            val current = prefs[Keys.WEBSITES_JSON]?.let {
                runCatching { json.decodeFromString<List<SavedWebsite>>(it) }.getOrNull()
            } ?: emptyList()

            val existingIds = current.map { it.id }.toSet()
            val missingStarters = STARTER_WEBSITES.filterNot { it.id in existingIds }
            prefs[Keys.WEBSITES_JSON] = json.encodeToString(missingStarters + current)
        }
    }

    suspend fun syncRemoteCatalog(remoteStarterApps: List<SavedWebsite>) {
        if (remoteStarterApps.isEmpty()) return
        context.dataStore.edit { prefs ->
            val current = prefs[Keys.WEBSITES_JSON]?.let {
                runCatching { json.decodeFromString<List<SavedWebsite>>(it) }.getOrNull()
            } ?: STARTER_WEBSITES

            val remoteIds = remoteStarterApps.map { it.id }.toSet()
            val customApps = current.filter { !it.isStarter && it.id !in remoteIds }
            val merged = remoteStarterApps.map { it.copy(isStarter = true) } + customApps
            prefs[Keys.WEBSITES_JSON] = json.encodeToString(merged)
        }
    }

    suspend fun updateHighScoreIfHigher(score: Int) {
        context.dataStore.edit { prefs ->
            val current = prefs[Keys.HIGH_SCORE] ?: 0
            if (score > current) {
                prefs[Keys.HIGH_SCORE] = score
            }
        }
    }

    suspend fun updateProfile(name: String, bio: String, badge: AvatarBadge) {
        context.dataStore.edit { prefs ->
            prefs[Keys.PROFILE_NAME] = name.trim().ifBlank { "Alex Rivera" }
            prefs[Keys.PROFILE_BIO] = bio.trim()
            prefs[Keys.AVATAR_BADGE] = badge.name
        }
    }

    suspend fun updateThemeMode(themeMode: ThemeMode) {
        context.dataStore.edit { prefs ->
            prefs[Keys.THEME_MODE] = themeMode.name
        }
    }

    private fun normalizeUrl(input: String): String {
        val trimmed = input.trim()
        return if (trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        ) {
            trimmed
        } else {
            "https://$trimmed"
        }
    }
}
