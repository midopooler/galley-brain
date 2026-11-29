package dev.galleybrain.crew.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class Profile(val name: String, val zone: String) {
    val isComplete: Boolean get() = name.isNotBlank()
}

/** Crew member's name and zone, stored on the device only (never synced as a document). */
class ProfileStore(context: Context) {
    private val prefs = context.getSharedPreferences("galley_profile", Context.MODE_PRIVATE)
    private val _profile = MutableStateFlow(
        Profile(prefs.getString("name", "") ?: "", prefs.getString("zone", ZONES.first()) ?: ZONES.first()),
    )
    val profile: StateFlow<Profile> = _profile.asStateFlow()

    fun save(p: Profile) {
        prefs.edit().putString("name", p.name.trim()).putString("zone", p.zone).apply()
        _profile.value = p.copy(name = p.name.trim())
    }
}
