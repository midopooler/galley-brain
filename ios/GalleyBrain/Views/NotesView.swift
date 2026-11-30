import SwiftUI

struct NotesView: View {
    @Environment(MeshStore.self) private var store
    @State private var composing = false

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                MeshSummary().frame(maxWidth: .infinity, alignment: .leading)
                if store.notes.isEmpty {
                    MessageView(title: "No notes yet", message: "Incident and handover notes from any crew device appear here, even with no internet.")
                }
                ForEach(store.notes) { NoteRow(note: $0) }
            }
            .padding(16)
        }
        .background(Theme.navy)
        .navigationTitle("Galley Brain")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { composing = true } label: { Label("Note", systemImage: "square.and.pencil") }
            }
        }
        .sheet(isPresented: $composing) { ComposeNoteView() }
    }
}

private struct NoteRow: View {
    let note: Note
    var body: some View {
        let accent: Color = note.kind == "incident" ? Theme.coral : note.kind == "handover" ? Theme.mint : Theme.amber
        CardBox {
            HStack(spacing: 8) {
                Text(note.kind.uppercased()).font(.caption.bold()).foregroundStyle(accent)
                Text("\(note.author.name) · \(note.zone) · \(clock(note.createdAt))").font(.caption).foregroundStyle(Theme.dim)
            }
            Text(note.body).font(.title3)
            Text("from \(note.author.platform)").font(.caption).foregroundStyle(Theme.dim)
        }
    }
}

private struct ComposeNoteView: View {
    @Environment(MeshStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var body_ = ""
    @State private var kind = "info"

    var body: some View {
        NavigationStack {
            Form {
                Picker("Kind", selection: $kind) { ForEach(Crew.noteKinds, id: \.self) { Text($0) } }
                    .pickerStyle(.segmented)
                TextField("What happened?", text: $body_, axis: .vertical).lineLimit(3...8).font(.title3)
            }
            .navigationTitle("New note · \(store.profile.zone)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Share") {
                        let text = body_, k = kind
                        Task { await store.addNote(body: text, kind: k) }
                        dismiss()
                    }.disabled(body_.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
        .presentationDetents([.medium])
    }
}
