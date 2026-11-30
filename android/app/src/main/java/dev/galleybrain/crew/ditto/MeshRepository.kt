package dev.galleybrain.crew.ditto

import android.content.Context
import android.os.Build
import android.util.Log
import com.ditto.kotlin.Ditto
import com.ditto.kotlin.DittoAuthenticationProvider
import com.ditto.kotlin.DittoConfig
import com.ditto.kotlin.DittoFactory
import com.ditto.kotlin.DittoPeer
import com.ditto.kotlin.DittoPresenceGraph
import com.ditto.kotlin.DittoSyncSubscription
import dev.galleybrain.crew.data.Answer
import dev.galleybrain.crew.data.Author
import dev.galleybrain.crew.data.LocalLatency
import dev.galleybrain.crew.data.bestAnswer
import dev.galleybrain.crew.data.Note
import dev.galleybrain.crew.data.ProfileStore
import dev.galleybrain.crew.data.Question
import dev.galleybrain.crew.data.galleyJson
import dev.galleybrain.crew.mesh.MeshTopology
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * Owns the app's single Ditto instance (docs/ditto-notes.md §4: one instance per app, in Application).
 * Opening is separate from starting sync, because sync must wait for the crew profile and the
 * Bluetooth/Wi-Fi permission prompt (the SDK's foreground service can't start without them).
 */
class MeshRepository(context: Context) {

    sealed interface Status {
        data object Starting : Status
        data object WaitingForSetup : Status
        data object Syncing : Status
        data class Failed(val message: String) : Status
    }

    data class Transports(val bluetooth: Boolean, val lan: Boolean, val wifiAware: Boolean)

    val config = GalleyConfig.fromBuildConfig()
    val profiles = ProfileStore(context)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val _status = MutableStateFlow<Status>(Status.Starting)
    val status: StateFlow<Status> = _status.asStateFlow()
    private val _notes = MutableStateFlow<List<Note>>(emptyList())
    val notes: StateFlow<List<Note>> = _notes.asStateFlow()
    private val _questions = MutableStateFlow<List<Question>>(emptyList())
    val questions: StateFlow<List<Question>> = _questions.asStateFlow()
    private val _answers = MutableStateFlow<Map<String, List<Answer>>>(emptyMap())
    /** questionId → all answer attempts (use [bestAnswer]). */
    val answers: StateFlow<Map<String, List<Answer>>> = _answers.asStateFlow()
    private val _latency = MutableStateFlow<Map<String, LocalLatency>>(emptyMap())
    /** questionId → latency measured on this phone, for questions asked here. */
    val latency: StateFlow<Map<String, LocalLatency>> = _latency.asStateFlow()
    private val askedAt = java.util.concurrent.ConcurrentHashMap<String, Long>()
    private val _mesh = MutableStateFlow<MeshTopology.View?>(null)
    val mesh: StateFlow<MeshTopology.View?> = _mesh.asStateFlow()
    private val _authenticated = MutableStateFlow(false)
    val authenticated: StateFlow<Boolean> = _authenticated.asStateFlow()
    private val _transports = MutableStateFlow(Transports(bluetooth = true, lan = true, wifiAware = true))
    val transports: StateFlow<Transports> = _transports.asStateFlow()

    var ditto: Ditto? = null
        private set
    private val subscriptions = mutableListOf<DittoSyncSubscription>()

    /** Opens the local store and starts local observers. Safe to call once from Application.onCreate. */
    fun open() {
        config.problem?.let { _status.value = Status.Failed(it); return }
        val d = try {
            DittoFactory.create(
                DittoConfig(
                    databaseId = config.databaseId,
                    connect = if (config.isServerMode) DittoConfig.Connect.Server(url = config.serverUrl)
                    else DittoConfig.Connect.SmallPeersOnly(privateKey = config.sharedKey),
                ),
            )
        } catch (e: Exception) {
            Log.e(TAG, "Ditto open failed", e)
            _status.value = Status.Failed("Couldn't open Ditto: ${e.message}")
            return
        }
        ditto = d

        if (config.isServerMode) {
            // Required in server mode; fires immediately on a fresh install (§3).
            d.auth?.expirationHandler = { dd, _ ->
                val err = runCatching {
                    dd.auth?.login(token = config.developmentToken, provider = DittoAuthenticationProvider.development())
                }.exceptionOrNull()
                if (err != null) Log.w(TAG, "Ditto login failed (offline? will retry)", err)
            }
            d.auth?.let { auth -> scope.launch { auth.observeStatus().collect { _authenticated.value = it.isAuthenticated } } }
        } else {
            runCatching { d.setOfflineOnlyLicenseToken(config.offlineLicenseToken) }
                .onFailure { _status.value = Status.Failed("Offline license token rejected: ${it.message}"); return }
        }

        // Local observers: the UI shows local data even before (or without) sync.
        scope.launch {
            d.store.observe("SELECT * FROM notes ORDER BY createdAt DESC LIMIT 200") { result ->
                // Extract plain values inside the handler; never keep result items (§5).
                result.items.mapNotNull { runCatching { galleyJson.decodeFromString<Note>(it.jsonString()) }.getOrNull() }
            }.catch { Log.e(TAG, "notes observer", it) }.collect { _notes.value = it }
        }
        scope.launch {
            d.store.observe("SELECT * FROM questions ORDER BY createdAt DESC LIMIT 200") { result ->
                result.items.mapNotNull { runCatching { galleyJson.decodeFromString<Question>(it.jsonString()) }.getOrNull() }
            }.catch { Log.e(TAG, "questions observer", it) }.collect { _questions.value = it }
        }
        scope.launch {
            d.store.observe("SELECT * FROM answers ORDER BY startedAt DESC LIMIT 300") { result ->
                result.items.mapNotNull { runCatching { galleyJson.decodeFromString<Answer>(it.jsonString()) }.getOrNull() }
            }.catch { Log.e(TAG, "answers observer", it) }.collect { list ->
                _answers.value = list.groupBy { it.questionId }
                recordLatency(list)
            }
        }
        scope.launch {
            d.presence.observe().catch { Log.e(TAG, "presence", it) }.collect { _mesh.value = it.toView() }
        }

        d.transportConfig.peerToPeer.let {
            _transports.value = Transports(it.bluetoothLe.enabled, it.lan.enabled, it.wifiAware.enabled)
        }
        _status.value = Status.WaitingForSetup
    }

    /** Called once the profile exists and the permission prompt has been answered. Idempotent. */
    suspend fun startSync() {
        val d = ditto ?: return
        if (d.sync.isActive) return
        val profile = profiles.profile.value
        try {
            d.deviceName = "${profile.name} · ${Build.MODEL}"
            publishPresence()
            // Sync scopes reset on every launch and must be set before sync.start() (§6).
            if (config.meshOnly) {
                d.store.execute(
                    "ALTER SYSTEM SET USER_COLLECTION_SYNC_SCOPES = :syncScopes",
                    mapOf("syncScopes" to COLLECTIONS.associateWith { "SmallPeersOnly" }),
                )
            }
            if (subscriptions.isEmpty()) {
                // Every crew device subscribes to everything so it can relay for others (multi-hop rule, §6).
                COLLECTIONS.forEach { subscriptions += d.sync.registerSubscription("SELECT * FROM $it") }
            }
            d.sync.start()
            _status.value = Status.Syncing
        } catch (e: Exception) {
            Log.e(TAG, "startSync failed", e)
            _status.value = Status.Failed("Couldn't start sync: ${e.message}")
        }
    }

    /** Peer metadata is sent in every handshake, so it stays tiny (§7). */
    fun publishPresence() {
        val p = profiles.profile.value
        ditto?.presence?.setPeerMetadata(mapOf("r" to "crew", "n" to p.name, "z" to p.zone, "p" to "android"))
    }

    fun refreshPermissions() {
        ditto?.refreshPermissions()
    }

    fun setTransports(t: Transports) {
        val d = ditto ?: return
        d.updateTransportConfig { c ->
            c.peerToPeer.bluetoothLe.enabled = t.bluetooth
            c.peerToPeer.lan.enabled = t.lan
            c.peerToPeer.wifiAware.enabled = t.wifiAware
        }
        _transports.value = t
    }

    private fun me(): Author {
        val p = profiles.profile.value
        return Author(name = p.name, deviceName = ditto?.deviceName ?: Build.MODEL, platform = "android")
    }

    suspend fun addNote(body: String, kind: String, zone: String) {
        val d = ditto ?: return
        val note = mapOf(
            "_id" to UUID.randomUUID().toString(),
            "body" to body.trim(),
            "kind" to kind,
            "zone" to zone,
            "createdAt" to System.currentTimeMillis(),
            "author" to me().toMap(),
        )
        d.store.execute("INSERT INTO notes DOCUMENTS (:note) ON ID CONFLICT DO NOTHING", mapOf("note" to note))
    }

    /**
     * End-to-end latency for questions asked on this phone, on this phone's monotonic clock only
     * (never subtracting another device's timestamps: docs/plan.md §6). Logged as tag GalleyLatency.
     */
    private fun recordLatency(all: List<Answer>) {
        if (askedAt.isEmpty()) return
        val now = android.os.SystemClock.elapsedRealtime()
        val updated = _latency.value.toMutableMap()
        for ((qid, attempts) in all.groupBy { it.questionId }) {
            val t0 = askedAt[qid] ?: continue
            val a = bestAnswer(attempts) ?: continue
            val cur = updated[qid] ?: LocalLatency()
            var next = cur
            if (cur.firstWordsMs == null && a.displayText.isNotBlank()) next = next.copy(firstWordsMs = now - t0)
            if (cur.completeMs == null && a.isDone) next = next.copy(completeMs = now - t0)
            if (next != cur) {
                updated[qid] = next
                if (next.completeMs != null) {
                    val hops = _mesh.value?.nearestBrain?.hops
                    Log.i("GalleyLatency", "question=$qid firstWordsMs=${next.firstWordsMs} completeMs=${next.completeMs} brainHops=$hops brainTtftMs=${a.ttftMs} tokPerSec=${a.tokensPerSec}")
                    askedAt.remove(qid)
                }
            }
        }
        _latency.value = updated
    }

    suspend fun askQuestion(text: String, seat: String, zone: String) {
        val d = ditto ?: return
        val id = UUID.randomUUID().toString()
        askedAt[id] = android.os.SystemClock.elapsedRealtime()
        val question = mapOf(
            "_id" to id,
            "text" to text.trim(),
            "zone" to zone,
            "seat" to seat.trim(),
            "createdAt" to System.currentTimeMillis(),
            "status" to "pending",
            "askedBy" to me().toMap(),
            "claims" to emptyMap<String, Any?>(),
        )
        d.store.execute("INSERT INTO questions DOCUMENTS (:question) ON ID CONFLICT DO NOTHING", mapOf("question" to question))
    }

    private fun DittoPresenceGraph.toView(): MeshTopology.View =
        MeshTopology.build(localPeer.toIn(), remotePeers.map { it.toIn() })

    private fun DittoPeer.toIn() = MeshTopology.PeerIn(
        peerKey = peerKey,
        deviceName = deviceName,
        meta = peerMetadata.entries.associate { (k, v) -> k to (v.stringOrNull ?: "") },
        connections = connections.map { MeshTopology.Connection(it.id, it.connectionType.name, it.peer1, it.peer2) },
        connectedToServer = isConnectedToDittoServer,
        os = when (val n = os?.name) {
            null -> "unknown"
            "Ios" -> "iOS"
            "MacOS" -> "macOS"
            else -> n
        },
        sdk = dittoSdkVersion ?: "",
    )

    companion object {
        const val TAG = "GalleyMesh"
        val COLLECTIONS = listOf("notes", "questions", "answers")
    }
}
