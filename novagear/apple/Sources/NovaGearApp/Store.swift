import AppKit
import ApplicationServices
import NovaGearKit
import NovaUI
import Observation
import os

/// The popover's state. Follows the agent's event stream on a background thread and refetches
/// a snapshot when something changes, so nothing polls while the desk is quiet.
@MainActor @Observable
final class Store {
    var snapshot: Snapshot?
    var problem: String?
    var lastUpdated: Date?
    var loginItemEnabled = LoginItem.isEnabled
    /// Whether macOS lets NovaGear (and the agent it starts) press keys and type for deck actions.
    var keysAllowed = AXIsProcessTrusted()
    var onChange: (() -> Void)?

    @ObservationIgnored private var agent: Process?
    /// The app is quitting or being replaced: no agent may start any more.
    @ObservationIgnored private var stopping = false
    @ObservationIgnored private var checkedVersion = false
    @ObservationIgnored private let lookNow = DispatchSemaphore(value: 0)
    nonisolated private static let log = Logger(subsystem: "com.novahelm.novagear", category: "agent")
    /// What the last frozen agent held open, beside the agent's own logs.
    nonisolated private static let frozenAgentFile = FileManager.default.homeDirectoryForCurrentUser
        .appending(path: "Library/Logs/NovaGear/frozen-agent.txt")
    @ObservationIgnored private var refreshTask: Task<Void, Never>?
    @ObservationIgnored private var sliderTask: Task<Void, Never>?

    func start() {
        watchAgent()
        let thread = Thread { [weak self] in
            while true {
                do {
                    Task { @MainActor in self?.refresh() }
                    try AgentClient.followEvents { event in
                        // Live key and dial presses and log lines don't change what the menu shows.
                        if !event.contains(#""type":"input""#) && !event.contains(#""type":"log""#) {
                            Task { @MainActor in self?.refresh() }
                        }
                    }
                } catch {
                    let message = MenuText.describe(error)
                    Task { @MainActor in
                        self?.problem = message
                        self?.ensureAgent()
                    }
                }
                Thread.sleep(forTimeInterval: 2)
            }
        }
        thread.name = "novagear-events"
        thread.start()
    }

    /// Fetches a fresh snapshot after a short pause, so a burst (a dial turning) costs one fetch.
    func refresh() {
        refreshTask?.cancel()
        refreshTask = Task {
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            let result = await Task.detached { Result { try Snapshot.fetch() } }.value
            keysAllowed = AXIsProcessTrusted()
            switch result {
            case .success(let s):
                snapshot = s
                problem = nil
                lastUpdated = Date()
                replaceOutdatedAgent(s.status.version)
            case .failure(let e):
                problem = MenuText.describe(e)
            }
            onChange?()
        }
    }

    // MARK: Actions

    func run(_ action: [String: Any]) {
        nonisolated(unsafe) let action = action
        Task.detached { [weak self] in
            do { try AgentClient.action(action) } catch {
                let message = MenuText.describe(error)
                await MainActor.run { self?.problem = message }
            }
        }
    }

    func goToMode(_ id: String) { run(["do": "mode_go", "mode": id]) }

    func denyApproval(_ id: String) {
        Task.detached { [weak self] in
            do { try AgentClient.denyApproval(id) } catch {
                let message = MenuText.describe(error)
                await MainActor.run { self?.problem = message }
            }
        }
    }

    func toggleLights() { run(["do": "light_toggle"]) }

    /// Sliders send many values while dragging; only the last one in each 80 ms goes out.
    func setLights(brightness: Int? = nil, kelvin: Int? = nil) {
        sliderTask?.cancel()
        sliderTask = Task {
            try? await Task.sleep(for: .milliseconds(80))
            guard !Task.isCancelled else { return }
            var a: [String: Any] = ["do": "light_set"]
            if let brightness { a["brightness"] = brightness; a["on"] = true }
            if let kelvin { a["kelvin"] = kelvin }
            run(a)
        }
    }

    func prompterPlayPause() { run(["do": "prompter_play_pause"]) }
    func prompterRestart() { run(["do": "prompter_restart"]) }
    func nextDpiStage() { run(["do": "mouse_dpi_step", "step": 1]) }

    func toggleDeckControl() {
        Task.detached { [weak self] in
            do {
                var cfg = try JSONSerialization.jsonObject(with: AgentClient.call("GET", "/api/config")) as? [String: Any] ?? [:]
                cfg["deck_control"] = !((cfg["deck_control"] as? Bool) ?? false)
                _ = try AgentClient.call("PUT", "/api/config", body: JSONSerialization.data(withJSONObject: cfg))
            } catch {
                let message = MenuText.describe(error)
                await MainActor.run { self?.problem = message }
            }
        }
    }

    /// True when the agent is the one this app started, so the Local Network prompt belongs to
    /// this app and its switch is the one to flip.
    var launchedAgent: Bool { agent?.isRunning ?? false }

    func allowLocalNetwork() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork") {
            NSWorkspace.shared.open(url)
        }
    }

    func open(_ page: String = "", section: String? = nil) {
        Task.detached { [weak self] in
            do {
                let url = try AgentClient.panelURL(page, section: section)
                await MainActor.run { _ = NSWorkspace.shared.open(url) }
            } catch {
                let message = MenuText.describe(error)
                await MainActor.run { self?.problem = message }
            }
        }
    }

    func setStartAtLogin(_ on: Bool) {
        do {
            try LoginItem.setEnabled(on)
            if LoginItem.needsApproval {
                problem = "Allow NovaGear under System Settings › General › Login Items."
            }
        } catch {
            problem = "Open at login needs NovaGear.app in Applications: \(error.localizedDescription)"
        }
        loginItemEnabled = LoginItem.isEnabled
    }

    func quit() {
        stopAgent()
        NSApp.terminate(nil)
    }

    /// Asks macOS to add NovaGear to the Accessibility list (it only appears once asked) and
    /// opens that list so the switch is one click away.
    func allowKeys() {
        // kAXTrustedCheckOptionPrompt's value; the imported global isn't concurrency-safe in Swift 6.
        keysAllowed = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
        if !keysAllowed,
           let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility") {
            NSWorkspace.shared.open(url)
        }
    }

    // MARK: Agent

    /// The bundled agent (Contents/Helpers, or beside the app binary in a dev build).
    nonisolated static let helper: URL? = {
        let exe = Bundle.main.executableURL?.deletingLastPathComponent()
        let candidates = [
            Bundle.main.bundleURL.appending(path: "Contents/Helpers/novagear-agent"),
            exe?.appending(path: "novagear-agent"),
        ].compactMap { $0 }
        return candidates.first { FileManager.default.isExecutableFile(atPath: $0.path) }
    }()

    /// Looks at the agent now instead of at the next turn: starts it if nothing is on the port, and restarts it once it
    /// has been silent for a while. An agent started elsewhere is left alone.
    func ensureAgent() { lookNow.signal() }

    /// The one place that starts and restarts the agent, on its own thread because every look can block.
    private func watchAgent() {
        let lookNow = lookNow
        let thread = Thread { [weak self] in
            var watch = AgentWatch()
            while true {
                let health = AgentClient.health()
                let running = !AgentProcess.running(helper: Self.helper).isEmpty
                switch watch.note(health, processRunning: running, now: ProcessInfo.processInfo.systemUptime) {
                case .none: break
                case .start: Task { @MainActor in self?.startAgent() }
                case .restart:
                    if running {
                        Self.log.error("the agent stopped answering; restarting it")
                        AgentProcess.recordOpenFiles(helper: Self.helper, to: Self.frozenAgentFile)
                        AgentProcess.stop(helper: Self.helper)
                        Task { @MainActor in self?.startAgent() }
                    } else {
                        Task { @MainActor in
                            self?.problem = "An agent that NovaGear didn't start has stopped answering. Quit it to let NovaGear start its own."
                        }
                    }
                }
                _ = lookNow.wait(timeout: .now() + watch.interval)
                // Several asks while one look was blocked are one more look.
                while lookNow.wait(timeout: .now()) == .success {}
            }
        }
        thread.name = "novagear-watch"
        thread.start()
    }

    private func startAgent() {
        if stopping { return }
        if let agent, agent.isRunning { return }
        guard let path = Self.helper else {
            problem = "The NovaGear agent isn't running, and this copy of the app doesn't include it."
            return
        }
        let p = Process()
        p.executableURL = path
        do {
            try p.run()
            agent = p
        } catch {
            problem = "Couldn't start the agent: \(error.localizedDescription)"
        }
    }

    /// Stops the agent this app started, and doesn't start another. For when the app itself is about to quit.
    func stopAgent() {
        stopping = true
        agent?.terminate()
    }

    /// Before an update replaces the app: also stops an agent left behind by an earlier copy, so the new app starts its
    /// own version.
    func stopEveryAgent() {
        stopping = true
        AgentProcess.stop(helper: Self.helper)
    }

    /// An agent from an older copy of the app can outlive an update. It is replaced once; one built by hand isn't ours.
    private func replaceOutdatedAgent(_ version: String) {
        guard !checkedVersion, !version.isEmpty else { return }
        checkedVersion = true
        let mine = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
        guard let mine, mine != version else { return }
        Task.detached { [weak self] in
            guard !AgentProcess.running(helper: Self.helper).isEmpty else { return }
            Self.log.notice("replacing agent \(version, privacy: .public) with \(mine, privacy: .public)")
            AgentProcess.stop(helper: Self.helper)
            await self?.ensureAgent()
        }
    }
}
