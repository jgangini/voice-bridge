use crate::host::{Preview, Project, Selection, ZoomSession};
use crate::languages::Languages;
use crate::model::{VoiceEntry, project_languages, to_value};
use crate::recording::{MAX_DURATION, Recording};
use crate::voices;
use crate::zoom_setup::Setup;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::{Read, Seek};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Mutex};
use tempfile::NamedTempFile;

pub(super) enum Operation {
    StartPreview(Selection),
    StartZoom(Setup),
    StopAudio,
    StopZoom,
    AudioStatus,
    SaveLanguages(LanguageUpdate),
    ToggleZoomLanguage { live_only: bool },
    ChooseAudio(PathBuf),
    StartRecording(Option<String>),
    FinishRecording,
    CancelRecording,
}

#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct LanguageUpdate {
    pub native: Option<String>,
    pub outgoing: Option<String>,
    pub incoming: Option<String>,
}

impl LanguageUpdate {
    fn apply(self, current: Languages) -> Languages {
        Languages {
            native: self.native.unwrap_or(current.native),
            outgoing: self.outgoing.unwrap_or(current.outgoing),
            incoming: self.incoming.unwrap_or(current.incoming),
        }
    }
}

struct Job {
    operation: Operation,
    reply: mpsc::Sender<Result<Value, String>>,
}

pub(super) struct AudioWorker {
    commands: SyncSender<Job>,
    samples: Arc<Samples>,
}

impl AudioWorker {
    pub(super) fn new(project: Result<Project, String>) -> Self {
        let (sender, receiver) = mpsc::sync_channel(8);
        let samples = Arc::new(Samples::default());
        let capture_samples = Arc::clone(&samples);
        std::thread::spawn(move || {
            AudioSession::default().run(project, &capture_samples, receiver);
        });
        Self {
            commands: sender,
            samples,
        }
    }

    pub(super) fn request(&self, operation: Operation) -> Result<Value, String> {
        let (reply, result) = mpsc::channel();
        self.commands
            .try_send(Job { operation, reply })
            .map_err(|_| "The audio service is busy. Try again.")?;
        result.recv().map_err(|_| "The audio service stopped.")?
    }

    pub(super) fn queue_zoom_language_toggle(&self) {
        let (reply, _) = mpsc::channel();
        let _ = self.commands.try_send(Job {
            operation: Operation::ToggleZoomLanguage { live_only: true },
            reply,
        });
    }

    pub(super) fn recorded_sample(&self) -> Result<Vec<u8>, String> {
        let sample = self
            .samples
            .current
            .lock()
            .map_err(|_| "Could not access the sample.")?
            .clone();
        let Some(Sample::Recorded(file)) = sample.as_deref() else {
            return Err("Record a voice sample before playing it.".into());
        };
        let mut wav = file
            .reopen()
            .map_err(|_| "Could not open the recorded sample.")?;
        wav.rewind()
            .map_err(|_| "Could not read the recorded sample.")?;
        let mut bytes = Vec::new();
        wav.take(35_000_001)
            .read_to_end(&mut bytes)
            .map_err(|_| "Could not read the recorded sample.")?;
        if bytes.len() > 35_000_000 || !bytes.starts_with(b"RIFF") {
            return Err("The recorded sample is not a supported WAV file.".into());
        }
        Ok(bytes)
    }

    pub(super) fn clone_voice(&self, project: &Project, name: &str) -> Result<Value, String> {
        let name = name.trim_matches(' ');
        if !(1..=10).contains(&name.chars().count())
            || !name
                .chars()
                .all(|character| character.is_alphabetic() || character == ' ')
        {
            return Err(
                "Use 1 to 10 characters for the voice name. Letters and spaces only.".into(),
            );
        }
        let _upload = self
            .samples
            .uploading
            .try_lock()
            .map_err(|_| "A sample upload is already in progress.")?;
        let sample = self
            .samples
            .current
            .lock()
            .map_err(|_| "Could not access the sample.")?
            .clone()
            .ok_or("Choose or record an audio sample.")?;
        let voice = voices::create(&project.read_key()?, name, sample.path())?;
        let mut current = self
            .samples
            .current
            .lock()
            .map_err(|_| "Could not access the sample.")?;
        if current
            .as_ref()
            .is_some_and(|stored| Arc::ptr_eq(stored, &sample))
        {
            *current = None;
        }
        to_value(VoiceEntry::from(voice))
    }
}

#[derive(Default)]
struct AudioSession {
    active: Option<ActiveAudio>,
    message: String,
    zoom_error: Option<String>,
    last_zoom_translation: Option<String>,
    recording: Option<Recording>,
    automatic_finish: Option<Result<NamedTempFile, String>>,
}

enum ActiveAudio {
    Preview(Preview),
    Zoom(ZoomSession),
}

impl ActiveAudio {
    fn mode(&self) -> &'static str {
        match self {
            Self::Preview(_) => "preview",
            Self::Zoom(_) => "zoom",
        }
    }

    fn error(&mut self) -> Option<String> {
        match self {
            Self::Preview(audio) => audio.error(),
            Self::Zoom(audio) => audio.error(),
        }
    }
}

enum Sample {
    File(PathBuf),
    Recorded(NamedTempFile),
}

#[derive(Default)]
struct Samples {
    current: Mutex<Option<Arc<Sample>>>,
    uploading: Mutex<()>,
}

impl Samples {
    fn replace(&self, sample: Sample) -> Result<(), String> {
        *self
            .current
            .lock()
            .map_err(|_| "Could not access the sample.")? = Some(Arc::new(sample));
        Ok(())
    }
}

impl Sample {
    fn path(&self) -> &Path {
        match self {
            Self::File(path) => path,
            Self::Recorded(file) => file.path(),
        }
    }
}

#[derive(Serialize)]
struct AudioStatus<'a> {
    mode: Option<&'static str>,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    zoom_error: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    transcript_error: Option<String>,
}

impl AudioSession {
    fn run(
        &mut self,
        project: Result<Project, String>,
        samples: &Samples,
        receiver: mpsc::Receiver<Job>,
    ) {
        loop {
            let next = match &self.recording {
                Some(recording) => match MAX_DURATION.saturating_sub(recording.elapsed()) {
                    remaining if remaining.is_zero() => Err(RecvTimeoutError::Timeout),
                    remaining => receiver.recv_timeout(remaining),
                },
                None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match next {
                Ok(Job { operation, reply }) => {
                    let result = project
                        .as_ref()
                        .map_err(Clone::clone)
                        .and_then(|project| self.handle(project, samples, operation));
                    let _ = reply.send(result);
                }
                Err(RecvTimeoutError::Timeout) => {
                    self.automatic_finish = Some(self.stop_recording());
                }
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
    }

    fn handle(
        &mut self,
        project: &Project,
        samples: &Samples,
        operation: Operation,
    ) -> Result<Value, String> {
        match operation {
            Operation::StartPreview(selection) => self.start_preview(project, selection),
            Operation::StartZoom(setup) => self
                .start_zoom(project, setup)
                .inspect_err(|error| self.zoom_error = Some(error.clone())),
            Operation::StopAudio => {
                self.active = None;
                self.message = "Audio stopped".into();
                self.zoom_error = None;
                to_value(self.status())
            }
            Operation::StopZoom if !matches!(self.active, Some(ActiveAudio::Zoom(_))) => {
                to_value(self.status())
            }
            Operation::StopZoom => self.handle(project, samples, Operation::StopAudio),
            Operation::AudioStatus => {
                self.check_audio();
                to_value(self.status())
            }
            Operation::SaveLanguages(update) => self.save_languages(project, update),
            Operation::ToggleZoomLanguage { live_only } => {
                self.toggle_zoom_language(project, live_only)
            }
            Operation::ChooseAudio(path) => {
                let name = path
                    .file_name()
                    .ok_or("Choose an audio recording.")?
                    .to_string_lossy()
                    .into_owned();
                samples.replace(Sample::File(path))?;
                to_value(name)
            }
            Operation::StartRecording(input) => {
                self.ensure_audio_idle()?;
                self.automatic_finish = None;
                self.recording = Some(Recording::start(input.as_deref())?);
                Ok(Value::Null)
            }
            Operation::FinishRecording => {
                self.save_recording(samples)?;
                to_value("Microphone recording ready to upload")
            }
            Operation::CancelRecording => {
                self.cancel_recording();
                Ok(Value::Null)
            }
        }
    }

    fn status(&self) -> AudioStatus<'_> {
        AudioStatus {
            mode: self.active.as_ref().map(ActiveAudio::mode),
            message: self.zoom_error.as_deref().unwrap_or(&self.message),
            zoom_error: self.zoom_error.as_deref(),
            transcript_error: match &self.active {
                Some(ActiveAudio::Zoom(zoom)) => zoom.transcript_error(),
                _ => None,
            },
        }
    }

    fn check_audio(&mut self) {
        let Some(error) = self.active.as_mut().and_then(ActiveAudio::error) else {
            return;
        };
        match self.active.take() {
            Some(ActiveAudio::Zoom(_)) => self.zoom_error = Some(error),
            _ => self.message = error,
        }
    }

    fn save_languages(
        &mut self,
        project: &Project,
        update: LanguageUpdate,
    ) -> Result<Value, String> {
        let current = project_languages(project)?;
        let remember = update.outgoing.is_some();
        let follow_spoken = !remember
            && update.native.is_some()
            && current.native == current.outgoing
            && self.last_zoom_translation.is_some();
        let mut languages = update.apply(current);
        if follow_spoken {
            languages.outgoing.clone_from(&languages.native);
        }
        project.store_languages(&languages)?;
        if remember && languages.outgoing != languages.native {
            self.last_zoom_translation = Some(languages.outgoing.clone());
        }
        to_value(languages)
    }

    fn toggle_zoom_language(&mut self, project: &Project, live_only: bool) -> Result<Value, String> {
        if live_only && !matches!(self.active, Some(ActiveAudio::Zoom(_))) {
            return Ok(Value::Null);
        }
        let mut languages = project_languages(project)?;
        if self.recording.is_some() || matches!(self.active, Some(ActiveAudio::Preview(_))) {
            return to_value(languages);
        }
        let current_translation =
            (languages.outgoing != languages.native).then(|| languages.outgoing.clone());
        let target = if current_translation.is_some() {
            Some(languages.native.clone())
        } else {
            self.last_zoom_translation.clone()
        };
        if let Some(target) = target.filter(|target| *target != languages.outgoing) {
            languages.outgoing = target;
            project.store_languages(&languages)?;
            if let Some(previous) = current_translation {
                self.last_zoom_translation = Some(previous);
            }
        }
        to_value(languages)
    }

    fn ensure_audio_idle(&self) -> Result<(), String> {
        if self.active.is_some() || self.recording.is_some() {
            Err("Stop the active audio session or recording first.".into())
        } else {
            Ok(())
        }
    }

    fn prepare_audio(&self, project: &Project) -> Result<(), String> {
        self.ensure_audio_idle()?;
        project.read_key()?;
        if project.saved_languages()?.is_none() {
            project.store_languages(&project_languages(project)?)?;
        }
        Ok(())
    }

    fn start_preview(&mut self, project: &Project, selection: Selection) -> Result<Value, String> {
        self.prepare_audio(project)?;
        let prepared = project.prepare(&selection)?;
        let installed = project.is_installed();
        if let Some(mut setup) = Setup::load(installed)
            && setup.update_physical_devices(&selection)
        {
            setup.save(installed)?;
        }
        let preview = project
            .start(&selection, prepared)
            .map_err(|error| format!("Could not start the audio host: {error}"))?;
        self.active = Some(ActiveAudio::Preview(preview));
        self.message = "Preview is running.".into();
        self.zoom_error = None;
        to_value(self.status())
    }

    fn start_zoom(&mut self, project: &Project, setup: Setup) -> Result<Value, String> {
        self.ensure_audio_idle()?;
        let (outgoing, incoming) = setup
            .routes(&project.devices()?)
            .ok_or("Choose connected devices and at least one translation route. Use separate cables for two-way translation.")?;
        self.prepare_audio(project)?;
        setup.save(project.is_installed())?;
        let zoom = project.start_zoom(outgoing.as_ref(), incoming.as_ref())?;
        self.active = Some(ActiveAudio::Zoom(zoom));
        self.message = "Meeting audio is running.".into();
        self.zoom_error = None;
        to_value(self.status())
    }

    fn stop_recording(&mut self) -> Result<NamedTempFile, String> {
        self.recording
            .take()
            .ok_or_else(|| "Start a recording first.".to_string())?
            .finish()
    }

    fn save_recording(&mut self, samples: &Samples) -> Result<(), String> {
        let recording = match self.automatic_finish.take() {
            Some(finished) => finished?,
            None => self.stop_recording()?,
        };
        samples.replace(Sample::Recorded(recording))
    }

    fn cancel_recording(&mut self) {
        self.recording = None;
        self.automatic_finish = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn a_timed_out_recording_only_replaces_the_sample_when_accepted() {
        let samples = Samples::default();
        let previous = NamedTempFile::new().unwrap();
        samples
            .replace(Sample::File(previous.path().into()))
            .unwrap();
        let selected_path = || {
            samples
                .current
                .lock()
                .unwrap()
                .as_ref()
                .unwrap()
                .path()
                .to_path_buf()
        };

        let mut session = AudioSession {
            automatic_finish: Some(Ok(NamedTempFile::new().unwrap())),
            ..AudioSession::default()
        };
        assert_eq!(selected_path(), previous.path());
        session.cancel_recording();
        assert!(session.save_recording(&samples).is_err());
        assert_eq!(selected_path(), previous.path());

        let accepted = NamedTempFile::new().unwrap();
        let accepted_path = accepted.path().to_path_buf();
        session.automatic_finish = Some(Ok(accepted));
        session.save_recording(&samples).unwrap();
        assert_eq!(selected_path(), accepted_path);
    }

    #[test]
    fn outgoing_language_edit_preserves_the_other_saved_languages() {
        let languages = Languages {
            native: "pt".into(),
            outgoing: "en".into(),
            incoming: "fr".into(),
        };
        let changed = LanguageUpdate {
            outgoing: Some("de".into()),
            ..Default::default()
        }
        .apply(languages);
        assert_eq!(changed.native, "pt");
        assert_eq!(changed.outgoing, "de");
        assert_eq!(changed.incoming, "fr");
    }

    #[test]
    fn zoom_shortcut_restores_the_most_recent_translation_and_preserves_incoming() {
        const CHILD: &str = "VOICE_BRIDGE_SHORTCUT_TEST_CHILD";
        if std::env::var_os(CHILD).is_some() {
            let project = Project::locate().unwrap();
            let audio = AudioWorker::new(Ok(project.clone()));
            assert!(audio.request(Operation::ToggleZoomLanguage { live_only: true }).unwrap().is_null());
            assert_eq!(project_languages(&project).unwrap().outgoing, "en");
            let toggle = || audio.request(Operation::ToggleZoomLanguage { live_only: false }).unwrap();
            let save = |native, outgoing| {
                audio
                    .request(Operation::SaveLanguages(LanguageUpdate {
                        native,
                        outgoing,
                        ..Default::default()
                    }))
                    .unwrap()
            };
            assert_eq!(toggle()["outgoing"], "es");
            assert_eq!(toggle()["outgoing"], "en");
            save(None, Some("pt".into()));
            assert_eq!(toggle()["outgoing"], "es");
            assert_eq!(toggle()["outgoing"], "pt");
            assert_eq!(toggle()["outgoing"], "es");
            assert_eq!(save(Some("de".into()), None)["outgoing"], "de");
            assert_eq!(toggle()["outgoing"], "pt");
            assert_eq!(
                project.saved_languages().unwrap().unwrap(),
                Languages {
                    native: "de".into(),
                    outgoing: "pt".into(),
                    incoming: "fr".into()
                }
            );
            return;
        }

        let fixture = tempfile::tempdir().unwrap();
        let scripts = fixture.path().join("scripts");
        let secrets = fixture.path().join(".secrets");
        std::fs::create_dir(&scripts).unwrap();
        std::fs::create_dir(&secrets).unwrap();
        for name in ["set-key.ps1", "start-audio.ps1"] {
            std::fs::write(scripts.join(name), []).unwrap();
        }
        std::fs::write(
            secrets.join("languages.json"),
            br#"{"native":"es","outgoing":"en","incoming":"fr"}"#,
        )
        .unwrap();
        let child_status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", std::thread::current().name().unwrap()])
            .env(CHILD, "1")
            .env("SONIOX_BRIDGE_ROOT", fixture.path())
            .status()
            .unwrap();
        assert!(child_status.success());
    }

    #[test]
    fn playback_returns_only_the_current_recording() {
        let audio = AudioWorker::new(Err("test".into()));
        assert!(audio.recorded_sample().is_err());

        let mut recording = NamedTempFile::new().unwrap();
        let bytes = b"RIFF\x04\x00\x00\x00WAVE";
        recording.write_all(bytes).unwrap();
        audio.samples.replace(Sample::Recorded(recording)).unwrap();
        assert_eq!(audio.recorded_sample().unwrap(), bytes);

        let file = NamedTempFile::new().unwrap();
        audio
            .samples
            .replace(Sample::File(file.path().into()))
            .unwrap();
        assert!(audio.recorded_sample().is_err());
    }
}
