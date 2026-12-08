import Foundation
import Testing

@Test func appBundleCarriesTheCLI() {
    let cli = Bundle.main.bundleURL.appending(path: "Contents/Helpers/andon")
    #expect(FileManager.default.isExecutableFile(atPath: cli.path))
}
