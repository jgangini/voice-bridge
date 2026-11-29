use crate::billing_key;
use crate::host::{Project, Selection};
use crate::languages::Languages;
use crate::model::{VoiceEntry, project_languages, to_value};
use crate::session::{AudioWorker, LanguageUpdate, Operation};
use crate::transcripts;
use crate::voices::{self, Balance};
use crate::zoom_setup::Setup;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{Mutex, mpsc};
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Request {
    Settings,
    Devices,
    Voices,
    Balance,
    SaveProjectKey { value: String },
    RemoveProjectKey {},
    SaveBalanceKey { value: String },
    SaveVoice { id: Option<String> },
    SaveLanguages { languages: LanguageUpdate },
    ToggleZoomLanguage {},
    StartPreview { selection: Selection },
    StartZoom { setup: Setup },
    ConfigureZoomControls { show: bool, setup: Option<Setup> },
    ListTranscripts {},
    ReadTranscript { id: String },
    DownloadTranscript { id: String },
    StopAudio,
    AudioStatus,
    ChooseAudio {},
    StartRecording { input: Option<String> },
    FinishRecording,
    CancelRecording,
    CloneVoice { name: String },
}

impl Request {
    fn allowed_in_settings(&self) -> bool {
        matches!(
            self,
            Self::Settings | Self::Devices | Self::Voices | Self::Balance | Self::AudioStatus
                | Self::SaveProjectKey { .. } | Self::RemoveProjectKey {} | Self::SaveBalanceKey { .. }
                | Self::SaveVoice { .. } | Self::ChooseAudio {} | Self::StartRecording { .. }
                | Self::FinishRecording | Self::CancelRecording | Self::CloneVoice { .. }
        )
    }

    fn allowed_in_history(&self) -> bool {
        matches!(
            self,
            Self::ListTranscripts {} | Self::ReadTranscript { .. } | Self::DownloadTranscript { .. }
        )
    }
}

pub(super) struct Bridge {
    project: Result<Project, String>,
    audio: AudioWorker,
    zoom_controls: Mutex<ZoomControlsConfig>,
    settings_setup: Mutex<Option<Setup>>,
    browser: bool,
}

#[derive(Default)]
struct ZoomControlsConfig {
    show: bool,
    setup: Option<Setup>,
    main_hidden: bool,
    dismissed: bool,
}

impl ZoomControlsConfig {
    fn visible(&self, live: bool) -> bool {
        self.main_hidden || (!self.dismissed && (self.show || live))
    }

    fn configure(&mut self, show: bool, setup: Option<Setup>) {
        if show && !self.show {
            self.dismissed = false;
        }
        self.show = show;
        self.setup = if show { setup } else { None };
    }
}

impl Bridge {
    pub(super) fn new(project: Result<Project, String>, browser: bool) -> Self {
        Self {
            audio: AudioWorker::new(project.clone()),
            project,
            zoom_controls: Mutex::default(),
            settings_setup: Mutex::default(),
            browser,
        }
    }

    fn request_zoom_status(&self, app: &AppHandle, operation: Operation) -> Result<Value, String> {
        let mut controls = self
            .zoom_controls
            .lock()
            .map_err(|_| "Could not read meeting controls.")?;
        // Read the audio state under the visibility lock so concurrent polls cannot apply stale window state.
        let starting = matches!(&operation, Operation::StartZoom(_));
        let status = self.audio.request(operation)?;
        let live = status["mode"] == "zoom";
        crate::zoom_shortcut::set_enabled(app, live, queue_zoom_language_toggle);
        if starting && live {
            controls.dismissed = false;
        }
        let dock_visible = set_zoom_controls_visible(app, controls.visible(live));
        if live
            && dock_visible
            && !controls.main_hidden
            && !self.browser
            && let Some(main) = app.get_webview_window("main")
        {
            controls.main_hidden = main.hide().is_ok();
        }
        Ok(status)
    }

    fn close_zoom_controls(&self, app: &AppHandle) -> Result<Value, String> {
        let mut controls = self.zoom_controls.lock().map_err(|_| "Could not close meeting controls.")?;
        if !self.browser && let Some(main) = app.get_webview_window("main") {
            main.show().map_err(|_| "Could not restore the main window.")?;
            let _ = main.unminimize();
            let _ = main.set_focus();
            controls.main_hidden = false;
        }
        controls.dismissed = true;
        set_zoom_controls_visible(app, false);
        Ok(Value::Null)
    }

    fn zoom_controls_state(&self, project: &Project, status: &Value) -> Result<Value, String> {
        let controls = self
            .zoom_controls
            .lock()
            .map_err(|_| "Could not read meeting controls.")?;
        Ok(serde_json::json!({
            "live": status["mode"] == "zoom",
            "canStart": status["mode"].is_null() && controls.setup.is_some(),
            "error": status["zoom_error"].as_str(),
            "transcriptError": status["transcript_error"].as_str(),
            "languages": project_languages(project)?,
        }))
    }

    fn current_settings(&self, project: &Project) -> Result<Value, String> {
        let mut saved = settings(project)?;
        let setup = self.settings_setup.lock().map_err(|_| "Could not read audio settings.")?;
        if let Some(draft) = setup.as_ref() {
            saved.zoom = draft.clone();
        }
        to_value(saved)
    }

    pub(super) fn handle(&self, app: &AppHandle, request: Request) -> Result<Value, String> {
        let project = self.project.as_ref().map_err(Clone::clone)?;
        match request {
            Request::Settings => self.current_settings(project),
            Request::Devices => to_value(project.devices()?),
            Request::Voices => {
                let mut voices = voices::list(&project.read_key()?)?;
                voices.sort_by_cached_key(|voice| voice.name.to_lowercase());
                to_value(voices.into_iter().map(VoiceEntry::from).collect::<Vec<_>>())
            }
            Request::Balance => to_value(balance(&billing_key::read()?)?),
            Request::SaveProjectKey { value } => {
                project.store_key(value.trim())?;
                to_value(project_key_label(project)?)
            }
            Request::RemoveProjectKey {} => {
                project.remove_key()?;
                Ok(Value::Null)
            }
            Request::SaveBalanceKey { value } => {
                let value = value.trim();
                let updated = balance(value)?;
                project.store_billing_key(value)?;
                to_value(updated)
            }
            Request::SaveVoice { id } => {
                project.store_voice(id.as_deref())?;
                Ok(Value::Null)
            }
            Request::SaveLanguages { languages } => {
                self.audio.request(Operation::SaveLanguages(languages))
            }
            Request::ToggleZoomLanguage {} => self.audio.request(Operation::ToggleZoomLanguage { live_only: false }),
            Request::StartPreview { selection } => {
                self.audio.request(Operation::StartPreview(selection))
            }
            Request::StartZoom { setup } => {
                self.request_zoom_status(app, Operation::StartZoom(setup))
            }
            Request::ConfigureZoomControls { show, setup } => {
                self.zoom_controls
                    .lock()
                    .map_err(|_| "Could not configure meeting controls.")?
                    .configure(show, setup);
                self.request_zoom_status(app, Operation::AudioStatus)?;
                Ok(Value::Null)
            }
            Request::ListTranscripts {} => to_value(if project.is_native() {
                transcripts::list(&project.settings_dir())?
            } else {
                Vec::new()
            }),
            Request::ReadTranscript { id } => {
                if !project.is_native() {
                    return Err("Saved transcripts require the local Windows engine.".into());
                }
                to_value(transcripts::read(&project.settings_dir(), &id)?)
            }
            Request::DownloadTranscript { id } => {
                if !project.is_native() {
                    return Err("Saved transcripts require the local Windows engine.".into());
                }
                Ok(Value::String(transcripts::download(&project.settings_dir(), &id)?))
            }
            Request::StopAudio => self.request_zoom_status(app, Operation::StopAudio),
            Request::AudioStatus => {
                let mut status = self.request_zoom_status(app, Operation::AudioStatus)?;
                if let Ok(languages) = project_languages(project) {
                    status["languages"] = to_value(languages)?;
                }
                Ok(status)
            }
            Request::ChooseAudio {} => {
                let (send, receive) = mpsc::channel();
                app.run_on_main_thread(move || {
                    let _ = send.send(voices::pick_recording());
                })
                .map_err(|_| "Could not open the audio picker.")?;
                match receive.recv().map_err(|_| "The audio picker closed.")?? {
                    Some(path) => self.audio.request(Operation::ChooseAudio(path)),
                    None => Ok(Value::Null),
                }
            }
            Request::StartRecording { input } => {
                self.audio.request(Operation::StartRecording(input))
            }
            Request::FinishRecording => self.audio.request(Operation::FinishRecording),
            Request::CancelRecording => self.audio.request(Operation::CancelRecording),
            Request::CloneVoice { name } => self.audio.clone_voice(project, &name),
        }
    }

    pub(super) fn recorded_sample(&self) -> Result<Vec<u8>, String> {
        self.audio.recorded_sample()
    }
}

const ZOOM_FOLDED_HEIGHT: f64 = 8.0;

fn set_zoom_controls_visible(app: &AppHandle, visible: bool) -> bool {
    let Some(bar) = app.get_webview_window("zoom-controls") else {
        return false;
    };
    if bar.is_visible().ok() == Some(visible) {
        return visible;
    }
    if !visible {
        crate::dock_dismiss::set_enabled(app, false);
        let _ = bar.hide();
        return false;
    }
    if let Some(monitor) = app
        .get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| bar.primary_monitor().ok().flatten())
        && let Ok(size) = bar.outer_size()
    {
        let work = monitor.work_area();
        let x = work.position.x + (work.size.width.saturating_sub(size.width) / 2) as i32;
        let _ = bar.set_position(tauri::PhysicalPosition::new(x, work.position.y));
    }
    if bar.show().is_ok() {
        if let (Ok(size), Ok(scale)) = (bar.inner_size(), bar.scale_factor()) {
            crate::dock_dismiss::set_enabled(
                app,
                size.height > (ZOOM_FOLDED_HEIGHT * scale).round() as u32,
            );
        }
        return true;
    }
    false
}

fn queue_zoom_language_toggle(app: &AppHandle) {
    app.state::<Bridge>().audio.queue_zoom_language_toggle();
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum ZoomControl {
    State,
    SetLanguage { field: ZoomLanguage, language: String },
    SetFolded { folded: bool, show_error: bool },
    Start {},
    Stop,
    Close,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum ZoomLanguage {
    Native,
    Outgoing,
    Incoming,
}

impl ZoomLanguage {
    fn update(self, language: String) -> LanguageUpdate {
        let mut update = LanguageUpdate::default();
        *match self {
            Self::Native => &mut update.native,
            Self::Outgoing => &mut update.outgoing,
            Self::Incoming => &mut update.incoming,
        } = Some(language);
        update
    }
}

#[tauri::command]
pub(super) async fn zoom_control(app: AppHandle, request: ZoomControl) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bridge = app.state::<Bridge>();
        let project = bridge.project.as_ref().map_err(Clone::clone)?;
        match request {
            ZoomControl::State => {
                let status = bridge.request_zoom_status(&app, Operation::AudioStatus)?;
                bridge.zoom_controls_state(project, &status)
            }
            ZoomControl::SetLanguage { field, language } => bridge
                .audio
                .request(Operation::SaveLanguages(field.update(language))),
            ZoomControl::SetFolded { folded, show_error } => {
                resize_zoom_controls(&app, folded, show_error)?;
                Ok(Value::Null)
            }
            ZoomControl::Start {} => {
                let setup = bridge
                    .zoom_controls
                    .lock()
                    .map_err(|_| "Could not read meeting controls.")?
                    .setup
                    .clone()
                    .ok_or("Configure your audio devices in Voice Bridge first.")?;
                let status = bridge.request_zoom_status(&app, Operation::StartZoom(setup))?;
                bridge.zoom_controls_state(project, &status)
            }
            ZoomControl::Stop => {
                let status = bridge.request_zoom_status(&app, Operation::StopZoom)?;
                bridge.zoom_controls_state(project, &status)
            }
            ZoomControl::Close => bridge.close_zoom_controls(&app),
        }
    })
    .await
    .map_err(|_| "Could not update the meeting controls. Try again.".to_owned())?
}

fn resize_zoom_controls(app: &AppHandle, folded: bool, show_error: bool) -> Result<(), String> {
    let bar = app
        .get_webview_window("zoom-controls")
        .ok_or("The meeting bar is unavailable.")?;
    let resize_error = "Could not resize the meeting bar.";
    let current = bar.inner_size().map_err(|_| resize_error)?;
    let scale = bar.scale_factor().map_err(|_| resize_error)?;
    let logical_height = match (folded, show_error) {
        (true, _) => ZOOM_FOLDED_HEIGHT,
        (false, true) => 105.0,
        (false, false) => 55.0,
    };
    let height = (logical_height * scale).round() as u32;
    if height != current.height {
        bar.set_size(tauri::PhysicalSize::new(current.width, height))
            .map_err(|_| resize_error)?;
    }
    crate::dock_dismiss::set_enabled(app, !folded && bar.is_visible().unwrap_or(false));
    Ok(())
}

#[tauri::command]
pub(super) async fn voice_bridge(window: WebviewWindow, request: Request) -> Result<Value, String> {
    if window.label() == "settings" && !request.allowed_in_settings() {
        return Err("That audio action is not available from Settings.".into());
    }
    if window.label() == "history" && !request.allowed_in_history() {
        return Err("That action is not available from History.".into());
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || app.state::<Bridge>().handle(&app, request))
        .await
        .map_err(|_| "A Voice Bridge task was interrupted.".to_owned())?
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum SettingsWindow {
    Open { setup: Setup },
    Update { setup: Setup },
}

impl SettingsWindow {
    fn allowed_from(&self, label: &str) -> bool {
        matches!((self, label), (Self::Open { .. }, "main") | (Self::Update { .. }, "settings"))
    }
}

#[tauri::command]
pub(super) async fn settings_window(window: WebviewWindow, request: SettingsWindow) -> Result<(), String> {
    if !request.allowed_from(window.label()) {
        return Err("This window cannot perform that settings action.".into());
    }
    let app = window.app_handle();
    let bridge = app.state::<Bridge>();
    match request {
        SettingsWindow::Open { setup } => {
            if let Some(settings) = app.get_webview_window("settings") {
                return settings.set_focus().map_err(|_| "Could not focus Settings.".into());
            }
            {
                let mut saved = bridge.settings_setup.lock().map_err(|_| "Could not open audio settings.")?;
                *saved = Some(setup);
            }
            let settings = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
                .owner(&window)
                .map_err(|_| "Could not attach Settings to Voice Bridge.")?
                .title("Voice Bridge Settings")
                .inner_size(750.0, 500.0)
                .center()
                .decorations(false)
                .resizable(false)
                .skip_taskbar(true)
                .theme(Some(tauri::Theme::Dark))
                .build()
                .map_err(|_| "Could not open the Settings window.")?;

            let owner = window.clone();
            let handle = app.clone();
            settings.on_window_event(move |event| {
                if matches!(event, WindowEvent::Destroyed) {
                    let _ = owner.set_enabled(true);
                    let _ = owner.set_focus();
                    let _ = handle.emit_to("main", "settings-window-closed", ());
                    let handle = handle.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = handle.state::<Bridge>().audio.request(Operation::CancelRecording);
                    });
                }
            });
            if window.set_enabled(false).is_err() {
                let _ = settings.close();
                return Err("Could not activate the Settings window.".into());
            }
        }
        SettingsWindow::Update { setup } => {
            let mut saved = bridge.settings_setup.lock().map_err(|_| "Could not update audio settings.")?;
            *saved = Some(setup);
        }
    }
    Ok(())
}

#[tauri::command]
pub(super) async fn open_history_window(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only Voice Bridge can open History.".into());
    }
    let app = window.app_handle();
    if let Some(history) = app.get_webview_window("history") {
        return history.set_focus().map_err(|_| "Could not focus History.".into());
    }
    let history = WebviewWindowBuilder::new(app, "history", WebviewUrl::App("index.html#transcripts".into()))
        .owner(&window)
        .map_err(|_| "Could not attach History to Voice Bridge.")?
        .title("Voice Bridge History")
        .inner_size(750.0, 500.0)
        .center()
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .theme(Some(tauri::Theme::Dark))
        .visible(false)
        .build()
        .map_err(|_| "Could not open the History window.")?;

    let owner = window.clone();
    history.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            let _ = owner.set_enabled(true);
            let _ = owner.set_focus();
        }
    });
    if window.set_enabled(false).and_then(|_| history.show()).and_then(|_| history.set_focus()).is_err() {
        let _ = history.close();
        return Err("Could not activate the History window.".into());
    }
    Ok(())
}

#[tauri::command]
pub(super) async fn preview_voice_sample(app: AppHandle) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Bridge>()
            .recorded_sample()
            .map(Response::new)
    })
    .await
    .map_err(|_| "The recorded sample could not be loaded.".to_owned())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    project_key: Option<String>,
    balance_key: bool,
    outgoing_voice: Option<String>,
    languages: Languages,
    preview: Selection,
    zoom: Setup,
    transcripts_available: bool,
}

fn settings(project: &Project) -> Result<Settings, String> {
    let preview = project.saved_preview();
    let installed = project.is_installed();
    let zoom = Setup::load(installed).unwrap_or_else(|| {
        let mut setup = Setup::default();
        if installed && let Ok(devices) = project.devices() {
            setup.outgoing = crate::zoom_setup::preferred_outgoing_cable(&devices)
                .map(|cable| cable.name.clone())
                .unwrap_or_default();
            setup.choose_incoming(&devices);
        }
        setup
    });
    Ok(Settings {
        project_key: project_key_label(project)?,
        balance_key: billing_key::present(),
        outgoing_voice: project.saved_voice()?,
        languages: project_languages(project)?,
        preview,
        zoom,
        transcripts_available: project.is_native(),
    })
}

fn project_key_label(project: &Project) -> Result<Option<String>, String> {
    project
        .saved_key_label()
        .map_err(|_| "Could not read the masked project API key.".into())
}

#[derive(Serialize)]
struct VoiceBalance {
    available: f64,
    used: f64,
    invoiced: bool,
    exhausted: bool,
}

fn balance(key: &str) -> Result<VoiceBalance, String> {
    let Balance {
        available,
        used,
        invoiced,
        exhausted,
    } = voices::balance(key)?;
    Ok(VoiceBalance {
        available,
        used,
        invoiced,
        exhausted,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn corrupt_zoom_profile_still_returns_project_key_and_languages() {
        const CHILD: &str = "VOICE_BRIDGE_SETTINGS_TEST_CHILD";
        if std::env::var_os(CHILD).is_some() {
            let response = to_value(settings(&Project::locate().unwrap()).unwrap()).unwrap();
            assert_eq!(response["projectKey"], "fixt••••");
            assert_eq!(
                response["languages"],
                json!({"native":"de","outgoing":"it","incoming":"fr"})
            );
            assert_eq!(response["zoom"]["microphone"], "");
            return;
        }

        let fixture = tempfile::tempdir().unwrap();
        let scripts = fixture.path().join("scripts");
        let secrets = fixture.path().join(".secrets");
        let local = fixture.path().join("user");
        let zoom = local.join("CodexVoiceBridge");
        for dir in [&scripts, &secrets, &zoom] {
            std::fs::create_dir_all(dir).unwrap();
        }
        for name in ["set-key.ps1", "start-audio.ps1"] {
            std::fs::write(scripts.join(name), []).unwrap();
        }
        std::fs::write(secrets.join("soniox.key"), "fixture-project-key").unwrap();
        std::fs::write(
            secrets.join("languages.json"),
            br#"{"native":"de","outgoing":"it","incoming":"fr"}"#,
        )
        .unwrap();
        std::fs::write(zoom.join("Zoom.json"), b"{").unwrap();
        // The child exercises the normal settings paths without changing the parallel test process.
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", std::thread::current().name().unwrap()])
            .env(CHILD, "1")
            .env("SONIOX_BRIDGE_ROOT", fixture.path())
            .env("LOCALAPPDATA", local)
            .status()
            .unwrap();
        assert!(status.success());
    }

    #[test]
    fn ipc_does_not_accept_paths_for_voice_samples() {
        assert!(matches!(
            serde_json::from_value::<Request>(json!({ "action": "choose_audio" })).unwrap(),
            Request::ChooseAudio {}
        ));
        for action in ["choose_audio", "clone_voice"] {
            assert!(
                serde_json::from_value::<Request>(json!({
                    "action": action, "name": "test", "path": "secret.txt"
                }))
                .is_err()
            );
        }
        assert!(serde_json::from_value::<Request>(json!({ "action": "read_key" })).is_err());
    }

    #[test]
    fn voice_ipc_excludes_diagram_and_standalone_transcription_operations() {
        for action in [
            "assist_board",
            "openai_key",
            "board_speech_key",
            "speech_key",
        ] {
            assert!(serde_json::from_value::<Request>(json!({"action": action})).is_err());
        }
    }

    #[test]
    fn floating_bar_can_change_incoming_language_but_cannot_read_keys() {
        assert!(matches!(
            serde_json::from_value::<ZoomControl>(
                json!({"action": "set_language", "field": "incoming", "language": "fr"})
            ).unwrap(),
            ZoomControl::SetLanguage { field: ZoomLanguage::Incoming, language } if language == "fr"
        ));
        for request in [
            json!({"action": "settings"}),
            json!({"action": "speech_key"}),
            json!({"action": "set_language", "field": "native", "language": "en", "incoming": "fr"}),
        ] {
            assert!(serde_json::from_value::<ZoomControl>(request).is_err());
        }
    }

    #[test]
    fn a_stopped_meeting_keeps_the_dock_until_it_is_dismissed() {
        let mut controls = ZoomControlsConfig { main_hidden: true, ..Default::default() };
        assert!(controls.visible(false));
        controls.main_hidden = false;
        controls.show = true;
        controls.dismissed = true;
        assert!(!controls.visible(false));
        assert!(!controls.visible(true));
    }

    #[test]
    fn floating_bar_can_start_only_with_the_setup_from_the_main_window() {
        assert!(serde_json::from_value::<ZoomControl>(json!({"action": "start"})).is_ok());
        assert!(
            serde_json::from_value::<ZoomControl>(
                json!({"action": "start", "setup": {"microphone": "another input"}})
            )
            .is_err()
        );
    }

    #[test]
    fn settings_window_actions_are_scoped_to_the_owner_and_popup() {
        let open = SettingsWindow::Open { setup: Setup::default() };
        let update = SettingsWindow::Update { setup: Setup::default() };
        assert!(open.allowed_from("main"));
        assert!(update.allowed_from("settings"));
        assert!(!open.allowed_from("settings"));
        assert!(!update.allowed_from("main"));
        assert!(!update.allowed_from("zoom-controls"));
        assert!(!Request::StartZoom { setup: Setup::default() }.allowed_in_settings());
        assert!(!Request::ListTranscripts {}.allowed_in_settings());
        assert!(!Request::ReadTranscript { id: "1-2-3".into() }.allowed_in_settings());
        assert!(!Request::DownloadTranscript { id: "1-2-3".into() }.allowed_in_settings());
        assert!(Request::StartRecording { input: None }.allowed_in_settings());
    }

    #[test]
    fn history_window_only_allows_transcript_reads() {
        for action in [
            Request::ListTranscripts {},
            Request::ReadTranscript { id: "1-2-3".into() },
            Request::DownloadTranscript { id: "1-2-3".into() },
        ] {
            assert!(action.allowed_in_history());
        }
        for action in [
            Request::Settings,
            Request::Voices,
            Request::SaveProjectKey { value: String::new() },
            Request::StartZoom { setup: Setup::default() },
            Request::StopAudio,
            Request::StartRecording { input: None },
        ] {
            assert!(!action.allowed_in_history());
        }
    }
}
