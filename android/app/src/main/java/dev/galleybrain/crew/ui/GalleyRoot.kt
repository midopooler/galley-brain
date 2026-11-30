package dev.galleybrain.crew.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.Hub
import androidx.compose.material.icons.automirrored.outlined.StickyNote2
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.galleybrain.crew.data.Profile
import dev.galleybrain.crew.data.ZONES
import dev.galleybrain.crew.ditto.MeshRepository
import dev.galleybrain.crew.mesh.MeshTopology

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GalleyRoot(mesh: MeshRepository, onProfileReady: () -> Unit) {
    val status by mesh.status.collectAsStateWithLifecycle()
    val profile by mesh.profiles.profile.collectAsStateWithLifecycle()
    val view by mesh.mesh.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }

    LaunchedEffect(profile.isComplete, status) {
        if (profile.isComplete && status == MeshRepository.Status.WaitingForSetup) onProfileReady()
    }

    when {
        status is MeshRepository.Status.Failed -> CenteredMessage(
            title = "Can't start the mesh",
            body = (status as MeshRepository.Status.Failed).message,
        )
        !profile.isComplete -> ProfileSetup(initial = profile) { mesh.profiles.save(it) }
        else -> Scaffold(
            topBar = {
                TopAppBar(
                    title = {
                        Column {
                            Text("Galley Brain", style = MaterialTheme.typography.titleLarge)
                            MeshSummary(view, status)
                        }
                    },
                    colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                )
            },
            bottomBar = {
                NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceVariant) {
                    listOf(
                        Triple("Notes", Icons.AutoMirrored.Outlined.StickyNote2, 0),
                        Triple("Ask", Icons.Outlined.ChatBubbleOutline, 1),
                        Triple("Mesh", Icons.Outlined.Hub, 2),
                    ).forEach { (label, icon, i) ->
                        NavigationBarItem(
                            selected = tab == i,
                            onClick = { tab = i },
                            icon = { Icon(icon, contentDescription = label) },
                            label = { Text(label) },
                        )
                    }
                }
            },
        ) { padding ->
            Surface(Modifier.padding(padding).fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                when (tab) {
                    0 -> NotesScreen(mesh)
                    1 -> AskScreen(mesh)
                    else -> MeshScreen(mesh)
                }
            }
        }
    }
}

@Composable
private fun MeshSummary(view: MeshTopology.View?, status: MeshRepository.Status) {
    val reachable = view?.peers?.count { it.hops != null } ?: 0
    val (dot, text) = when {
        status != MeshRepository.Status.Syncing -> Color.Gray to "Starting mesh…"
        reachable == 0 -> Coral to "No crew devices in range"
        else -> Mint to "$reachable device${if (reachable == 1) "" else "s"} in mesh"
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Spacer(Modifier.size(8.dp).clip(CircleShape).background(dot))
        Text(text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProfileSetup(initial: Profile, onSave: (Profile) -> Unit) {
    var name by remember { mutableStateOf(initial.name) }
    var zone by remember { mutableStateOf(initial.zone) }
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        Text("Galley Brain", style = MaterialTheme.typography.titleLarge, color = Amber)
        Text("Who's on this device? Your name and zone are shown to nearby crew.", style = MaterialTheme.typography.bodyLarge)
        OutlinedTextField(name, { name = it }, label = { Text("Your name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Text("Your zone", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ZONES.forEach { z -> FilterChip(selected = zone == z, onClick = { zone = z }, label = { Text(z) }) }
        }
        Spacer(Modifier.height(8.dp))
        Button(onClick = { onSave(Profile(name, zone)) }, enabled = name.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
            Text("Join crew mesh")
        }
        Text(
            "Next, Android asks for Bluetooth and nearby-devices access. Ditto uses them to sync with crew devices without internet.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
fun CenteredMessage(title: String, body: String) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, color = Coral)
        Text(body, style = MaterialTheme.typography.bodyLarge)
    }
}
