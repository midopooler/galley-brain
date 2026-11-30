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

@Serializable
data class Source(
    val n: Int = 0,
    val file: String = "",
    val heading: String = "",
    val score: Double = 0.0,
) {
    /** "allergy-handling › Nut allergy procedure" */
    val label: String get() = "${file.removeSuffix(".md")} › $heading"
}

/** Written by the brain (brain/src/answerer.ts). Streams by appending `chunks.cNNNN`; `text` is final once done. */
@Serializable
data class Answer(
    val _id: String,
    val questionId: String = "",
    val brainId: String = "",
    val status: String = "streaming",
    val chunks: Map<String, String> = emptyMap(),
    val chunkCount: Int = 0,
    val text: String = "",
    val sources: List<Source> = emptyList(),
    val model: String = "",
    val ttftMs: Long? = null,
    val tokensPerSec: Double? = null,
    val totalMs: Long? = null,
    val startedAt: Long = 0,
) {
    val isDone: Boolean get() = status == "done"
    val displayText: String
        get() = if (isDone && text.isNotBlank()) text else chunks.toSortedMap().values.joinToString("")
}

/** Picks the answer to show for a question: a finished one first, else the newest live attempt. */
fun bestAnswer(answers: List<Answer>): Answer? =
    answers.filter { it.status != "superseded" }
        .sortedWith(compareByDescending<Answer> { it.isDone }.thenByDescending { it.startedAt })
        .firstOrNull()

/** End-to-end latency measured on THIS phone's monotonic clock for a question it asked. */
data class LocalLatency(val firstWordsMs: Long? = null, val completeMs: Long? = null)

val NOTE_KINDS = listOf("info", "incident", "handover")
val ZONES = listOf("fwd-galley", "mid-cabin", "aft-galley", "flight-deck")

internal val galleyJson = Json {
    ignoreUnknownKeys = true
    coerceInputValues = true
    isLenient = true
}
