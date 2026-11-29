import SwiftUI

/// Debug screen: who is in the mesh, how many hops away, and over which transports (docs/ditto-notes.md §7).
struct MeshView: View {
    @Environment(MeshStore.self) private var store

    var body: some View {
        let cfg = store.config
        List {
            Section("This device") {
                let me = store.mesh?.local
                row("Name", me?.name ?? "…")
                row("Peer key", me.map { "\($0.peerKey.prefix(10))…\($0.peerKey.suffix(4))" } ?? "…").monospaced()
                row("Ditto SDK", me.map { $0.sdk.isEmpty ? "5.2.0" : $0.sdk } ?? "5.2.0")
                row("Mode", cfg.modeLabel)
                if cfg.isServerMode {
                    row("Signed in", store.authenticated ? "yes (certificate cached)" : "no, needs internet once")
                    row("Ditto Server", me?.connectedToServer == true ? "connected" : "not connected")
                }
                row("Cloud copy", cfg.meshOnly ? "off (SmallPeersOnly)" : "on")
            }
            Section {
                toggle("Bluetooth LE", \.bluetooth)
                toggle("LAN / Wi-Fi", \.lan)
                toggle("AWDL (P2P Wi-Fi)", \.awdl)
            } header: { Text("Transports on this device") } footer: {
                Text("Turn off everything except Bluetooth LE to prove a Bluetooth-only mesh. Android peers can only reach iPhones over Bluetooth LE.")
            }
            if let v = store.mesh, !v.peers.isEmpty {
                Section("\(v.peers.count) known device\(v.peers.count == 1 ? "" : "s")") {
                    ForEach(v.peers) { PeerRow(peer: $0, view: v) }
                }
                Section("All links (\(v.links.count))") {
                    ForEach(v.links) { l in
                        Text("\(v.name(of: l.a)) ↔ \(v.name(of: l.b)) · \(l.types.map(MeshTopology.label).joined(separator: " + "))")
                    }
                }
            } else {
                Section { Text("No other devices yet. Open Galley Brain on another phone nearby.").foregroundStyle(Theme.dim) }
            }
        }
        .scrollContentBackground(.hidden)
        .background(Theme.navy)
        .navigationTitle("Mesh")
        .toolbar { ToolbarItem(placement: .topBarLeading) { MeshSummary() } }
    }

    private func row(_ label: String, _ value: String) -> some View {
        LabeledContent(label) { Text(value).foregroundStyle(.primary) }
    }

    private func toggle(_ label: String, _ key: WritableKeyPath<MeshStore.Transports, Bool>) -> some View {
        Toggle(label, isOn: Binding(
            get: { store.transports[keyPath: key] },
            set: { var t = store.transports; t[keyPath: key] = $0; store.setTransports(t) }
        ))
    }
}

private struct PeerRow: View {
    let peer: MeshTopology.Peer
    let view: MeshTopology.View
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(peer.name).font(.headline)
                Text("\(peer.role) · \(peer.os)\(peer.zone.isEmpty ? "" : " · \(peer.zone)")").font(.caption).foregroundStyle(Theme.dim)
            }
            if let hops = peer.hops {
                if hops == 1 {
                    HStack { ForEach(peer.direct, id: \.self) { Text(MeshTopology.label($0)).font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 4).background(Theme.card, in: Capsule()) } }
                } else {
                    Text("\(hops) hops · via \(view.name(of: peer.via))").foregroundStyle(Theme.amber)
                }
            } else {
                Text("Known, but no path right now").foregroundStyle(Theme.coral)
            }
        }
    }
}
