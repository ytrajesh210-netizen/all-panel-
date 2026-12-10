package com.pocketdeck.app

import android.app.Application
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.remote.GeminiChatService
import com.pocketdeck.app.data.remote.RemoteCatalogService

class PocketDeckApplication : Application() {
    lateinit var preferencesRepository: AppPreferencesRepository
        private set

    lateinit var geminiChatService: GeminiChatService
        private set

    lateinit var remoteCatalogService: RemoteCatalogService
        private set

    override fun onCreate() {
        super.onCreate()
        preferencesRepository = AppPreferencesRepository(this)
        geminiChatService = GeminiChatService()
        remoteCatalogService = RemoteCatalogService()
    }
}
