package com.pocketdeck.app

import android.app.Application
import com.pocketdeck.app.data.local.AppPreferencesRepository
import com.pocketdeck.app.data.remote.GeminiChatService

class PocketDeckApplication : Application() {
    lateinit var preferencesRepository: AppPreferencesRepository
        private set

    lateinit var geminiChatService: GeminiChatService
        private set

    override fun onCreate() {
        super.onCreate()
        preferencesRepository = AppPreferencesRepository(this)
        geminiChatService = GeminiChatService()
    }
}
