import java.util.Base64
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) {
        file.inputStream().use { load(it) }
    }
}

val geminiApiKey: String = (
    localProps.getProperty("GEMINI_API_KEY")
        ?: System.getenv("GEMINI_API_KEY")
        ?: ""
).replace("\"", "\\\"")

val remoteHubUrl: String = (
    localProps.getProperty("REMOTE_HUB_URL")
        ?: System.getenv("REMOTE_HUB_URL")
        ?: "https://ytrajesh210-netizen.github.io/all-panel-"
).trim().trimEnd('/').replace("\"", "\\\"")

android {
    namespace = "com.pocketdeck.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.pocketdeck.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 12
        versionName = "1.1.12"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }
        buildConfigField("String", "GEMINI_API_KEY", "\"$geminiApiKey\"")
        buildConfigField("String", "REMOTE_HUB_URL", "\"$remoteHubUrl\"")
    }

    signingConfigs {
        getByName("debug") {
            val keystoreBase64 =
                "MIIKfgIBAzCCCjQGCSqGSIb3DQEHAaCCCiUEggohMIIKHTCCBGIGCSqGSIb3DQEHBqCCBFMwggRPAgEA" +
                    "MIIESAYJKoZIhvcNAQcBMFcGCSqGSIb3DQEFDTBKMCkGCSqGSIb3DQEFDDAcBAjcRls2OlCEogICCAAw" +
                    "DAYIKoZIhvcNAgkFADAdBglghkgBZQMEASoEEClVv970dV5biV50Txqc2mCAggPg5Wx/gjT3b4QOGHap" +
                    "47XlWt6ZrGXbPzYrMTtNUaYD4ZuSnzsyqUe0ZzNYCA8ObZAE5NZnpl+k4W2I3R1XQnOqAvN/ZqVWtQsu" +
                    "jn6UZnytsZFbf0C3YHMOe/StXap09lhlpi9xLwaOhpVSRABIcXSK0c9h8d9noo8JyiwDF2dDo9+PNnL" +
                    "/v9/j2gwLmXuYQvLt5gC8LauFZdzVIgQPXLyQgbdEUz2Vs7XABpE1mwMw26bI9Fh4BNYzhauWZ6SIH3" +
                    "nsKHxjZCM8lDNr7iK3B06YV+12JStkIXC1y44FUSYr6oiQgqmMgttbopRDqjX1LE5qo63XqxT5b4ViXH" +
                    "+j8N4dhlHgO2uU09ky2j48OXo19zGuSDXSukIpRP8xtLsOnhpqm/6D4O5XSm9HWhil52dg9zIO1tWpRN" +
                    "s88sqN0gL6yZe73UcdG7Yx7AZUCAZkbuvwyfuBONNgbXhZka3NAqNkZlBV74IHEXGbKwutOelLhi9+1h" +
                    "RF7CLMgHqoEBYgMZlJyt4mLdoeIeFa7s4rQA/8rl/BAIIkSnw9PzvC3kngxCt1h+R9rI71sjh17Mpzv5" +
                    "kUSESC0UaZiBBkuwJF3QVVs7DbHbB9csteoQYJ2HwGVsI4yJ+7yGnqbvFJ8jaWKJK9Mp1plj9DIJac6f" +
                    "udUf5Ewt5LBr1VXr4V5MEuWntkqLosH2uvOakQ+NJJu61I7i/ovhtLwAuAIcE5RNgJQAiRGdIUwEEx+p" +
                    "eM1iWUjyo2bSEhu5fhnWftzMKl4N6BBvZfjWLcXQV8fYeNUjhmM0p/D081YvrxwSycS8iAE7ZawqJe7Y" +
                    "0yAHiOajMKxhlGfvIyScZ7zNh7nP0/ZjQXAyQo5cbE1aVhzsWnIoud/Ncujx5C+Mh5DiZirTMhjkW51w" +
                    "zC9BeiuyavA3xABOJNn9KsBogALKxTccnweuzi3k2jUUFjd9bhIed8gkdYQVfasRou0M4NXBNlLiKcKa" +
                    "lpl2PU+hJ/Ue5KUIPFYoNHv+iNUpFrxW6Z52iPfyJ9eSJB1R5GJYPlOEnp5IKNXmOheKhBEAYVRYIQRK" +
                    "j4mfqDvZiYZhsvg0PepHPWIEMqWdBu57dd8kVdGJu/C5l40IPEyzeETWKPQCA8a0ef19iXfPALRWE5aK" +
                    "gFdv5SO73sWpAdUbEv4ak+3dpIOeQbYlR/PRLgk97Dg6AnXEx6mUj8jpVd97c5+O+L/wSgB4dMW7ru9w" +
                    "u04tjHSVM9PRBNemphz5T9a/b3x5/Uu8AemsqG+fTrtDiPAX7P3ONOS6zCMW0vThhYUA1Zggr1tHIiCd" +
                    "0nPgcqdOcX5Z0rgmHPygl/otgzgxwwggWzBgkqhkiG9w0BBwGgggWkBIIFoDCCBZwwggWYBgsqhkiG9w" +
                    "0BDAoBAqCCBTEwggUtMFcGCSqGSIb3DQEFDTBKMCkGCSqGSIb3DQEFDDAcBAjL7keBknPGBgICCAAwDA" +
                    "YIKoZIhvcNAgkFADAdBglghkgBZQMEASoEEIu3sxb9nuhAqetKw+f6LEYEggTQug2XNDtykaSv3qAjQA" +
                    "24pzrk/zR4BibzgDpfZb5g2tv1qUIUlBAUsnTOIj2HFf2edKACPI/LreNiR1pt2mev5EP+zCFAtndnOg" +
                    "Y9xfWYrBc8jpyruUC29ILyMyjVPLA5uh7UGlMFoFsZ+A7rDiTEIKsUmmG/ZWXtM0bVtRNdEDLt0NQ54M" +
                    "6bl//gyRll5NpsMhF3AWdAS/coootzVMdKLQ/CnZ1K0t/WtRjUot/UFyzmSud649Dux7V8PjDN4SjjSX" +
                    "sQ194NXazcUdyLsV4danzbGvoODgbsDCNL39TetW50MMBGOLAs3V6oT3XutoQar5+ksrDC4uyicJYCgf" +
                    "8mJtMPhUVoEwcOfKCddJpiz1itzlcJhI7SvJC5sD4TSmD/Q9lbTyZoyAEd4sIPRsI6NB5sI8/2RjXM3g" +
                    "C5WPgN0dPkruiRQDbcv5k4Dfaqlk3d09W9V4+To8GDTN3FI+OREd4vlzzggRMOu2NbjstOk37FPoT8BT" +
                    "LswSBG69Fs/37JZAAvgSBD8UKIln3622YHv9sc1y695GcbeB2/lUJ5Mryzu7XXNQmme+zwvKZBmFVet4" +
                    "TAhEuD/oNR2RjwNTINpCkUR+9WU5PUtv5wvhc19WqmX+Pfr9SjGk/p7Vn/4IH69tfSRrfVgrAHrgr3ER" +
                    "XrofJGzN/J6dT+uxAUnT2DAmExiUIZmD6aH9xjzsEQQAH3x29PwHl4jJp+e2NnDTJboyiBhFwjs0QCWO" +
                    "gmENY+RwjXkVK4ePHmN6J7vr6Phvmn3zqan0BaFU+1FVWZgRFdti5JU7hnDp29hCX6QKFn916mtuNw7Y" +
                    "hn9dUhpsXGfb3XAdQH/V/RWgF1QLSdRRJGFDhpXTHNP9lZBj6CqrN+0sQwYOh+bQ4Gypb3fEc0HXq318" +
                    "NMywSutSukUHllGglpH8At49PqdpSwg1YRHvmWUV1i3wB9NythUoWvbN2c4SJ0zlEen1YhqynQyku8gL" +
                    "28i06dqvx+ADFt8BmVrUKlhdGsQGgNl24Vls1oZlmlfgKFbbH0FCFBvkeKLnOcbrS1j2gLqt/TJoI05+" +
                    "uUUUnxij3Znz7lmGNaeQtc3WJDOsI3QeJacsJ4iNBmocNCQ1H1ZVzOhftLqy3s5ZdmLKm37Dbg5rKmsx" +
                    "9QptYaZfWKL0LiFoTXKb6VYykvQ4UuHaZ42WCMe8QgUcs7nbUN0lHinlBBDkyrGsAEp+10ce9d9oS5HR" +
                    "aPnTZY/tP6vykS/owkrSCP/Gtb6eQ2zZJ3seI0cVzH+5Xmjx8Q351DY+esN44KvQlm68LTujhkfOaHZd" +
                    "1WjjZ3VSXrc9/byAmr8RYnWEfQZaC93Wh+kNYqyT1YbgMRSaq5vq2Z/FeTyhv5UwIEG4PPz2LyQf25jb" +
                    "YVSE8hoH02LGH4cmif3JfIbxaRPPO7sS4bpdY74t1SMeZbpCl7NAUsJnk3vIqg6WUP8+j9kUayU0meeB" +
                    "h+C7HYBWrEM/IiJ0wNYJEKbZgMgQvr+pBQOBJkeYMZxH0BPtKY38vqWbt8r4JV7T+Lnc5C9kmxsXlOlL" +
                    "YmEUut77r3zRN8fpEFTYAhOlou08zxy6PSHlDsUqJJSoWoTZp16P6F49VwaKDfrGiqvGBacfD72PDPbl" +
                    "pUB6mkj1pVj4enQZ/48fBpU3QxVDAjBgkqhkiG9w0BCRUxFgQUaHLspWfrmTD7lE+ccQSonWxIwJIwLQ" +
                    "YJKoZIhvcNAQkUMSAeHgBhAG4AZAByAG8AaQBkAGQAZQBiAHUAZwBrAGUAeTBBMDEwDQYJYIZIAWUDBA" +
                    "IBBQAEIBahPCavTiSVebbLVRYohJxbeaOcd4imoIZQfvGH6fduBAg1DWHE4HY/1wICCAA="
            val debugStore = file("debug.keystore")
            val expectedBytes = Base64.getDecoder().decode(keystoreBase64)
            if (!debugStore.exists() || !debugStore.readBytes().contentEquals(expectedBytes)) {
                debugStore.parentFile?.mkdirs()
                debugStore.writeBytes(expectedBytes)
            }
            storeFile = debugStore
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
        }
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.datastore.preferences)
    implementation(libs.google.play.services.auth)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)

    debugImplementation(libs.androidx.ui.tooling)
}
