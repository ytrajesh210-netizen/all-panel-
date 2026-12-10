package com.pocketdeck.app.ui.screens.apphub

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.model.AppTier
import com.pocketdeck.app.data.model.SavedWebsite
import com.pocketdeck.app.data.remote.RemoteCatalogService
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class AppHubViewModel(
    private val repository: AppPreferencesRepository,
    private val remoteCatalogService: RemoteCatalogService
) : ViewModel() {

    val websites: StateFlow<List<SavedWebsite>> = repository.websitesFlow
        .stateIn(
            scope = viewModelScope,
            started = SharingStarted.WhileSubscribed(5_000),
            initialValue = AppPreferencesRepository.STARTER_WEBSITES
        )

    private val _isSyncing = MutableStateFlow(false)
    val isSyncing: StateFlow<Boolean> = _isSyncing.asStateFlow()

    init {
        refreshCatalog()
    }

    fun refreshCatalog() {
        if (_isSyncing.value) return
        viewModelScope.launch {
            _isSyncing.value = true
            try {
                val baseUrl = repository.resolveRemoteServerUrl()
                remoteCatalogService.fetchHubApps(baseUrl)
                    .onSuccess { remoteApps ->
                        repository.syncRemoteCatalog(remoteApps)
                    }
            } finally {
                _isSyncing.value = false
            }
        }
    }

    fun addWebsite(name: String, url: String, tier: AppTier) {
        if (url.isBlank()) return
        viewModelScope.launch {
            repository.addWebsite(name = name, rawUrl = url, tier = tier)
        }
    }

    fun removeWebsite(id: String) {
        viewModelScope.launch {
            repository.removeWebsite(id)
        }
    }

    fun restoreStarters() {
        viewModelScope.launch {
            repository.restoreStarterWebsites()
            refreshCatalog()
        }
    }

    class Factory(
        private val repository: AppPreferencesRepository,
        private val remoteCatalogService: RemoteCatalogService
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return AppHubViewModel(repository, remoteCatalogService) as T
        }
    }
}
