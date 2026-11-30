import SwiftUI

struct RootView: View {
    @Environment(MeshStore.self) private var store

    var body: some View {
        Group {
            switch store.status {
            case .failed(let message):
                MessageView(title: "Can't start the mesh", message: message)
            case _ where !store.profile.isComplete:
                ProfileSetupView()
            default:
                @Bindable var store = store
                TabView(selection: $store.selectedTab) {
                    NavigationStack { NotesView() }
                        .tabItem { Label("Notes", systemImage: "note.text") }.tag(0)
                    NavigationStack { AskView() }
                        .tabItem { Label("Ask", systemImage: "bubble.left.and.text.bubble.right") }.tag(1)
                    NavigationStack { MeshView() }
                        .tabItem { Label("Mesh", systemImage: "point.3.connected.trianglepath.dotted") }.tag(2)
                }
            }
        }
        .background(Theme.navy.ignoresSafeArea())
        // Start sync once the store is open and the crew member has entered a name.
        .task(id: "\(store.status == .waitingForSetup)-\(store.profile.isComplete)") {
            if store.status == .waitingForSetup && store.profile.isComplete { await store.startSync() }
        }
    }
}

/// Shown in the navigation bar of every tab: how many devices are in the mesh right now.
struct MeshSummary: View {
    @Environment(MeshStore.self) private var store
    var body: some View {
        let reachable = store.mesh?.peers.filter { $0.hops != nil }.count ?? 0
        let (color, text): (Color, String) = store.status != .syncing ? (.gray, "Starting mesh…")
            : reachable == 0 ? (Theme.coral, "No crew devices in range")
            : (Theme.mint, "\(reachable) device\(reachable == 1 ? "" : "s") in mesh")
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(text).font(.subheadline).foregroundStyle(Theme.dim)
        }
    }
}

struct MessageView: View {
    let title: String
    let message: String
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.bold()).foregroundStyle(Theme.coral)
            Text(message).font(.title3)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

struct ProfileSetupView: View {
    @Environment(MeshStore.self) private var store
    @State private var name = ""
    @State private var zone = Crew.zones[0]

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Spacer()
            Text("Galley Brain").font(.largeTitle.bold()).foregroundStyle(Theme.amber)
            Text("Who's on this device? Your name and zone are shown to nearby crew.").font(.title3)
            TextField("Your name", text: $name)
                .textFieldStyle(.roundedBorder).font(.title3)
                .textInputAutocapitalization(.words)
            Text("Your zone").font(.headline)
            Picker("Zone", selection: $zone) { ForEach(Crew.zones, id: \.self) { Text($0) } }
                .pickerStyle(.segmented)
            Button {
                store.profile = Profile(name: name, zone: zone)
            } label: {
                Text("Join crew mesh").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 6)
            }
            .buttonStyle(.borderedProminent)
            .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
            Text("Next, iOS asks for Bluetooth and Local Network access. Ditto uses them to sync with crew devices without internet.")
                .font(.callout).foregroundStyle(Theme.dim)
            Spacer()
        }
        .padding(24)
        .onAppear { name = store.profile.name; zone = store.profile.zone }
    }
}
