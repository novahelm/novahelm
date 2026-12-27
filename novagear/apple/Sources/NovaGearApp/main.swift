import AppKit

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    private let store = Store()
    private var controller: StatusItemController?
    private var updater: AppUpdater?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let store = store
        let updater = AppUpdater(beforeRelaunch: { store.stopEveryAgent() })
        self.updater = updater
        controller = StatusItemController(store: store, updater: updater)
        store.start()
    }

    func applicationWillTerminate(_ notification: Notification) { store.stopAgent() }
}

let app = NSApplication.shared
// Menu bar only: no Dock icon, no app switcher entry.
app.setActivationPolicy(.accessory)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
