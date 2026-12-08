import SwiftUI

@main
struct AndonApp: App {
    var body: some Scene {
        #if os(macOS)
        MenuBarExtra("Andon", systemImage: "tray") {
            MenuBarInbox()
        }
        .menuBarExtraStyle(.window)
        Window("Andon", id: "inbox") {
            InboxView()
        }
        .defaultLaunchBehavior(.suppressed)
        #else
        WindowGroup {
            InboxView()
        }
        #endif
    }
}

#if os(macOS)
struct MenuBarInbox: View {
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        InboxView()
            .frame(width: 360, height: 480)
            .safeAreaInset(edge: .bottom) {
                Button("Open Window") {
                    openWindow(id: "inbox")
                    NSApplication.shared.activate()
                }
                .padding()
            }
    }
}
#endif
