package dev.galleybrain.crew.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import androidx.compose.material3.HorizontalDivider
import dev.galleybrain.crew.data.Answer
import dev.galleybrain.crew.data.LocalLatency
import dev.galleybrain.crew.data.Question
import dev.galleybrain.crew.data.bestAnswer
import dev.galleybrain.crew.ditto.MeshRepository
import kotlinx.coroutines.launch

/**
 * One-tap questions for moments when typing is too slow. Each maps to a crew-manual section the brain retrieves
 * first (checked against manuals/). Keep in sync with QuickQuestion.all in the iOS AskView.swift.
 */
private val QUICK_QUESTIONS = listOf(
    "Nut allergy procedure" to "A passenger is having a reaction to nuts. What is the nut allergy procedure?",
    "Anaphylaxis" to "A passenger is having a severe allergic reaction. What do I do?",
    "AED location" to "Where is the AED?",
    "Oxygen bottles" to "Where are the portable oxygen bottles?",
    "Power bank smoking" to "A passenger's power bank is smoking. What do I do?",
    "Severe turbulence" to "What do I do in severe turbulence?",
)

@Composable
fun AskScreen(mesh: MeshRepository) {
    val questions by mesh.questions.collectAsStateWithLifecycle()
    val answers by mesh.answers.collectAsStateWithLifecycle()
    val latency by mesh.latency.collectAsStateWithLifecycle()
    val view by mesh.mesh.collectAsStateWithLifecycle()
    val profile by mesh.profiles.profile.collectAsStateWithLifecycle()
    var text by remember { mutableStateOf("") }
    var seat by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    val brain = view?.nearestBrain
    val listState = rememberLazyListState()
    // Follow newly arrived questions while the user is at the top (see NotesScreen).
    LaunchedEffect(questions.firstOrNull()?._id) {
        if (listState.firstVisibleItemIndex <= 1) listState.animateScrollToItem(0)
    }

    Column(Modifier.fillMaxSize().imePadding()) {
        // The "queued until the brain is in range" state is a feature of the demo (docs/plan.md §4).
        Card(
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
            modifier = Modifier.fillMaxWidth().padding(16.dp, 8.dp),
        ) {
            Text(
                if (brain != null) "Brain reachable · ${brain.hops} hop${if (brain.hops == 1) "" else "s"}"
                else "Brain not in range · questions are queued and answered as soon as it's reachable",
                color = if (brain != null) Mint else Amber,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(12.dp),
            )
        }
        LazyColumn(
            Modifier.weight(1f),
            state = listState,
            contentPadding = PaddingValues(16.dp, 4.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (questions.isEmpty()) item {
                Text("Ask the onboard brain anything in the crew manual. Questions sync to every crew device.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            items(questions, key = { it._id }) { q ->
                QuestionCard(q, bestAnswer(answers[q._id].orEmpty()), latency[q._id])
            }
        }
        // Tapping a chip asks straight away, tagged with the seat typed next to the question box (if any).
        LazyRow(
            contentPadding = PaddingValues(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(top = 6.dp),
        ) {
            items(QUICK_QUESTIONS, key = { it.first }) { (label, question) ->
                AssistChip(
                    onClick = { scope.launch { mesh.askQuestion(question, seat, profile.zone) } },
                    label = { Text(label, style = MaterialTheme.typography.titleSmall) },
                    colors = AssistChipDefaults.assistChipColors(labelColor = MaterialTheme.colorScheme.onSurface),
                    modifier = Modifier.heightIn(min = 44.dp),
                )
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedTextField(seat, { seat = it.take(4) }, label = { Text("Seat") }, singleLine = true, modifier = Modifier.width(88.dp))
            OutlinedTextField(text, { text = it }, label = { Text("Ask a question") }, modifier = Modifier.weight(1f))
            FilledIconButton(enabled = text.isNotBlank(), onClick = {
                val q = text
                scope.launch { mesh.askQuestion(q, seat, profile.zone) }
                text = ""
            }) { Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Ask") }
        }
    }
}

@Composable
private fun QuestionCard(q: Question, answer: Answer?, latency: LocalLatency?) {
    val (label, color) = when {
        answer?.isDone == true || q.status == "answered" -> "ANSWERED" to Mint
        answer != null || q.status == "answering" -> "ANSWERING" to Mint
        q.status == "failed" -> "FAILED" to Coral
        else -> "QUEUED" to Amber
    }
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(label, style = MaterialTheme.typography.labelMedium, color = color)
                val seat = if (q.seat.isNotBlank()) " · seat ${q.seat}" else ""
                Text("${q.askedBy.name} · ${q.zone}$seat · ${clock(q.createdAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(q.text, style = MaterialTheme.typography.bodyLarge)
            if (answer != null) AnswerBlock(answer, latency)
        }
    }
}

/** The brain's answer: streams in as chunks arrive over the mesh, then shows its sources and timings. */
@Composable
private fun AnswerBlock(a: Answer, latency: LocalLatency?) {
    HorizontalDivider(Modifier.padding(vertical = 4.dp), color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.25f))
    val body = a.displayText.trim().ifEmpty { "…" } + if (a.isDone) "" else " ▍"
    Text(body, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
    if (a.sources.isNotEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            a.sources.forEach { s ->
                Text("[${s.n}] ${s.label}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
    val parts = buildList {
        if (latency?.firstWordsMs != null) add("first words ${secs(latency.firstWordsMs)}")
        if (latency?.completeMs != null) add("complete ${secs(latency.completeMs)}")
        a.tokensPerSec?.let { add("${"%.1f".format(it)} tok/s") }
        if (a.model.isNotBlank()) add(a.model.substringBefore("-instruct"))
    }
    if (parts.isNotEmpty()) {
        Text(parts.joinToString(" · "), style = MaterialTheme.typography.labelMedium, color = Amber)
    }
}

private fun secs(ms: Long) = "%.1f s".format(ms / 1000.0)
