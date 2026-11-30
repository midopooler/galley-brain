package dev.galleybrain.crew.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.galleybrain.crew.data.NOTE_KINDS
import dev.galleybrain.crew.data.Note
import dev.galleybrain.crew.ditto.MeshRepository
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val hhmm = SimpleDateFormat("HH:mm", Locale.getDefault())
fun clock(epochMs: Long): String = if (epochMs > 0) hhmm.format(Date(epochMs)) else "--:--"

@Composable
fun NotesScreen(mesh: MeshRepository) {
    val notes by mesh.notes.collectAsStateWithLifecycle()
    val profile by mesh.profiles.profile.collectAsStateWithLifecycle()
    var composing by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    // LazyColumn keeps the current first item in place when a newer note is inserted above it,
    // which hides notes that just arrived over the mesh. Follow new notes while the user is at the top.
    LaunchedEffect(notes.firstOrNull()?._id) {
        if (listState.firstVisibleItemIndex <= 1) listState.animateScrollToItem(0)
    }

    Box(Modifier.fillMaxSize()) {
        if (notes.isEmpty()) {
            CenteredMessage("No notes yet", "Incident and handover notes from any crew device appear here, even with no internet.")
        } else {
            LazyColumn(state = listState, contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(notes, key = { it._id }) { NoteCard(it) }
            }
        }
        ExtendedFloatingActionButton(
            onClick = { composing = true },
            icon = { Icon(Icons.Filled.Add, contentDescription = null) },
            text = { Text("Note") },
            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp),
        )
    }

    if (composing) {
        var body by remember { mutableStateOf("") }
        var kind by remember { mutableStateOf("info") }
        AlertDialog(
            onDismissRequest = { composing = false },
            title = { Text("New note · ${profile.zone}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        NOTE_KINDS.forEach { k -> FilterChip(selected = kind == k, onClick = { kind = k }, label = { Text(k) }) }
                    }
                    OutlinedTextField(body, { body = it }, label = { Text("What happened?") }, minLines = 3, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                TextButton(enabled = body.isNotBlank(), onClick = {
                    scope.launch { mesh.addNote(body, kind, profile.zone) }
                    composing = false
                }) { Text("Share with crew") }
            },
            dismissButton = { TextButton(onClick = { composing = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun NoteCard(n: Note) {
    val accent = when (n.kind) { "incident" -> Coral; "handover" -> Mint; else -> Amber }
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(n.kind.uppercase(), style = MaterialTheme.typography.labelMedium, color = accent)
                Text("${n.author.name} · ${n.zone} · ${clock(n.createdAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(n.body, style = MaterialTheme.typography.bodyLarge)
            Text("from ${n.author.platform}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
