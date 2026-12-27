//! Watching the agent's own health: the open-file limit and count, failed connections, and
//! a check that the runtime thread still runs. An agent that has frozen can't say so over
//! its API, so all of this goes to the log.

use std::io::ErrorKind;
use std::sync::mpsc::RecvTimeoutError;
use std::time::{Duration, Instant};

/// Open files wanted at once. macOS gives an app 256, and at the limit every new connection
/// waits unanswered.
#[cfg(unix)]
const WANTED_FILES: libc::rlim_t = 4096;
/// How often the open files are counted into the log.
const COUNT_EVERY: Duration = Duration::from_secs(60 * 60);
/// How often the runtime is asked for a sign of life.
const BEAT_EVERY: Duration = Duration::from_secs(60);
/// A runtime that hasn't answered for this long is stuck.
const BEAT_WAIT: Duration = Duration::from_secs(30);
/// The wait after a failed accept: at the file limit it would otherwise fail in a loop.
const ACCEPT_PAUSE: Duration = Duration::from_secs(1);
/// Failed connections are logged at most this often, so they can't push out the log's history.
const ACCEPT_LOG_EVERY: Duration = Duration::from_secs(60);

/// Raises the soft open-file limit to `WANTED_FILES`, or to the hard limit if that is lower.
/// Returns the limit now in force.
#[cfg(unix)]
pub fn raise_file_limit() -> std::io::Result<u64> {
    let mut lim = libc::rlimit {
        rlim_cur: 0,
        rlim_max: 0,
    };
    // SAFETY: `lim` is a valid rlimit for the call to fill in.
    if unsafe { libc::getrlimit(libc::RLIMIT_NOFILE, &mut lim) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    let wanted = WANTED_FILES.min(lim.rlim_max);
    if lim.rlim_cur < wanted {
        lim.rlim_cur = wanted;
        // SAFETY: `lim` is a valid rlimit; only the soft limit changed.
        if unsafe { libc::setrlimit(libc::RLIMIT_NOFILE, &lim) } != 0 {
            return Err(std::io::Error::last_os_error());
        }
    }
    // rlim_t is u64 on macOS and Linux, but not on every Unix.
    #[allow(clippy::useless_conversion)]
    Ok(lim.rlim_cur.into())
}

/// Open files by kind. A count that only grows is a leak, and the kind says where to look.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct OpenFiles {
    pub sockets: usize,
    pub files: usize,
    pub pipes: usize,
    pub other: usize,
}

impl OpenFiles {
    pub fn total(&self) -> usize {
        self.sockets + self.files + self.pipes + self.other
    }
}

impl std::fmt::Display for OpenFiles {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} open files ({} sockets, {} files, {} pipes, {} other)",
            self.total(),
            self.sockets,
            self.files,
            self.pipes,
            self.other
        )
    }
}

/// Counts this process's open files. Asks about each number in turn instead of listing
/// `/dev/fd`, which needs a free file itself and so fails exactly when the count matters.
#[cfg(unix)]
pub fn open_files() -> OpenFiles {
    let mut n = OpenFiles::default();
    for fd in 0..WANTED_FILES as libc::c_int {
        // SAFETY: fstat only writes to `st`, and an unused number just fails with EBADF.
        let mut st: libc::stat = unsafe { std::mem::zeroed() };
        if unsafe { libc::fstat(fd, &mut st) } != 0 {
            continue;
        }
        match st.st_mode & libc::S_IFMT {
            libc::S_IFSOCK => n.sockets += 1,
            libc::S_IFREG | libc::S_IFDIR => n.files += 1,
            libc::S_IFIFO => n.pipes += 1,
            _ => n.other += 1,
        }
    }
    n
}

#[cfg(unix)]
fn log_open_files() {
    tracing::info!("{}", open_files());
}
#[cfg(not(unix))]
fn log_open_files() {}

/// Starts the watching thread. It is a plain thread, so it can still write to the log when
/// the runtime can't.
pub fn watch(rt: tokio::runtime::Handle) {
    let started = std::thread::Builder::new()
        .name("health".into())
        .spawn(move || {
            let mut counted: Option<Instant> = None;
            loop {
                if counted.is_none_or(|t| t.elapsed() >= COUNT_EVERY) {
                    log_open_files();
                    counted = Some(Instant::now());
                }
                match beat(&rt, BEAT_WAIT) {
                    Beat::Alive => {}
                    Beat::Gone => return,
                    Beat::Late(answer) => {
                        tracing::error!(
                            "the agent has not run for {} s: it is stuck",
                            BEAT_WAIT.as_secs()
                        );
                        log_open_files();
                        let since = Instant::now();
                        // Waits as long as it takes, so one freeze is one line.
                        if answer.recv().is_err() {
                            return;
                        }
                        tracing::warn!(
                            "the agent runs again after {} s more",
                            since.elapsed().as_secs()
                        );
                    }
                }
                std::thread::sleep(BEAT_EVERY);
            }
        });
    if let Err(e) = started {
        tracing::warn!("the health check could not start: {e}");
    }
}

enum Beat {
    Alive,
    /// No answer yet; it may still come.
    Late(std::sync::mpsc::Receiver<()>),
    /// The runtime has shut down.
    Gone,
}

/// Asks the runtime to run one small task and waits up to `wait` for it.
fn beat(rt: &tokio::runtime::Handle, wait: Duration) -> Beat {
    let (tx, rx) = std::sync::mpsc::channel();
    rt.spawn(async move {
        let _ = tx.send(());
    });
    match rx.recv_timeout(wait) {
        Ok(()) => Beat::Alive,
        Err(RecvTimeoutError::Timeout) => Beat::Late(rx),
        Err(RecvTimeoutError::Disconnected) => Beat::Gone,
    }
}

/// A listener that logs the connections it could not accept. Axum's own listeners retry
/// without a word, which made an agent out of files look frozen for no reason.
pub struct Logged<L> {
    inner: L,
    logged: Option<Instant>,
}

impl<L> Logged<L> {
    pub fn new(inner: L) -> Self {
        Logged {
            inner,
            logged: None,
        }
    }

    /// Logs a failed accept, and waits before the next try.
    async fn failed(&mut self, e: std::io::Error) {
        // The caller hung up first: nothing is wrong here.
        if matches!(
            e.kind(),
            ErrorKind::ConnectionRefused
                | ErrorKind::ConnectionAborted
                | ErrorKind::ConnectionReset
        ) {
            return;
        }
        if self.logged.is_none_or(|t| t.elapsed() >= ACCEPT_LOG_EVERY) {
            self.logged = Some(Instant::now());
            tracing::error!("could not accept a connection: {e}");
            log_open_files();
        }
        tokio::time::sleep(ACCEPT_PAUSE).await;
    }
}

impl axum::serve::Listener for Logged<tokio::net::TcpListener> {
    type Io = tokio::net::TcpStream;
    type Addr = std::net::SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            match self.inner.accept().await {
                Ok(c) => return c,
                Err(e) => self.failed(e).await,
            }
        }
    }

    fn local_addr(&self) -> std::io::Result<Self::Addr> {
        self.inner.local_addr()
    }
}

#[cfg(unix)]
impl axum::serve::Listener for Logged<tokio::net::UnixListener> {
    type Io = tokio::net::UnixStream;
    type Addr = tokio::net::unix::SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        loop {
            match self.inner.accept().await {
                Ok(c) => return c,
                Err(e) => self.failed(e).await,
            }
        }
    }

    fn local_addr(&self) -> std::io::Result<Self::Addr> {
        self.inner.local_addr()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn counts_open_files_by_kind() {
        // Other tests open files at the same time, so hold enough to stand out.
        let before = open_files();
        let held: Vec<_> = (0..200)
            .map(|_| std::os::unix::net::UnixStream::pair().unwrap())
            .collect();
        let during = open_files();
        assert!(
            during.sockets >= before.sockets + 300,
            "{before} then {during}"
        );
        drop(held);
        assert!(open_files().sockets < during.sockets);
    }

    #[cfg(unix)]
    #[test]
    fn the_file_limit_only_goes_up() {
        let first = raise_file_limit().unwrap();
        assert!(first >= 256);
        assert_eq!(raise_file_limit().unwrap(), first);
    }

    #[test]
    fn a_blocked_runtime_misses_its_beat_and_a_free_one_does_not() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let handle = rt.handle().clone();
        // Nothing drives the runtime yet, just as when its one thread is stuck.
        let Beat::Late(answer) = beat(&handle, Duration::from_millis(50)) else {
            panic!("a runtime nobody drives can't answer");
        };
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let running = std::thread::spawn(move || {
            let _ = rt.block_on(stopped);
        });
        assert!(answer.recv_timeout(Duration::from_secs(10)).is_ok());
        assert!(matches!(
            beat(&handle, Duration::from_secs(10)),
            Beat::Alive
        ));
        let _ = stop.send(());
        running.join().unwrap();
        assert!(matches!(beat(&handle, Duration::from_secs(10)), Beat::Gone));
    }

    #[tokio::test]
    async fn a_failed_accept_is_logged_once_a_minute() {
        let inner = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut l = Logged::new(inner);
        l.failed(ErrorKind::ConnectionAborted.into()).await;
        assert!(l.logged.is_none(), "a caller that hung up is not a problem");
        l.failed(std::io::Error::other("too many open files")).await;
        let first = l.logged.unwrap();
        l.failed(std::io::Error::other("too many open files")).await;
        assert_eq!(l.logged, Some(first));
    }
}
