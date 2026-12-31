//! The local service: the program `wp-assistant` (a Node.js single executable shipped next to this app) runs as a hidden
//! child process in "app mode".
//!
//! Contract (apps/server/src/app-mode.ts):
//! - started as `wp-assistant --app` with `WP_ASSISTANT_UI_SECRET` (secret for /api/*) and `WP_ASSISTANT_APP` (this app's
//!   executable, for the autostart and the entries in agents);
//! - stdout carries one JSON event per line: `ready` (with the URL) or `error`;
//! - it stops when its stdin is closed. When an agent is changing a site at that moment, it finishes that first, so it is
//!   never killed.

use serde::{Deserialize, Serialize};
use std::ffi::{OsStr, OsString};
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// Restarts after a crash within this window; more than `MAX_RESTARTS` and we give up and show the error.
const RESTART_WINDOW: Duration = Duration::from_secs(120);
const MAX_RESTARTS: usize = 4;
/// How long to wait for the program when it is asked to stop.
pub const PATIENCE: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ServerState {
    Starting,
    Running,
    Error,
    Stopped,
}

#[derive(Clone, Serialize, Debug)]
pub struct ServerStatus {
    pub state: ServerState,
    pub url: Option<String>,
    /// `failed`, `crashed` or `missing` when `state` is `error`.
    pub code: Option<String>,
    pub message: Option<String>,
}

impl ServerStatus {
    fn new(state: ServerState) -> Self {
        Self {
            state,
            url: None,
            code: None,
            message: None,
        }
    }

    fn error(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: Some(code.into()),
            message: Some(message.into()),
            ..Self::new(ServerState::Error)
        }
    }
}

/// One line on the program's stdout.
#[derive(Deserialize, Debug, PartialEq)]
#[serde(tag = "event", rename_all = "snake_case")]
pub enum Event {
    Ready {
        url: String,
    },
    Error {
        code: String,
        #[serde(default)]
        message: String,
    },
}

pub fn parse_event(line: &str) -> Option<Event> {
    serde_json::from_str(line.trim()).ok()
}

/// What an unexpected end means, from the exit code and the last error event.
pub fn exit_status(code: Option<i32>, last_error: Option<&(String, String)>) -> ServerStatus {
    match last_error {
        Some((code, message)) => ServerStatus::error(code, message.clone()),
        None => ServerStatus::error(
            "crashed",
            format!(
                "Der Dienst wurde unerwartet beendet (Code {}).",
                code.map_or("?".into(), |c| c.to_string())
            ),
        ),
    }
}

struct Inner {
    status: ServerStatus,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    /// Incremented for every start; threads of an older process ignore themselves.
    generation: u64,
    stopping: bool,
    restarts: Vec<Instant>,
}

pub struct Sidecar {
    inner: Mutex<Inner>,
    secret: String,
}

/// The program next to this app's executable (Tauri puts `externalBin` there).
pub fn sidecar_path() -> PathBuf {
    if let Some(p) = std::env::var_os("WP_ASSISTANT_SIDECAR") {
        return PathBuf::from(p);
    }
    let exe = std::env::current_exe().unwrap_or_default();
    exe.parent()
        .unwrap_or(Path::new(""))
        .join(format!("wp-assistant{}", std::env::consts::EXE_SUFFIX))
}

/// The command that starts this app: the AppImage file itself (its mount point changes with every start), otherwise this
/// executable.
pub fn app_launch_path() -> PathBuf {
    let exe = std::env::current_exe().unwrap_or_default();
    own_appimage(&exe, std::env::var_os("APPDIR"), std::env::var_os("APPIMAGE")).unwrap_or(exe)
}

/// The AppImage that this executable lies in. Programs inherit these variables: started from the AppImage of another
/// program (a terminal, an agent), they name that one.
fn own_appimage(exe: &Path, appdir: Option<OsString>, appimage: Option<OsString>) -> Option<PathBuf> {
    let appdir = PathBuf::from(appdir.filter(|d| !d.is_empty())?);
    // The executable is known by its real path, the folder may be given through a link (/tmp).
    let appdir = appdir.canonicalize().unwrap_or(appdir);
    let appimage = appimage.filter(|f| !f.is_empty())?;
    exe.starts_with(appdir).then(|| appimage.into())
}

/// An AppImage adds its own folders to variables such as LD_LIBRARY_PATH. The service starts programs of the system (ssh,
/// secret-tool, claude), which must not get those libraries. Returns the variables to change; None: remove it.
pub fn system_env(
    vars: impl Iterator<Item = (OsString, OsString)>,
    appdir: Option<&OsStr>,
) -> Vec<(OsString, Option<OsString>)> {
    let Some(appdir) = appdir.and_then(OsStr::to_str).filter(|d| d.len() > 1) else {
        return Vec::new();
    };
    vars.filter_map(|(name, value)| {
        let text = value.to_str()?;
        if name == "APPIMAGE" || !text.contains(appdir) {
            return None;
        }
        let kept: Vec<&str> = text.split(':').filter(|p| !p.starts_with(appdir)).collect();
        let kept = kept.join(":");
        Some((name, (!kept.is_empty()).then(|| kept.into())))
    })
    .collect()
}

fn command(args: &[OsString]) -> Command {
    let mut cmd = Command::new(sidecar_path());
    cmd.args(args);
    let appdir = std::env::var_os("APPDIR").filter(|_| std::env::var_os("APPIMAGE").is_some());
    for (name, value) in system_env(std::env::vars_os(), appdir.as_deref()) {
        match value {
            Some(v) => cmd.env(name, v),
            None => cmd.env_remove(name),
        };
    }
    cmd.env("WP_ASSISTANT_APP", app_launch_path());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// `wp-assistant-app mcp-stdio` (started by an agent) and `… serve --background` (started by mcp-stdio): this process becomes
/// the service program, without a window. Returns only on failure.
#[cfg(unix)]
pub fn become_service(args: &[OsString]) -> i32 {
    use std::os::unix::process::CommandExt;
    let err = command(args).exec();
    eprintln!("wp-assistant: cannot start {}: {err}", sidecar_path().display());
    1
}

/// In Windows agents start the service program itself. This is for entries made by hand.
#[cfg(not(unix))]
pub fn become_service(args: &[OsString]) -> i32 {
    match command(args).status() {
        Ok(status) => status.code().unwrap_or(1),
        Err(err) => {
            eprintln!("wp-assistant: cannot start {}: {err}", sidecar_path().display());
            1
        }
    }
}

fn random_secret() -> String {
    let bytes: [u8; 24] = rand::random();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

impl Default for Sidecar {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner {
                status: ServerStatus::new(ServerState::Stopped),
                child: None,
                stdin: None,
                generation: 0,
                stopping: false,
                restarts: Vec::new(),
            }),
            secret: random_secret(),
        }
    }
}

impl Sidecar {
    pub fn secret(&self) -> &str {
        &self.secret
    }

    pub fn status(&self) -> ServerStatus {
        self.inner.lock().unwrap().status.clone()
    }

    /// The URL while it runs.
    pub fn url(&self) -> Option<String> {
        self.status().url
    }

    fn set_status(&self, app: &AppHandle, status: ServerStatus) {
        self.inner.lock().unwrap().status = status.clone();
        crate::tray::refresh(app);
        let _ = app.emit("server-status", status);
    }

    /// Start the program (no-op while one is running).
    pub fn start(&self, app: &AppHandle) {
        let mut inner = self.inner.lock().unwrap();
        if inner.child.is_some() {
            return;
        }
        inner.stopping = false;
        inner.generation += 1;
        let generation = inner.generation;
        let spawned = command(&["--app".into()])
            .env("WP_ASSISTANT_UI_SECRET", &self.secret)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();
        let mut child = match spawned {
            Ok(child) => child,
            Err(err) => {
                drop(inner);
                let code = if sidecar_path().exists() { "failed" } else { "missing" };
                let message = format!("{} startet nicht: {err}", sidecar_path().display());
                self.set_status(app, ServerStatus::error(code, message));
                return;
            }
        };
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        inner.stdin = child.stdin.take();
        inner.child = Some(child);
        drop(inner);
        self.set_status(app, ServerStatus::new(ServerState::Starting));

        if let Some(stderr) = stderr {
            let mut log = log_file(app);
            thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    if let Some(f) = log.as_mut() {
                        let _ = writeln!(f, "{line}");
                    }
                }
            });
        }
        if let Some(stdout) = stdout {
            let app = app.clone();
            thread::spawn(move || {
                let sidecar = app.state::<Sidecar>();
                let mut last_error: Option<(String, String)> = None;
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    match parse_event(&line) {
                        Some(Event::Ready { url }) if sidecar.is_current(generation) => sidecar.set_status(
                            &app,
                            ServerStatus {
                                url: Some(url),
                                ..ServerStatus::new(ServerState::Running)
                            },
                        ),
                        Some(Event::Error { code, message }) => last_error = Some((code, message)),
                        _ => {}
                    }
                }
                // stdout closed: the process ended (or is about to).
                sidecar.on_exit(&app, generation, last_error);
            });
        }
    }

    /// Still the process of this start, and nobody asked it to stop.
    fn is_current(&self, generation: u64) -> bool {
        let inner = self.inner.lock().unwrap();
        inner.generation == generation && !inner.stopping
    }

    fn on_exit(&self, app: &AppHandle, generation: u64, last_error: Option<(String, String)>) {
        if !self.is_current(generation) {
            return;
        }
        let mut inner = self.inner.lock().unwrap();
        inner.stdin = None;
        let code = inner
            .child
            .take()
            .and_then(|mut c| wait(&mut c, Duration::from_secs(3)));
        let status = exit_status(code, last_error.as_ref());
        let now = Instant::now();
        inner.restarts.retain(|t| now.duration_since(*t) < RESTART_WINDOW);
        let retry = status.code.as_deref() == Some("crashed") && inner.restarts.len() < MAX_RESTARTS;
        if retry {
            inner.restarts.push(now);
        }
        let attempt = inner.restarts.len() as u64;
        drop(inner);
        if !retry {
            self.set_status(app, status);
            return;
        }
        self.set_status(app, ServerStatus::new(ServerState::Starting));
        let app = app.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(attempt));
            let sidecar = app.state::<Sidecar>();
            if sidecar.is_current(generation) {
                sidecar.start(&app);
            }
        });
    }

    /// Ask the program to stop by closing its stdin. Usually it is gone at once; when it still finishes a change of a site,
    /// it goes on by itself, without somebody waiting for it.
    pub fn stop(&self, patience: Duration) {
        let mut inner = self.inner.lock().unwrap();
        inner.stopping = true;
        inner.stdin = None;
        if let Some(mut child) = inner.child.take() {
            wait(&mut child, patience);
        }
        inner.status = ServerStatus::new(ServerState::Stopped);
    }

    /// Start again (button "Erneut versuchen" after an error).
    pub fn restart(&self, app: &AppHandle) {
        self.stop(PATIENCE);
        self.inner.lock().unwrap().restarts.clear();
        self.start(app);
    }
}

/// The exit code, None when it is still running or was killed.
fn wait(child: &mut Child, timeout: Duration) -> Option<i32> {
    let until = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(None) if Instant::now() < until => thread::sleep(Duration::from_millis(30)),
            Ok(Some(status)) => return status.code(),
            _ => return None,
        }
    }
}

/// The program's diagnostics (stderr) go to `service.log` in the app's log folder; it is started anew when it grew larger
/// than 2 MB.
fn log_file(app: &AppHandle) -> Option<File> {
    let dir = app.path().app_log_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join("service.log");
    let too_big = std::fs::metadata(&path)
        .map(|m| m.len() > 2 * 1024 * 1024)
        .unwrap_or(false);
    OpenOptions::new()
        .create(true)
        .append(!too_big)
        .write(true)
        .truncate(too_big)
        .open(path)
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_events() {
        assert_eq!(
            parse_event(r#"{"event":"ready","url":"http://127.0.0.1:8787","version":"0.6.0"}"#),
            Some(Event::Ready {
                url: "http://127.0.0.1:8787".into()
            })
        );
        assert_eq!(
            parse_event(r#"{"event":"error","code":"failed","message":"kaputt"}"#),
            Some(Event::Error {
                code: "failed".into(),
                message: "kaputt".into()
            })
        );
        assert_eq!(parse_event("irgendein Text"), None);
        assert_eq!(parse_event(r#"{"event":"unknown"}"#), None);
    }

    #[test]
    fn explains_an_unexpected_end() {
        assert_eq!(exit_status(Some(1), None).code.as_deref(), Some("crashed"));
        assert_eq!(exit_status(None, None).code.as_deref(), Some("crashed"));
        // the error event wins over the exit code
        let s = exit_status(Some(1), Some(&("failed".into(), "kaputt".into())));
        assert_eq!(
            (s.code.as_deref(), s.message.as_deref()),
            (Some("failed"), Some("kaputt"))
        );
        assert_eq!(s.state, ServerState::Error);
    }

    #[test]
    fn programs_of_the_system_do_not_get_the_libraries_of_an_appimage() {
        let vars = || {
            [
                ("LD_LIBRARY_PATH", "/tmp/.mount_x/usr/lib:/opt/lib:/tmp/.mount_x/lib"),
                ("GTK_PATH", "/tmp/.mount_x/usr/lib/gtk-3.0"),
                ("PATH", "/usr/bin:/bin"),
                ("APPIMAGE", "/home/x/WP-Assistent.AppImage"),
            ]
            .into_iter()
            .map(|(k, v)| (OsString::from(k), OsString::from(v)))
        };
        assert_eq!(
            system_env(vars(), Some(OsStr::new("/tmp/.mount_x"))),
            vec![
                ("LD_LIBRARY_PATH".into(), Some("/opt/lib".into())),
                ("GTK_PATH".into(), None)
            ]
        );
        assert!(system_env(vars(), None).is_empty());
        assert!(system_env(vars(), Some(OsStr::new("/"))).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn only_the_appimage_of_this_program_counts() {
        let image = |exe: &str, appdir: Option<&str>, appimage: Option<&str>| {
            own_appimage(Path::new(exe), appdir.map(Into::into), appimage.map(Into::into))
        };
        let file = "/home/x/WP-Assistent.AppImage";
        assert_eq!(
            image(
                "/tmp/.mount_x/usr/bin/wp-assistant-app",
                Some("/tmp/.mount_x"),
                Some(file)
            ),
            Some(file.into())
        );
        // started from the AppImage of another program
        let other = "/home/x/Terminal.AppImage";
        assert_eq!(
            image("/usr/bin/wp-assistant-app", Some("/tmp/.mount_y"), Some(other)),
            None
        );
        assert_eq!(
            image(
                "/tmp/.mount_y2/usr/bin/wp-assistant-app",
                Some("/tmp/.mount_y"),
                Some(other)
            ),
            None
        );
        assert_eq!(image("/usr/bin/wp-assistant-app", None, Some(other)), None);
        assert_eq!(image("/usr/bin/wp-assistant-app", Some(""), Some(other)), None);
        assert_eq!(image("/usr/bin/wp-assistant-app", None, None), None);
        // the folder is given through a link
        let dir = std::env::temp_dir().join(format!("wpa-link-{}", random_secret()));
        std::fs::create_dir_all(dir.join("real")).unwrap();
        std::os::unix::fs::symlink(dir.join("real"), dir.join("link")).unwrap();
        let exe = dir.canonicalize().unwrap().join("real/usr/bin/app");
        assert_eq!(
            image(exe.to_str().unwrap(), dir.join("link").to_str(), Some(file)),
            Some(file.into())
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn secret_is_random_hex() {
        let a = random_secret();
        assert_eq!(a.len(), 48);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, random_secret());
    }
}
