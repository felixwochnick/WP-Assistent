//! The icon in the system tray: the app keeps running there when its window is closed.

use crate::sidecar::{ServerState, Sidecar};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

pub const TRAY_ID: &str = "main";

/// Can this desktop show tray icons? Linux: only with a StatusNotifier host (KDE, most desktops; GNOME only with the
/// AppIndicator extension) – the library would create an icon nobody sees.
pub fn host_available() -> bool {
    #[cfg(target_os = "linux")]
    {
        use gio::prelude::*;
        let Ok(bus) = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE) else {
            return false;
        };
        bus.call_sync(
            Some("org.freedesktop.DBus"),
            "/org/freedesktop/DBus",
            "org.freedesktop.DBus",
            "NameHasOwner",
            Some(&("org.kde.StatusNotifierWatcher",).to_variant()),
            Some(gio::glib::VariantTy::new("(b)").expect("valid type")),
            gio::DBusCallFlags::NONE,
            2000,
            gio::Cancellable::NONE,
        )
        .ok()
        .and_then(|v| v.get::<(bool,)>())
        .is_some_and(|(owned,)| owned)
    }
    #[cfg(not(target_os = "linux"))]
    true
}

fn status_text(app: &AppHandle) -> &'static str {
    match app.state::<Sidecar>().status().state {
        ServerState::Starting => "Startet …",
        ServerState::Running => "Läuft – bereit",
        ServerState::Error => "Fehler – Fenster öffnen für Details",
        ServerState::Stopped => "Angehalten",
    }
}

fn menu(app: &AppHandle, status: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let sep = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "WP-Assistent öffnen", true, None::<&str>)?,
            &sep()?,
            &MenuItem::with_id(app, "status", status, false, None::<&str>)?,
            &sep()?,
            &MenuItem::with_id(app, "quit", "Beenden", true, None::<&str>)?,
        ],
    )
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("WP-Assistent")
        .menu(&menu(app, status_text(app))?)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => crate::show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        });
    // In macOS the system colours the icon: dark or light, like the menu bar.
    #[cfg(target_os = "macos")]
    {
        builder = builder.icon_templated(tauri::include_image!("icons/menubar.png"));
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    // In Windows a click opens the window, the menu comes with the other button.
    #[cfg(windows)]
    {
        use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
        builder = builder
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    crate::show_main_window(tray.app_handle());
                }
            });
    }
    builder.build(app)?;
    Ok(())
}

/// Shows a change of the service's status in the menu.
pub fn refresh(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY_ID), menu(app, status_text(app))) {
        let _ = tray.set_menu(Some(menu));
    }
}
