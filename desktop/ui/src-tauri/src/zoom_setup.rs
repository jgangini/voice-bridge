use crate::host::{Cable, Device, Devices, Selection};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(super) struct Setup {
    pub(super) microphone: String,
    pub(super) headphones: String,
    pub(super) outgoing: String,
    pub(super) incoming: String,
}

fn setup_path(installed: bool) -> Result<PathBuf, String> {
    let file = if installed {
        "ZoomInstalled.json"
    } else {
        "Zoom.json"
    };
    std::env::var_os("LOCALAPPDATA")
        .map(|path| PathBuf::from(path).join("CodexVoiceBridge").join(file))
        .ok_or_else(|| "Could not locate Windows app settings.".into())
}

impl Setup {
    pub(super) fn load(installed: bool) -> Option<Self> {
        Self::read_from(&setup_path(installed).ok()?)
    }

    fn read_from(path: &Path) -> Option<Self> {
        serde_json::from_reader(std::fs::File::open(path).ok()?).ok()
    }

    pub(super) fn update_physical_devices(&mut self, selection: &Selection) -> bool {
        if Cable::of(&selection.input).is_some()
            || Cable::of(&selection.output).is_some()
            || (self.microphone == selection.input && self.headphones == selection.output)
        {
            return false;
        }
        self.microphone.clone_from(&selection.input);
        self.headphones.clone_from(&selection.output);
        true
    }

    pub(super) fn choose_incoming(&mut self, devices: &Devices) -> bool {
        let Some(outgoing) = Cable::of(&self.outgoing) else {
            return false;
        };
        if let Some(second) = playback_cables(devices)
            .filter(|device| Cable::of(&device.name) != Some(outgoing))
            .min_by_key(|device| Cable::of(&device.name) != Some(Cable::HI_FI))
        {
            self.incoming.clone_from(&second.name);
            return true;
        }
        false
    }

    pub(super) fn save(&self, installed: bool) -> Result<(), String> {
        let path = setup_path(installed)?;
        let directory = path
            .parent()
            .expect("Zoom settings have a parent directory");
        std::fs::create_dir_all(directory)
            .and_then(|()| {
                let mut file = tempfile::NamedTempFile::new_in(directory)?;
                serde_json::to_writer(file.as_file_mut(), self)?;
                file.persist(&path)?;
                Ok(())
            })
            .map_err(|_: std::io::Error| "Could not save the meeting audio setup.".into())
    }

    pub(super) fn routes(&self, devices: &Devices) -> Option<(Option<Selection>, Option<Selection>)> {
        let headphones = devices.outputs.iter().find(|d| d.name == self.headphones)?;
        if Cable::of(&headphones.name).is_some() {
            return None;
        }
        let outgoing = if self.outgoing == "direct" {
            None
        } else {
            let microphone = devices.inputs.iter().find(|d| d.name == self.microphone)?;
            if Cable::of(&microphone.name).is_some() {
                return None;
            }
            let cable = devices.outputs.iter().find(|d| d.name == self.outgoing)?;
            recording_end(devices, &cable.name)?;
            Some(Selection {
                input: self.microphone.clone(),
                output: self.outgoing.clone(),
            })
        };
        let incoming = if self.incoming.is_empty() {
            None
        } else {
            let cable = devices.outputs.iter().find(|d| d.name == self.incoming)?;
            if Some(Cable::of(&cable.name)?) == Cable::of(&self.outgoing) {
                return None;
            }
            let recording = recording_end(devices, &cable.name)?;
            Some(Selection {
                input: recording.name.clone(),
                output: self.headphones.clone(),
            })
        };
        (outgoing.is_some() || incoming.is_some()).then_some((outgoing, incoming))
    }
}

fn recording_end<'a>(devices: &'a Devices, playback: &str) -> Option<&'a Device> {
    let cable = Cable::of(playback)?;
    let mut matches = devices
        .inputs
        .iter()
        .filter(|input| Cable::of(&input.name) == Some(cable));
    let input = matches.next()?;
    matches.next().is_none().then_some(input)
}

fn is_playback_cable(device: &Device, devices: &Devices) -> bool {
    // The separate 16-channel pin is part of the same VB-CABLE circuit.
    Cable::playback(&device.name).is_some()
        && recording_end(devices, &device.name).is_some()
}

pub(super) fn preferred_outgoing_cable(devices: &Devices) -> Option<&Device> {
    playback_cables(devices).min_by_key(|device| Cable::of(&device.name) != Some(Cable::STANDARD))
}

fn playback_cables(devices: &Devices) -> impl Iterator<Item = &Device> {
    devices
        .outputs
        .iter()
        .filter(|device| is_playback_cable(device, devices))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unreadable_zoom_preferences_can_be_reselected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ZoomInstalled.json");
        assert!(Setup::read_from(&path).is_none());
        std::fs::write(&path, b"invalid JSON").unwrap();
        assert!(Setup::read_from(&path).is_none());
        std::fs::write(&path, br#"{"microphone":"Desk Mic"}"#).unwrap();
        assert_eq!(Setup::read_from(&path).unwrap().microphone, "Desk Mic");
    }

    #[test]
    fn zoom_setup_prefers_basic_outgoing_and_hifi_incoming() {
        let hifi_input = "Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)";
        let hifi_output = "Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)";
        let device = |name: &str| Device {
            name: name.into(),
            sample_rate: Some(48_000),
            is_default: false,
        };
        let devices = Devices {
            inputs: ["Razer microphone", "CABLE Output", "CABLE-A Output", hifi_output]
                .map(device).into(),
            outputs: ["Razer headphones", "CABLE-A Input", hifi_input, "CABLE In 16ch", "CABLE Input"]
                .map(device).into(),
        };
        let mut setup = Setup {
            microphone: "Razer microphone".into(),
            headphones: "Razer headphones".into(),
            outgoing: preferred_outgoing_cable(&devices).unwrap().name.clone(),
            ..Default::default()
        };
        assert_eq!(setup.outgoing, "CABLE Input");
        assert!(setup.choose_incoming(&devices));
        assert_eq!(setup.incoming, hifi_input);
        let (outgoing, incoming) = setup.routes(&devices).unwrap();
        assert_eq!(outgoing.unwrap().output, "CABLE Input");
        assert_eq!(incoming.unwrap().input, hifi_output);
    }

    #[test]
    fn zoom_setup_maps_only_independent_cables_and_allows_original_audio() {
        let device = |name: &str| Device {
            name: name.into(),
            sample_rate: Some(48_000),
            is_default: false,
        };
        let mut devices = Devices {
            inputs: ["Razer microphone", "CABLE Output", "CABLE-A Output"]
                .map(device)
                .into(),
            outputs: [
                "Razer headphones",
                "CABLE In 16ch",
                "CABLE Input",
                "CABLE-A Input",
            ]
            .map(device)
            .into(),
        };
        let mut setup = Setup {
            microphone: "Razer microphone".into(),
            headphones: "Razer headphones".into(),
            outgoing: "CABLE Input".into(),
            incoming: "CABLE-A Input".into(),
        };
        let (out, incoming) = setup.routes(&devices).unwrap();
        let out = out.unwrap();
        assert_eq!(out.input, "Razer microphone");
        assert_eq!(out.output, "CABLE Input");
        let incoming = incoming.unwrap();
        assert_eq!(incoming.input, "CABLE-A Output");
        assert_eq!(incoming.output, "Razer headphones");
        assert_eq!(
            recording_end(&devices, &out.output).unwrap().name,
            "CABLE Output"
        );

        setup.incoming = "CABLE In 16ch".into();
        assert!(setup.routes(&devices).is_none());
        setup.incoming.clear();
        assert!(setup.routes(&devices).unwrap().1.is_none());
        assert!(setup.choose_incoming(&devices));
        assert_eq!(setup.incoming, "CABLE-A Input");

        setup.outgoing = "direct".into();
        setup.incoming = "CABLE Input".into();
        setup.microphone.clear(); // The meeting app opens the physical microphone in this mode.
        devices.outputs.retain(|device| device.name != "CABLE-A Input");
        devices.inputs.retain(|device| device.name != "CABLE-A Output");
        let (outgoing, incoming) = setup.routes(&devices).unwrap();
        assert!(outgoing.is_none());
        assert_eq!(incoming.unwrap().input, "CABLE Output");
        setup.incoming.clear();
        assert!(setup.routes(&devices).is_none());
    }
}
