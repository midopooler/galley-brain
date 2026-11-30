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
            // Tapping a chip asks straight away, tagged with the seat typed next to the question box (if any).
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(QuickQuestion.all, id: \.label) { quick in
                        Button(quick.label) {
                            let s = seat
                            Task { await store.askQuestion(text: quick.question, seat: s) }
                        }
                        .font(.headline)
                        .buttonStyle(.bordered)
                        .buttonBorderShape(.capsule)
                        .tint(Theme.mint)
                        .controlSize(.large)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.top, 10)
            }
            .background(Theme.card)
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

/// One-tap questions for moments when typing is too slow. Each maps to a crew-manual section the brain retrieves
/// first (checked against manuals/). Keep in sync with QUICK_QUESTIONS in the Android AskScreen.kt.
private struct QuickQuestion {
    let label: String
    let question: String

    static let all = [
        QuickQuestion(label: "Nut allergy procedure", question: "A passenger is having a reaction to nuts. What is the nut allergy procedure?"),
        QuickQuestion(label: "Anaphylaxis", question: "A passenger is having a severe allergic reaction. What do I do?"),
        QuickQuestion(label: "AED location", question: "Where is the AED?"),
        QuickQuestion(label: "Oxygen bottles", question: "Where are the portable oxygen bottles?"),
        QuickQuestion(label: "Power bank smoking", question: "A passenger's power bank is smoking. What do I do?"),
        QuickQuestion(label: "Severe turbulence", question: "What do I do in severe turbulence?"),
    ]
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
