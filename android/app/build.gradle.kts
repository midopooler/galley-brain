import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Ditto connection settings come from the repo-root `.env` (gitignored), the same file the
// Pi brain reads. Keys use the GALLEY_DITTO_ prefix (see docs/ditto-notes.md §15 #8).
val galleyEnv: Properties = Properties().apply {
    val f = rootProject.file("../.env")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun env(key: String, default: String = ""): String =
    (System.getenv(key) ?: galleyEnv.getProperty(key) ?: default).trim().trim('"')

android {
    namespace = "dev.galleybrain.crew"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.galleybrain.crew"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"

        buildConfigField("String", "DITTO_DATABASE_ID", "\"${env("GALLEY_DITTO_DATABASE_ID")}\"")
        buildConfigField("String", "DITTO_CONNECT_MODE", "\"${env("GALLEY_DITTO_CONNECT_MODE", "server")}\"")
        buildConfigField("String", "DITTO_SERVER_URL", "\"${env("GALLEY_DITTO_SERVER_URL")}\"")
        buildConfigField("String", "DITTO_DEVELOPMENT_TOKEN", "\"${env("GALLEY_DITTO_DEVELOPMENT_TOKEN")}\"")
        buildConfigField("String", "DITTO_OFFLINE_LICENSE_TOKEN", "\"${env("GALLEY_DITTO_OFFLINE_LICENSE_TOKEN")}\"")
        buildConfigField("String", "DITTO_SHARED_KEY", "\"${env("GALLEY_DITTO_SHARED_KEY")}\"")
        buildConfigField("boolean", "MESH_ONLY", env("GALLEY_MESH_ONLY", "true").lowercase().let { if (it == "false") "false" else "true" })

        // Ditto's native libraries dominate APK size (docs: "Optimizing Bundle Sizes for Android").
        // Pixel phones and Apple-silicon emulators are arm64, so ship only that ABI for sideloaded demo builds.
        ndk { abiFilters += listOf("arm64-v8a") }
    }

    packaging {
        // Compress native libs in the APK (smaller sideload; slightly slower first launch).
        jniLibs { useLegacyPackaging = true }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Demo builds are signed with the debug key so they can be sideloaded.
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    implementation(libs.ditto)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.kotlinx.serialization.json)
    debugImplementation(libs.androidx.ui.tooling)

    testImplementation(libs.junit)
}
