package dev.galleybrain.crew.ditto

import dev.galleybrain.crew.BuildConfig

/** Ditto connection settings, injected at build time from the repo-root `.env` (see app/build.gradle.kts). */
data class GalleyConfig(
    val databaseId: String,
    val mode: String,
    val serverUrl: String,
    val developmentToken: String,
    val offlineLicenseToken: String,
    val sharedKey: String,
    val meshOnly: Boolean,
) {
    val isServerMode: Boolean get() = mode != "smallPeersOnly"

    /** Human-readable reason this config can't work, or null if it looks usable. */
    val problem: String?
        get() = when {
            !UUID.matches(databaseId) -> "GALLEY_DITTO_DATABASE_ID is missing or not a UUID. Fill in .env and rebuild."
            isServerMode && !serverUrl.startsWith("https://") -> "GALLEY_DITTO_SERVER_URL is missing. Fill in .env and rebuild."
            isServerMode && developmentToken.isBlank() -> "GALLEY_DITTO_DEVELOPMENT_TOKEN is missing. Fill in .env and rebuild."
            !isServerMode && (offlineLicenseToken.isBlank() || sharedKey.isBlank()) ->
                "smallPeersOnly mode needs GALLEY_DITTO_OFFLINE_LICENSE_TOKEN and GALLEY_DITTO_SHARED_KEY."
            else -> null
        }

    val modeLabel: String get() = if (isServerMode) "Gate sync (development token)" else "Air-gapped (shared key)"

    companion object {
        private val UUID = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

        fun fromBuildConfig() = GalleyConfig(
            databaseId = BuildConfig.DITTO_DATABASE_ID,
            mode = BuildConfig.DITTO_CONNECT_MODE,
            serverUrl = BuildConfig.DITTO_SERVER_URL,
            developmentToken = BuildConfig.DITTO_DEVELOPMENT_TOKEN,
            offlineLicenseToken = BuildConfig.DITTO_OFFLINE_LICENSE_TOKEN,
            sharedKey = BuildConfig.DITTO_SHARED_KEY,
            meshOnly = BuildConfig.MESH_ONLY,
        )
    }
}
