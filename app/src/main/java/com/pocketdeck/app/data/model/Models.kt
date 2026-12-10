package com.pocketdeck.app.data.model

import kotlinx.serialization.Serializable

@Serializable
enum class AppTier(val label: String) {
    FREE("FREE"),
    PAID("PAID")
}

@Serializable
data class SavedWebsite(
    val id: String,
    val name: String,
    val url: String,
    val accentHex: Long,
    val tier: AppTier = AppTier.FREE,
    val isStarter: Boolean = false
) {
    val domainLabel: String
        get() = url
            .removePrefix("https://")
            .removePrefix("http://")
            .removePrefix("www.")
            .substringBefore("/")
            .ifBlank { url }

    val badgeInitial: String
        get() = name.trim().firstOrNull()?.uppercase() ?: "W"
}

enum class ChatRole {
    USER,
    MODEL
}

data class ChatMessage(
    val id: String,
    val role: ChatRole,
    val text: String,
    val timestampMillis: Long = System.currentTimeMillis()
)

@Serializable
enum class ThemeMode(val label: String) {
    SYSTEM("System"),
    LIGHT("Light"),
    DARK("Dark")
}

@Serializable
enum class AvatarBadge(val label: String, val accentHex: Long) {
    COMPASS("Explorer", 0xFF7C3AED),
    BOLT("Spark", 0xFFD97706),
    TERMINAL("Builder", 0xFF10B981),
    PALETTE("Creator", 0xFF8B5CF6),
    GLOBE("Voyager", 0xFF0284C7),
    ROCKET("Launcher", 0xFFEF4444)
}

@Serializable
data class UserProfile(
    val name: String = "Alex Rivera",
    val bio: String = "Exploring quick web apps, crisp puzzles, and fast answers on mobile.",
    val avatarBadge: AvatarBadge = AvatarBadge.COMPASS,
    val themeMode: ThemeMode = ThemeMode.DARK
)
