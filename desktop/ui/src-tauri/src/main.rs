#![windows_subsystem = "windows"]

mod billing_key;
mod bridge;
mod health;
mod host;
#[path = "../../../../src/languages.rs"]
mod languages;
mod model;
mod recording;
mod session;
mod speech_key;
#[path = "../../../../src/voice_id.rs"]
mod voice_id;
mod voices;
mod zoom_setup;

fn main() {
    tauri::Builder::default()
        .manage(bridge::Bridge::new(host::Project::locate()))
        .invoke_handler(tauri::generate_handler![
            bridge::voice_bridge,
            bridge::preview_voice_sample
        ])
        .run(tauri::generate_context!())
        .expect("could not open Voice Bridge");
}
