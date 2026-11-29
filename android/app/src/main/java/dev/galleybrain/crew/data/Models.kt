package dev.galleybrain.crew.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

// Document shapes shared by all peers (docs/plan.md §3). Timestamps are epoch ms from the
// writer's own clock and are display-only: we never subtract timestamps from different devices.

@Serializable
data class Author(
    val name: String = "",
    val deviceName: String = "",
    val platform: String = "",
) {
    fun toMap(): Map<String, Any?> = mapOf("name" to name, "deviceName" to deviceName, "platform" to platform)
}

@Serializable
data class Note(
    val _id: String,
    val body: String = "",
    val kind: String = "info",
    val zone: String = "",
    val createdAt: Long = 0,
    val author: Author = Author(),
)

@Serializable
data class Question(
    val _id: String,
    val text: String = "",
    val zone: String = "",
    val seat: String = "",
    val createdAt: Long = 0,
    val status: String = "pending",
    val askedBy: Author = Author(),
    val claims: Map<String, Long> = emptyMap(),
)

val NOTE_KINDS = listOf("info", "incident", "handover")
val ZONES = listOf("fwd-galley", "mid-cabin", "aft-galley", "flight-deck")

internal val galleyJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    isLenient = true
}
