import SwiftUI

struct InboxView: View {
    var body: some View {
        NavigationStack {
            List {}
                .overlay {
                    ContentUnavailableView("Nothing waiting on you", systemImage: "tray")
                }
                .navigationTitle("Andon")
        }
    }
}
