import SwiftUI

struct AskView: View {
    @Environment(MeshStore.self) private var store
    @State private var text = ""
    @State private var seat = ""

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                LazyVStack(spacing: 10) {
                    MeshSummary().frame(maxWidth: .infinity, alignment: .leading)
                    BrainBanner()
                    if store.questions.isEmpty {
                        Text("Ask the onboard brain anything in the crew manual. Questions sync to every crew device.")
                            .foregroundStyle(Theme.dim).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    ForEach(store.questions) { q in
                        QuestionRow(question: q, answer: Answer.best(store.answers[q._id] ?? []), latency: store.latency[q._id])
                    }
                }
                .padding(16)
            }
            HStack(spacing: 8) {
                TextField("Seat", text: $seat).frame(width: 64).textFieldStyle(.roundedBorder)
                    .textInputAutocapitalization(.characters)
                TextField("Ask a question", text: $text, axis: .vertical).lineLimit(1...3).textFieldStyle(.roundedBorder)
                Button {
                    let q = text, s = seat
                    Task { await store.askQuestion(text: q, seat: s) }
                    text = ""
                } label: { Image(systemName: "paperplane.fill").font(.title3) }
                .buttonStyle(.borderedProminent)
                .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(12)
            .background(Theme.card)
        }
        .background(Theme.navy)
        .navigationTitle("Ask")
    }
}

/// The "queued until the brain is in range" state is a feature of the demo (docs/plan.md §4).
private struct BrainBanner: View {
    @Environment(MeshStore.self) private var store
    var body: some View {
        CardBox {
            if let brain = store.mesh?.nearestBrain, let hops = brain.hops {
                Text("Brain reachable · \(hops) hop\(hops == 1 ? "" : "s")").foregroundStyle(Theme.mint)
            } else {
                Text("Brain not in range · questions are queued and answered as soon as it's reachable")
                    .foregroundStyle(Theme.amber)
            }
        }
    }
}

private struct QuestionRow: View {
    let question: Question
    let answer: Answer?
    let latency: LocalLatency?
    var body: some View {
        let (label, color): (String, Color) =
            if answer?.isDone == true || question.status == "answered" { ("ANSWERED", Theme.mint) }
            else if answer != nil || question.status == "answering" { ("ANSWERING", Theme.mint) }
            else if question.status == "failed" { ("FAILED", Theme.coral) }
            else { ("QUEUED", Theme.amber) }
        CardBox {
            HStack(spacing: 8) {
                Text(label).font(.caption.bold()).foregroundStyle(color)
                let seat = question.seat.isEmpty ? "" : " · seat \(question.seat)"
                Text("\(question.askedBy.name) · \(question.zone)\(seat) · \(clock(question.createdAt))")
                    .font(.caption).foregroundStyle(Theme.dim)
            }
            Text(question.text).font(.title3)
            if let answer { AnswerBlock(answer: answer, latency: latency) }
        }
    }
}

/// The brain's answer: streams in as chunks arrive over the mesh, then shows its sources and timings.
private struct AnswerBlock: View {
    let answer: Answer
    let latency: LocalLatency?
    var body: some View {
        Divider().overlay(Theme.dim.opacity(0.3)).padding(.vertical, 4)
        let body = answer.displayText.trimmingCharacters(in: .whitespacesAndNewlines)
        Text((body.isEmpty ? "…" : body) + (answer.isDone ? "" : " ▍")).font(.title3)
        ForEach(answer.sources, id: \.self) { s in
            Text("[\(s.n)] \(s.label)").font(.caption).foregroundStyle(Theme.dim)
        }
        let parts: [String] = [
            latency?.firstWordsMs.map { "first words \(secs($0))" },
            latency?.completeMs.map { "complete \(secs($0))" },
            answer.tokensPerSec.map { String(format: "%.1f tok/s", $0) },
            answer.model.isEmpty ? nil : answer.model.components(separatedBy: "-instruct").first,
        ].compactMap { $0 }
        if !parts.isEmpty {
            Text(parts.joined(separator: " · ")).font(.caption).foregroundStyle(Theme.amber)
        }
    }

    private func secs(_ ms: Int) -> String { String(format: "%.1f s", Double(ms) / 1000) }
}
