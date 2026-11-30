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
                    ForEach(store.questions) { QuestionRow(question: $0) }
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
    var body: some View {
        let (label, color): (String, Color) = switch question.status {
        case "answering": ("ANSWERING", Theme.mint)
        case "answered": ("ANSWERED", Theme.mint)
        case "failed": ("FAILED", Theme.coral)
        default: ("QUEUED", Theme.amber)
        }
        CardBox {
            HStack(spacing: 8) {
                Text(label).font(.caption.bold()).foregroundStyle(color)
                let seat = question.seat.isEmpty ? "" : " · seat \(question.seat)"
                Text("\(question.askedBy.name) · \(question.zone)\(seat) · \(clock(question.createdAt))")
                    .font(.caption).foregroundStyle(Theme.dim)
            }
            Text(question.text).font(.title3)
        }
    }
}
