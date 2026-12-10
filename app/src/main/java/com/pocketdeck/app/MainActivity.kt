package com.pocketdeck.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.pocketdeck.app.data.model.UserProfile
import com.pocketdeck.app.ui.navigation.PocketDeckNavHost
import com.pocketdeck.app.ui.theme.PocketDeckTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        val app = application as PocketDeckApplication
        val repository = app.preferencesRepository
        val geminiService = app.geminiChatService
        val remoteCatalogService = app.remoteCatalogService

        setContent {
            val profile by repository.profileFlow.collectAsStateWithLifecycle(
                initialValue = UserProfile()
            )
            PocketDeckTheme(themeMode = profile.themeMode) {
                PocketDeckNavHost(
                    repository = repository,
                    geminiService = geminiService,
                    remoteCatalogService = remoteCatalogService
                )
            }
        }
    }
}
