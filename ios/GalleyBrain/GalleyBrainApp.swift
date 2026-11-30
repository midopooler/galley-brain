import SwiftUI

@main
struct GalleyBrainApp: App {
    @State private var store = MeshStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .preferredColorScheme(.dark)
                .tint(Theme.amber)
                .task {
                    // Demo devices act as relays; keep the screen awake while the app is in front.
                    UIApplication.shared.isIdleTimerDisabled = true
                    await store.open()
                }
                #if DEBUG
                .onOpenURL { url in Task { await store.handleDebugURL(url) } }
                #endif
        }
    }
}
