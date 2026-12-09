package com.pocketdeck.app.data.remote

import com.pocketdeck.app.data.model.ChatMessage
import com.pocketdeck.app.data.model.ChatRole
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class GeminiChatService {

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    companion object {
        private const val MODEL_ID = "gemini-2.5-flash"
        private const val ENDPOINT =
            "https://generativelanguage.googleapis.com/v1beta/models/$MODEL_ID:generateContent"
    }

    suspend fun sendMessage(
        apiKey: String,
        history: List<ChatMessage>,
        userPrompt: String
    ): Result<String> = withContext(Dispatchers.IO) {
        if (apiKey.isBlank()) {
            return@withContext Result.failure(
                IllegalStateException(
                    "Gemini API key is not configured. Add GEMINI_API_KEY in local.properties or set it in Chat Settings."
                )
            )
        }

        try {
            val contents = history.map { message ->
                GeminiContent(
                    role = if (message.role == ChatRole.USER) "user" else "model",
                    parts = listOf(GeminiPart(text = message.text))
                )
            } + GeminiContent(
                role = "user",
                parts = listOf(GeminiPart(text = userPrompt))
            )

            val requestPayload = GeminiGenerateRequest(
                systemInstruction = GeminiContent(
                    parts = listOf(
                        GeminiPart(
                            text = "You are Mexi Assistant, a concise, helpful mobile AI companion running inside an Android app. Keep answers clear, well-structured, and easy to read on a phone screen."
                        )
                    )
                ),
                contents = contents
            )

            val url = URL(ENDPOINT)
            val connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 20_000
                readTimeout = 45_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                setRequestProperty("x-goog-api-key", apiKey)
            }

            try {
                val body = json.encodeToString(requestPayload)
                connection.outputStream.use { os ->
                    os.write(body.toByteArray(Charsets.UTF_8))
                }

                val statusCode = connection.responseCode
                val responseStream = if (statusCode in 200..299) {
                    connection.inputStream
                } else {
                    connection.errorStream
                }

                val rawResponse = responseStream?.bufferedReader()?.use { it.readText() }.orEmpty()

                if (statusCode !in 200..299) {
                    val apiError = runCatching {
                        json.decodeFromString<GeminiErrorEnvelope>(rawResponse).error?.message
                    }.getOrNull()
                    return@withContext Result.failure(
                        IOException(apiError ?: "Gemini request failed (HTTP $statusCode).")
                    )
                }

                val parsed = json.decodeFromString<GeminiGenerateResponse>(rawResponse)
                val text = parsed.candidates
                    ?.firstOrNull()
                    ?.content
                    ?.parts
                    ?.mapNotNull { it.text }
                    ?.joinToString(separator = "\n")
                    ?.trim()

                if (text.isNullOrBlank()) {
                    return@withContext Result.failure(
                        IOException("Gemini returned an empty response. Try rephrasing your prompt.")
                    )
                }

                Result.success(text)
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            Result.failure(
                IOException(e.message ?: "Network error while contacting Gemini API.", e)
            )
        }
    }

    @Serializable
    private data class GeminiGenerateRequest(
        val systemInstruction: GeminiContent? = null,
        val contents: List<GeminiContent>
    )

    @Serializable
    private data class GeminiContent(
        val role: String? = null,
        val parts: List<GeminiPart>
    )

    @Serializable
    private data class GeminiPart(
        val text: String? = null
    )

    @Serializable
    private data class GeminiGenerateResponse(
        val candidates: List<GeminiCandidate>? = null
    )

    @Serializable
    private data class GeminiCandidate(
        val content: GeminiContent? = null
    )

    @Serializable
    private data class GeminiErrorEnvelope(
        val error: GeminiErrorDetail? = null
    )

    @Serializable
    private data class GeminiErrorDetail(
        val message: String? = null
    )
}
