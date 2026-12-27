import Darwin
import Foundation

/// What one look at the agent's port found.
public enum AgentHealth: Equatable, Sendable {
    /// The agent proved itself.
    case answering
    /// Nothing is listening.
    case notRunning
    /// Something is listening and says nothing: how a frozen agent looks.
    case silent
    /// Something else is on the port.
    case stranger
}

extension AgentClient {
    /// Asks the agent to prove itself. Blocking for up to about `timeout`: call it off the main thread.
    public static func health(timeout: TimeInterval = 5) -> AgentHealth {
        do {
            guard let token = try? readToken() else {
                // No token yet: the agent never ran here, so anything on the port isn't it.
                _ = try Connection(timeout: timeout)
                return .stranger
            }
            _ = try verifiedConnection(token: token, timeout: timeout)
            return .answering
        } catch AgentError.notRunning {
            return .notRunning
        } catch AgentError.notAnswering {
            return .silent
        } catch {
            return .stranger
        }
    }
}

/// Decides when to start or restart the agent from a series of looks at it. Pure, so the timing can be tested.
public struct AgentWatch: Sendable {
    public enum Step: Equatable, Sendable { case none, start, restart }

    /// A frozen agent is restarted once it has been silent this long, over at least `minSilent` looks. A Mac that is
    /// waking up or busy can miss one.
    public static let patience: TimeInterval = 20
    public static let minSilent = 3

    private var silentSince: TimeInterval?
    private var silentLooks = 0

    public init() {}

    /// Seconds to wait before the next look.
    public var interval: TimeInterval { silentLooks > 0 ? 5 : 30 }

    /// `processRunning`: an agent from NovaGear.app is running, whether or not it answers. `now` is any steady clock.
    public mutating func note(_ health: AgentHealth, processRunning: Bool, now: TimeInterval) -> Step {
        switch health {
        case .answering, .stranger:
            reset()
            return .none
        case .notRunning where !processRunning:
            reset()
            return .start
        case .notRunning, .silent:
            // A running agent that isn't listening is starting up, or stuck with a full queue of callers.
            silentLooks += 1
            let since = silentSince ?? now
            silentSince = since
            guard silentLooks >= Self.minSilent, now - since >= Self.patience else { return .none }
            reset()
            return .restart
        }
    }

    private mutating func reset() {
        silentSince = nil
        silentLooks = 0
    }
}

/// The agent processes that belong to NovaGear.app, including one left behind by a copy of the app that died.
public enum AgentProcess {
    static let bundledPath = "/NovaGear.app/Contents/Helpers/novagear-agent"

    /// Whether a program at `path` is the app's agent: the one this copy would start, or one inside another copy of the
    /// app. An agent built and started by hand is not.
    static func isOurs(path: String, helper: String?) -> Bool {
        path == helper || path.hasSuffix(bundledPath)
    }

    public static func running(helper: URL?) -> [pid_t] {
        let helper = helper.flatMap { realPath($0.path) }
        // Room for processes that start between the two calls.
        var pids = [pid_t](repeating: 0, count: max(0, Int(proc_listallpids(nil, 0))) + 64)
        let n = proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size))
        guard n > 0 else { return [] }
        return pids.prefix(Int(n)).filter { pid in
            pid > 0 && path(of: pid).map { isOurs(path: $0, helper: helper) } == true
        }
    }

    /// The path as the kernel spells it. Foundation's own way drops the /private in front of /var and /tmp.
    private static func realPath(_ path: String) -> String? {
        guard let p = realpath(path, nil) else { return nil }
        defer { free(p) }
        return String(cString: p)
    }

    static func path(of pid: pid_t) -> String? {
        var buffer = [UInt8](repeating: 0, count: 4 * Int(MAXPATHLEN))
        let n = proc_pidpath(pid, &buffer, UInt32(buffer.count))
        return n > 0 ? String(decoding: buffer.prefix(Int(n)), as: UTF8.self) : nil
    }

    /// Asks each of the app's agents to stop and ends any that haven't after `grace` seconds (a frozen one can't act on
    /// the request). Blocking: call it off the main thread.
    public static func stop(helper: URL?, grace: TimeInterval = 5) {
        for pid in running(helper: helper) { kill(pid, SIGTERM) }
        let deadline = Date().addingTimeInterval(grace)
        while !running(helper: helper).isEmpty {
            if Date() >= deadline {
                // Looked up again, so a number that now belongs to another program is never ended.
                for pid in running(helper: helper) { kill(pid, SIGKILL) }
                return
            }
            Thread.sleep(forTimeInterval: 0.1)
        }
    }

    /// Lists the files and connections the app's agents hold into `file`, for finding out why one froze. It stays on this
    /// Mac, readable by this user only. Blocking.
    public static func recordOpenFiles(helper: URL?, to file: URL) {
        let pids = running(helper: helper)
        guard !pids.isEmpty,
              FileManager.default.createFile(atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600]),
              let out = try? FileHandle(forWritingTo: file) else { return }
        defer { try? out.close() }
        let p = Process()
        p.executableURL = URL(filePath: "/usr/sbin/lsof")
        p.arguments = ["-nP", "-p", pids.map(String.init).joined(separator: ",")]
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        guard (try? p.run()) != nil else { return }
        // lsof can hang on a dead network drive; the restart must not wait for it.
        let deadline = Date().addingTimeInterval(10)
        while p.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.1) }
        if p.isRunning { p.terminate() }
    }
}
