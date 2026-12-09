package com.pocketdeck.app.ui.screens.game

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.pocketdeck.app.data.local.AppPreferencesRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class MiniGameViewModel(
    private val repository: AppPreferencesRepository
) : ViewModel() {

    private val _gameState = MutableStateFlow(Game2048Engine.createNewGame())
    val gameState: StateFlow<Game2048State> = _gameState.asStateFlow()

    val highScore: StateFlow<Int> = repository.highScoreFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = 0
        )

    fun swipe(direction: SwipeDirection) {
        val next = Game2048Engine.move(_gameState.value, direction)
        if (next != _gameState.value) {
            _gameState.value = next
            viewModelScope.launch {
                repository.updateHighScoreIfHigher(next.score)
            }
        }
    }

    fun restart() {
        _gameState.value = Game2048Engine.createNewGame()
    }

    fun keepPlaying() {
        _gameState.update { it.copy(keepPlayingAfterWin = true) }
    }

    class Factory(private val repository: AppPreferencesRepository) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return MiniGameViewModel(repository) as T
        }
    }
}
