//! Desktop app of WP-Assistent: a window (Nuxt UI), an icon in the system tray and the local service as a hidden child
//! process.
//!
//! Command line:
//!   wp-assistant-app                      open the window
//!   wp-assistant-app --background         start in the tray only (start of the computer)
//!   wp-assistant-app mcp-stdio            MCP over stdin/stdout for agents (no window)
//!   wp-assistant-app serve --background   the service without a window (started by mcp-stdio)
//!   wp-assistant-app credential …         Windows: passwords in the Credential Manager, see credentials.rs

#[cfg(windows)]
mod credentials;
#[cfg(target_os = "macos")]
mod mac;
mod sidecar;
mod tray;

use serde::Serialize;
use serde_json::{json, Value};
use sidecar::{ServerStatus, Sidecar};
use std::time::Duration;
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

pub fn show_main_window(app: &AppHandle) {
    // Started at login the app has no icon in the Dock until its window is needed.
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn server_status(sidecar: State<Sidecar>) -> ServerStatus {
    sidecar.status()
}

#[tauri::command]
fn restart_server(app: AppHandle) {
    std::thread::spawn(move || app.state::<Sidecar>().restart(&app));
}

/// Asks the service (`POST /api/<action>`), called from Rust: the secret stays here and the webview needs no network
/// access. The answer is `{ok: true, value}` or `{ok: false, error}`, see apps/server/src/api.ts.
#[tauri::command]
async fn api(sidecar: State<'_, Sidecar>, action: String, input: Option<Value>) -> Result<Value, String> {
    if action.is_empty() || !action.chars().all(|c| c.is_ascii_lowercase() || c == '-') {
        return Err("Ungültige Anfrage.".into());
    }
    let Some(base) = sidecar.url() else {
        return Err("Der Dienst läuft gerade nicht.".into());
    };
    let url = format!("{base}/api/{action}");
    let secret = sidecar.secret().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            // The service has a time limit for everything it does; putting back a large backup takes long.
            .timeout_global(Some(Duration::from_secs(2 * 60 * 60)))
            .timeout_connect(Some(Duration::from_secs(5)))
            // Never through an HTTP proxy from the environment: the service is local, the secret must not travel.
            .proxy(None)
            .build()
            .into();
        agent
            .post(&url)
            .header("x-wp-assistant-secret", &secret)
            .send_json(input.unwrap_or_else(|| json!({})))
            .and_then(|mut r| r.body_mut().with_config().limit(64 * 1024 * 1024).read_json())
            .map_err(|e| format!("Der Dienst antwortet nicht: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Nur Webadressen können geöffnet werden.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Open a folder in the file manager.
#[tauri::command]
fn open_folder(app: AppHandle, path: String) -> Result<(), String> {
    if !std::path::Path::new(&path).is_dir() {
        return Err("Den Ordner gibt es noch nicht.".into());
    }
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

/// Choose a folder or a file with the dialog of the system. It runs here, so the webview needs no file system access. None
/// when the person cancels.
async fn pick(app: AppHandle, title: String, start: Option<std::path::PathBuf>, folder: bool) -> Option<String> {
    let mut dialog = app.dialog().file().set_title(title);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    if let Some(dir) = start.filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let picked = tauri::async_runtime::spawn_blocking(move || {
        if folder {
            dialog.blocking_pick_folder()
        } else {
            dialog.blocking_pick_file()
        }
    });
    let path = picked.await.ok()??.into_path().ok()?;
    Some(path.display().to_string())
}

#[tauri::command]
async fn pick_folder(app: AppHandle, title: String) -> Option<String> {
    let start = app.path().picture_dir().ok();
    pick(app, title, start, true).await
}

/// The private key for SSH, usually in ~/.ssh.
#[tauri::command]
async fn pick_key(app: AppHandle, title: String) -> Option<String> {
    let start = app.path().home_dir().ok().map(|h| h.join(".ssh"));
    pick(app, title, start, false).await
}

#[derive(Serialize)]
struct AppInfo {
    version: String,
    log_dir: Option<String>,
    /// Icon in the tray: closing the window keeps the app running there (otherwise it is minimized).
    tray: bool,
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        log_dir: app.path().app_log_dir().ok().map(|p| p.display().to_string()),
        tray: app.tray_by_id(tray::TRAY_ID).is_some(),
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

pub fn run() {
    let args: Vec<std::ffi::OsString> = std::env::args_os().collect();
    if args.get(1).is_some_and(|a| a == "mcp-stdio" || a == "serve") {
        std::process::exit(sidecar::become_service(&args[1..]));
    }
    #[cfg(windows)]
    if args.get(1).is_some_and(|a| a == "credential") {
        std::process::exit(credentials::run(&args[2..]));
    }
    let background = args.iter().any(|a| a == "--background");

    let app = tauri::Builder::default()
        // A second start shows the window of the running app.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if !argv.iter().any(|a| a == "--background") {
                show_main_window(app);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            let handle = app.handle().clone();
            app.manage(Sidecar::default());
            #[cfg(target_os = "macos")]
            {
                app.set_menu(mac::menu(&handle)?)?;
                if mac::needs_moving(&std::env::current_exe().unwrap_or_default()) {
                    let text = "Zieh WP-Assistent in den Ordner „Programme“ und öffne es dort. Hier würden deine Agenten es nicht wiederfinden.";
                    let quit = handle.clone();
                    handle.dialog().message(text).title("WP-Assistent").show(move |_| quit.exit(0));
                    return Ok(());
                }
                if background {
                    app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                }
            }
            // Without a tray (e.g. GNOME without the AppIndicator extension) the window is the only way in.
            if !tray::host_available() {
                eprintln!("wp-assistant: no tray on this desktop, the window is minimized instead of hidden");
            } else if let Err(err) = tray::create(&handle) {
                eprintln!("wp-assistant: no tray icon: {err}");
            }
            if !background {
                show_main_window(&handle);
            }
            std::thread::spawn(move || handle.state::<Sidecar>().start(&handle));
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the app running: hidden in the tray, or minimized where there is no tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                #[cfg(target_os = "macos")]
                if window.is_fullscreen().unwrap_or(false) {
                    return mac::hide_from_full_screen(window.clone());
                }
                let _ = if window.app_handle().tray_by_id(tray::TRAY_ID).is_some() {
                    window.hide()
                } else {
                    window.minimize()
                };
            }
        })
        .invoke_handler(tauri::generate_handler![
            server_status,
            restart_server,
            api,
            open_external,
            open_folder,
            pick_folder,
            pick_key,
            app_info,
            quit_app
        ])
        .build(tauri::generate_context!())
        .expect("error while building the app");

    app.run(|app, event| match event {
        RunEvent::Exit => {
            // Somebody may open the app again while this one is still ending. The new one must not find this one: it would end
            // itself.
            tauri_plugin_single_instance::destroy(app);
            // macOS hands a click on the app to this process as long as it is there, so it does not wait for the service.
            let patience = if cfg!(target_os = "macos") {
                Duration::ZERO
            } else {
                sidecar::PATIENCE
            };
            app.state::<Sidecar>().stop(patience);
        }
        // The app only ends through "Beenden" (an exit with a code), never because its window went away.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        // A click on the icon in the Dock.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_main_window(app),
        _ => {}
    });
}
