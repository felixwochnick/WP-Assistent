//! What only macOS needs: a menu bar with German texts, and a place where the app can stay.

use std::path::Path;
use std::time::Duration;
use tauri::menu::{Menu, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Window};

/// Opened in the disk image or in the folder with the downloads, the app runs from a place that is gone when it ends. The
/// entries in the agents and the start at login would name that place.
pub fn needs_moving(exe: &Path) -> bool {
    let path = exe.to_string_lossy();
    path.contains("/AppTranslocation/") || path.starts_with("/Volumes/WP-Assistent")
}

/// In full screen the window has a space of its own, which would stay behind and be black. So it leaves that first.
pub fn hide_from_full_screen(window: Window) {
    let _ = window.set_fullscreen(false);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1200)); // the animation
        let _ = window.hide();
    });
}

/// Copying and pasting with the keyboard works only with these entries.
pub fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let line = || PredefinedMenuItem::separator(app);
    let name = "WP-Assistent";
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                name,
                true,
                &[
                    &PredefinedMenuItem::about(app, Some("Über WP-Assistent"), None)?,
                    &line()?,
                    &PredefinedMenuItem::services(app, Some("Dienste"))?,
                    &line()?,
                    &PredefinedMenuItem::hide(app, Some("WP-Assistent ausblenden"))?,
                    &PredefinedMenuItem::hide_others(app, Some("Andere ausblenden"))?,
                    &PredefinedMenuItem::show_all(app, Some("Alle einblenden"))?,
                    &line()?,
                    &PredefinedMenuItem::quit(app, Some("WP-Assistent beenden"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Bearbeiten",
                true,
                &[
                    &PredefinedMenuItem::undo(app, Some("Widerrufen"))?,
                    &PredefinedMenuItem::redo(app, Some("Wiederholen"))?,
                    &line()?,
                    &PredefinedMenuItem::cut(app, Some("Ausschneiden"))?,
                    &PredefinedMenuItem::copy(app, Some("Kopieren"))?,
                    &PredefinedMenuItem::paste(app, Some("Einsetzen"))?,
                    &PredefinedMenuItem::select_all(app, Some("Alles auswählen"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Fenster",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, Some("Im Dock ablegen"))?,
                    &PredefinedMenuItem::close_window(app, Some("Fenster schließen"))?,
                ],
            )?,
        ],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_place_that_does_not_stay() {
        let app = "WP-Assistent.app/Contents/MacOS/wp-assistant-app";
        for (dir, moving) in [
            ("/private/var/folders/x/T/AppTranslocation/0A-1B/d", true),
            ("/Volumes/WP-Assistent", true),
            ("/Volumes/WP-Assistent 1", true),
            ("/Applications", false),
            ("/Users/eva/Applications", false),
            ("/Volumes/Extern/Programme", false),
        ] {
            assert_eq!(needs_moving(&Path::new(dir).join(app)), moving, "{dir}");
        }
    }
}
