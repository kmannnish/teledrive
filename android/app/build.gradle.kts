import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

fun readConfig(key: String, envFallback: String? = null): String {
    val envVal = System.getenv(key) ?: envFallback?.let { System.getenv(it) }
    if (!envVal.isNullOrBlank()) return envVal.trim()

    val localPropsFile = rootProject.file("local.properties")
    if (localPropsFile.exists()) {
        val props = Properties().apply { localPropsFile.inputStream().use { load(it) } }
        val propVal = props.getProperty(key)
        if (!propVal.isNullOrBlank()) return propVal.trim()
    }

    val webEnvFile = rootProject.file("../.env.local")
    if (webEnvFile.exists()) {
        val line = webEnvFile.readLines().firstOrNull { it.startsWith("$key=") || (envFallback != null && it.startsWith("$envFallback=")) }
        if (line != null) return line.substringAfter("=").trim().removeSurrounding("\"")
    }
    return ""
}

val supabaseUrl = readConfig("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL")
val supabaseAnonKey = readConfig("SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")
val telegramApiId = readConfig("TELEGRAM_API_ID", "NEXT_PUBLIC_TELEGRAM_API_ID").ifBlank { "0" }
val telegramApiHash = readConfig("TELEGRAM_API_HASH", "NEXT_PUBLIC_TELEGRAM_API_HASH")
val updateCheckUrl = readConfig("UPDATE_CHECK_URL").ifBlank { "https://teledrive-orcin.vercel.app/android-version.json" }

val versionFile = rootProject.file("../public/android-version.json")
val versionJsonText = if (versionFile.exists()) versionFile.readText() else ""
val appVersionCode = Regex(""""versionCode"\s*:\s*(\d+)""").find(versionJsonText)?.groupValues?.get(1)?.toIntOrNull() ?: 1
val appVersionName = Regex(""""versionName"\s*:\s*"([^"]+)"""").find(versionJsonText)?.groupValues?.get(1) ?: "1.0.0"

val releaseKeystoreFile = rootProject.file("release.jks")
val hasReleaseKeystore = releaseKeystoreFile.exists() &&
    !System.getenv("ANDROID_KEYSTORE_PASSWORD").isNullOrBlank() &&
    !System.getenv("ANDROID_KEY_ALIAS").isNullOrBlank()

android {
    namespace = "com.teledrive.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.teledrive.android"
        minSdk = 26
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName

        buildConfigField("String", "SUPABASE_URL", "\"$supabaseUrl\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"$supabaseAnonKey\"")
        buildConfigField("int", "TELEGRAM_API_ID", telegramApiId)
        buildConfigField("String", "TELEGRAM_API_HASH", "\"$telegramApiHash\"")
        buildConfigField("String", "UPDATE_CHECK_URL", "\"$updateCheckUrl\"")

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = releaseKeystoreFile
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = if (hasReleaseKeystore) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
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
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.12.01")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    // Background scheduled folder sync (Wi-Fi/Data + Time constraints)
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("androidx.biometric:biometric:1.1.0")

    // Networking & JSON for Supabase REST/Auth
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Official TDLib prebuilt Android AAR
    implementation("com.github.tdlibx:td:1.8.56")
}
