package com.pocketdeck.app.ui.screens.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.pocketdeck.app.BuildConfig
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.model.AvatarBadge
import com.pocketdeck.app.data.model.ThemeMode
import com.pocketdeck.app.data.model.UserProfile
import com.pocketdeck.app.data.remote.RemoteCatalogService
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class ProfileViewModel(
    private val repository: AppPreferencesRepository,
    private val remoteCatalogService: RemoteCatalogService
) : ViewModel() {

    val profile: StateFlow<UserProfile> = repository.profileFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = UserProfile()
        )

    val savedAppsCount: StateFlow<Int> = repository.websitesFlow
        .map { it.size }
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = AppPreferencesRepository.STARTER_WEBSITES.size
        )

    val highScore: StateFlow<Int> = repository.highScoreFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = 0
        )

    val autoLiveCloud: StateFlow<Boolean> = repository.autoLiveCloudFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = true
        )

    val remoteServerUrl: StateFlow<String> = repository.remoteServerUrlFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = BuildConfig.REMOTE_HUB_URL
        )

    fun saveProfile(name: String, bio: String, badge: AvatarBadge) {
        viewModelScope.launch {
            repository.updateProfile(name = name, bio = bio, badge = badge)
        }
    }

    fun setThemeMode(themeMode: ThemeMode) {
        viewModelScope.launch {
            repository.updateThemeMode(themeMode)
        }
    }

    fun setAutoLiveCloud(enabled: Boolean) {
        viewModelScope.launch {
            repository.setAutoLiveCloud(enabled)
        }
    }

    fun saveRemoteServerUrl(url: String) {
        viewModelScope.launch {
            repository.setRemoteServerUrl(url)
        }
    }

    suspend fun checkLiveUrlReachable(url: String): Boolean {
        repository.setRemoteServerUrl(url)
        return remoteCatalogService.checkLiveAppReachable(url)
    }

    class Factory(
        private val repository: AppPreferencesRepository,
        private val remoteCatalogService: RemoteCatalogService
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return ProfileViewModel(repository, remoteCatalogService) as T
        }
    }
}
