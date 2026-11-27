use crate::billing_key;
use crate::host::{Project, Selection};
use crate::languages::Languages;
use crate::model::{VoiceEntry, project_languages, to_value};
use crate::session::{AudioWorker, Operation};
use crate::voices::{self, Balance};
use crate::zoom_setup::Setup;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::mpsc;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Request {
    Settings,
    Devices,
    Voices,
    Balance,
    SpeechKey {},
    SaveProjectKey { value: String },
    RemoveProjectKey {},
    SaveBalanceKey { value: String },
    SaveVoice { id: Option<String> },
    SaveLanguages { languages: Languages },
    StartPreview { selection: Selection },
    StartZoom { setup: Setup },
    StopAudio,
    AudioStatus,
    ChooseAudio {},
    StartRecording { input: Option<String> },
    FinishRecording,
    CancelRecording,
    CloneVoice { name: String },
}

pub(super) struct Bridge {
    project: Result<Project, String>,
    audio: AudioWorker,
}

impl Bridge {
    pub(super) fn new(project: Result<Project, String>) -> Self {
        Self {
            audio: AudioWorker::new(project.clone()),
            project,
        }
    }

    fn handle(&self, app: &AppHandle, request: Request) -> Result<Value, String> {
        let project = self.project.as_ref().map_err(Clone::clone)?;
        match request {
            Request::Settings => to_value(settings(project)?),
            Request::Devices => to_value(project.devices()?),
            Request::Voices => {
                let mut voices = voices::list(&project.read_key()?)?;
                voices.sort_by_cached_key(|voice| voice.name.to_lowercase());
                to_value(voices.into_iter().map(VoiceEntry::from).collect::<Vec<_>>())
            }
            Request::Balance => to_value(balance(&billing_key::read()?)?),
            Request::SpeechKey {} => {
                to_value(crate::speech_key::temporary_key(&project.read_key()?)?)
            }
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
                project.store_languages(&languages)?;
                Ok(Value::Null)
            }
            Request::StartPreview { selection } => {
                self.audio.request(Operation::StartPreview(selection))
            }
            Request::StartZoom { setup } => self.audio.request(Operation::StartZoom(setup)),
            Request::StopAudio => self.audio.request(Operation::StopAudio),
            Request::AudioStatus => self.audio.request(Operation::AudioStatus),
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
}

#[tauri::command]
pub(super) async fn voice_bridge(app: AppHandle, request: Request) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Bridge>().handle(&app, request))
        .await
        .map_err(|_| "A Voice Bridge task was interrupted.".to_owned())?
}

#[tauri::command]
pub(super) async fn preview_voice_sample(app: AppHandle) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Bridge>()
            .audio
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
}

fn settings(project: &Project) -> Result<Settings, String> {
    let preview = project.saved_preview();
    let installed = project.is_installed();
    let zoom = Setup::load(installed).unwrap_or_else(|| {
        let mut setup = Setup::default();
        if installed && let Ok(devices) = project.devices() {
            setup.outgoing = crate::zoom_setup::playback_cables(&devices)
                .next()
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
    fn voice_ipc_excludes_diagram_and_openai_operations() {
        for action in ["assist_board", "openai_key", "board_speech_key"] {
            assert!(serde_json::from_value::<Request>(json!({"action": action})).is_err());
        }
        assert!(matches!(
            serde_json::from_value::<Request>(json!({"action": "speech_key"})),
            Ok(Request::SpeechKey {})
        ));
    }
}
