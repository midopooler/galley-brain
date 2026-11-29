import SwiftUI

/// Night-flight palette shared with the Android app: dark navy, amber accent.
enum Theme {
    static let amber = Color(red: 0.96, green: 0.69, blue: 0.25)
    static let navy = Color(red: 0.04, green: 0.10, blue: 0.18)
    static let card = Color(red: 0.07, green: 0.15, blue: 0.25)
    static let mint = Color(red: 0.36, green: 0.83, blue: 0.62)
    static let coral = Color(red: 1.0, green: 0.48, blue: 0.42)
    static let dim = Color(red: 0.69, green: 0.75, blue: 0.84)
}

struct CardBox<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) { content }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 14))
    }
}

func clock(_ epochMs: Int64) -> String {
    guard epochMs > 0 else { return "--:--" }
    return Date(timeIntervalSince1970: Double(epochMs) / 1000).formatted(date: .omitted, time: .shortened)
}
