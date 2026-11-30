package dev.galleybrain.crew.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.galleybrain.crew.ditto.MeshRepository
import dev.galleybrain.crew.mesh.MeshTopology

/** Debug screen: who is in the mesh, how many hops away, and over which transports (docs/ditto-notes.md §7). */
@Composable
fun MeshScreen(mesh: MeshRepository) {
    val view by mesh.mesh.collectAsStateWithLifecycle()
    val authenticated by mesh.authenticated.collectAsStateWithLifecycle()
    val transports by mesh.transports.collectAsStateWithLifecycle()
    val cfg = mesh.config

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        item {
            Section("This device") {
                val me = view?.local
                Line("Name", me?.name ?: "…")
                Line("Peer key", me?.peerKey?.let { "${it.take(10)}…${it.takeLast(4)}" } ?: "…", mono = true)
                Line("Ditto SDK", me?.sdk?.ifBlank { null } ?: "5.2.0")
                Line("Mode", cfg.modeLabel)
                if (cfg.isServerMode) {
                    Line("Signed in", if (authenticated) "yes (certificate cached)" else "no, needs internet once")
                    Line("Ditto Server", if (me?.connectedToServer == true) "connected" else "not connected")
                }
                Line("Cloud upload", if (cfg.meshOnly) "off (SmallPeersOnly)" else "on")
            }
        }
        item {
            Section("Transports on this phone") {
                Toggle("Bluetooth LE", transports.bluetooth) { mesh.setTransports(transports.copy(bluetooth = it)) }
                Toggle("LAN / Wi-Fi", transports.lan) { mesh.setTransports(transports.copy(lan = it)) }
                Toggle("Wi-Fi Aware (P2P Wi-Fi)", transports.wifiAware) { mesh.setTransports(transports.copy(wifiAware = it)) }
                Text(
                    "Turn off everything except Bluetooth LE to prove a Bluetooth-only mesh.",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        val v = view
        if (v == null || v.peers.isEmpty()) {
            item { Text("No other devices yet. Open Galley Brain on another phone nearby.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        } else {
            item { Text("${v.peers.size} known device${if (v.peers.size == 1) "" else "s"}", style = MaterialTheme.typography.titleMedium) }
            items(v.peers, key = { it.peerKey }) { PeerCard(it, v) }
            item {
                Section("All links (${v.links.size})") {
                    v.links.forEach { l ->
                        Text(
                            "${v.local.takeIf { it.peerKey == l.a }?.name ?: v.nameOf(l.a)} ↔ ${v.local.takeIf { it.peerKey == l.b }?.name ?: v.nameOf(l.b)} · ${l.types.joinToString(" + ") { MeshTopology.label(it) }}",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun PeerCard(p: MeshTopology.Peer, v: MeshTopology.View) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(p.name, style = MaterialTheme.typography.titleMedium)
                Text("${p.role} · ${p.os}${if (p.zone.isNotBlank()) " · ${p.zone}" else ""}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            when {
                p.hops == null -> Text("Known, but no path right now", color = Coral)
                p.hops == 1 -> Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    p.direct.forEach { AssistChip(onClick = {}, label = { Text(MeshTopology.label(it)) }) }
                }
                else -> Text("${p.hops} hops · via ${v.nameOf(p.via)}", color = Amber)
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, color = Amber)
            content()
        }
    }
}

@Composable
private fun Line(label: String, value: String, mono: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        Text(
            value,
            modifier = Modifier.weight(1f),
            textAlign = TextAlign.End,
            style = MaterialTheme.typography.bodyMedium,
            fontFamily = if (mono) FontFamily.Monospace else null,
        )
    }
}

@Composable
private fun Toggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}
