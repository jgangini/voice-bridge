#![windows_subsystem = "windows"]

use tauri::Manager;

mod billing_key;
mod bridge;
mod dock_dismiss;
#[cfg(debug_assertions)]
mod browser_dev;
mod health;
mod host;
#[path = "../../../../src/languages.rs"]
mod languages;
mod model;
mod recording;
mod session;
#[path = "../../../../src/transcript_format.rs"]
mod transcript_format;
mod transcripts;
#[path = "../../../../src/voice_id.rs"]
mod voice_id;
mod voices;
mod zoom_setup;
mod zoom_shortcut;

fn main() {
    let browser = cfg!(debug_assertions)
        && std::env::args_os().nth(1).is_some_and(|arg| arg == "--browser-development");
    let project = if browser {
        host::Project::browser_development()
    } else {
        host::Project::locate()
    };
    tauri::Builder::default()
        .manage(bridge::Bridge::new(project, browser))
        .setup(move |_app| {
            #[cfg(debug_assertions)]
            if browser {
                if let Some(main) = _app.get_webview_window("main") {
                    main.hide()?;
                }
                browser_dev::serve(_app.handle().clone());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bridge::voice_bridge,
            bridge::preview_voice_sample,
            bridge::settings_window,
            bridge::open_history_window,
            bridge::zoom_control
        ])
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("could not open Voice Bridge");
}
