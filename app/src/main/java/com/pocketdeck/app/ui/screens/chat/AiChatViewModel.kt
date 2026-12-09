package com.pocketdeck.app.ui.screens.chat

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.model.ChatMessage
import com.pocketdeck.app.data.model.ChatRole
import com.pocketdeck.app.data.remote.GeminiChatService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

data class AiChatUiState(
    val messages: List<ChatMessage> = emptyList(),
    val isLoading: Boolean = false,
    val errorMessage: String? = null
)

class AiChatViewModel(
    private val repository: AppPreferencesRepository,
    private val geminiService: GeminiChatService
) : ViewModel() {

    private val _uiState = MutableStateFlow(AiChatUiState())
    val uiState: StateFlow<AiChatUiState> = _uiState.asStateFlow()

    val customApiKey: StateFlow<String> = repository.customApiKeyFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = ""
        )

    fun sendMessage(prompt: String) {
        val trimmed = prompt.trim()
        if (trimmed.isEmpty() || _uiState.value.isLoading) return

        val priorHistory = _uiState.value.messages
        val userMessage = ChatMessage(
            id = UUID.randomUUID().toString(),
            role = ChatRole.USER,
            text = trimmed
        )

        _uiState.update {
            it.copy(
                messages = it.messages + userMessage,
                isLoading = true,
                errorMessage = null
            )
        }

        viewModelScope.launch {
            val apiKey = repository.resolveGeminiApiKey()
            val result = geminiService.sendMessage(
                apiKey = apiKey,
                history = priorHistory,
                userPrompt = trimmed
            )

            result.fold(
                onSuccess = { reply ->
                    val aiMessage = ChatMessage(
                        id = UUID.randomUUID().toString(),
                        role = ChatRole.MODEL,
                        text = reply
                    )
                    _uiState.update {
                        it.copy(
                            messages = it.messages + aiMessage,
                            isLoading = false,
                            errorMessage = null
                        )
                    }
                },
                onFailure = { throwable ->
                    _uiState.update {
                        it.copy(
                            isLoading = false,
                            errorMessage = throwable.message ?: "Unable to reach Gemini right now."
                        )
                    }
                }
            )
        }
    }

    fun clearChat() {
        _uiState.value = AiChatUiState()
    }

    fun dismissError() {
        _uiState.update { it.copy(errorMessage = null) }
    }

    fun saveApiKeySetting(key: String) {
        viewModelScope.launch {
            repository.saveCustomGeminiApiKey(key)
        }
    }

    class Factory(
        private val repository: AppPreferencesRepository,
        private val geminiService: GeminiChatService
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return AiChatViewModel(repository, geminiService) as T
        }
    }
}
