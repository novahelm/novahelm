import AppKit
import Observation
import Sparkle

/// Updates for the downloaded app, through Sparkle and its standard windows. Only a release build carries a feed address
/// and key (scripts/build-mac-app.sh), so a build from source never checks for updates.
@MainActor @Observable
final class AppUpdater: NSObject {
    /// The version a daily check found while NovaGear was in the background, for the popover to offer quietly.
    private(set) var available: String?

    @ObservationIgnored private var controller: SPUStandardUpdaterController?
    @ObservationIgnored private let beforeRelaunch: () -> Void

    var isEnabled: Bool { controller != nil }

    /// `beforeRelaunch` runs just before the updated app replaces this one.
    init(beforeRelaunch: @escaping () -> Void) {
        self.beforeRelaunch = beforeRelaunch
        super.init()
        let info = Bundle.main.infoDictionary
        guard info?["NovaGearChannel"] as? String == "stable", info?["SUFeedURL"] != nil else { return }
        controller = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: self, userDriverDelegate: self)
    }

    func check() {
        // A menu bar app isn't frontmost, and Sparkle's window would open behind the others.
        NSApp.activate()
        controller?.checkForUpdates(nil)
    }
}

extension AppUpdater: SPUUpdaterDelegate {
    func updaterWillRelaunchApplication(_ updater: SPUUpdater) { beforeRelaunch() }
}

extension AppUpdater: @preconcurrency SPUStandardUserDriverDelegate {
    var supportsGentleScheduledUpdateReminders: Bool { true }

    func standardUserDriverShouldHandleShowingScheduledUpdate(_ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool) -> Bool {
        immediateFocus
    }

    func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        available = handleShowingUpdate ? nil : update.displayVersionString
    }

    func standardUserDriverDidReceiveUserAttention(forUpdate update: SUAppcastItem) { available = nil }

    func standardUserDriverWillFinishUpdateSession() { available = nil }
}
