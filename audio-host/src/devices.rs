use anyhow::{Context, Result, bail, ensure};
use cpal::traits::{DeviceTrait, HostTrait};
use cpal::{Device, FromSample, Host, SampleFormat, SizedSample, Stream, StreamConfig};
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc::Sender;

fn describe(
    devices: impl Iterator<Item = Device>,
    default: Option<Device>,
    input: bool,
) -> Result<Vec<Value>> {
    let default_name = default.and_then(|d| d.name().ok());
    devices.map(|device| {
        let name = device.name()?;
        let config = if input { device.default_input_config() } else { device.default_output_config() };
        Ok(json!({"name": name, "sample_rate": config.ok().map(|c| c.sample_rate().0), "is_default": Some(&name) == default_name.as_ref()}))
    }).collect()
}

pub fn inventory(host: &Host) -> Result<Value> {
    Ok(json!({
        "inputs": describe(host.input_devices()?, host.default_input_device(), true)?,
        "outputs": describe(host.output_devices()?, host.default_output_device(), false)?
    }))
}

fn select(devices: impl Iterator<Item = Device>, name: &str) -> Result<Device> {
    let mut matching = devices.filter(|device| device.name().is_ok_and(|n| n == name));
    let chosen = matching
        .next()
        .context("Selected audio device disconnected")?;
    ensure!(
        matching.next().is_none(),
        "Rename duplicate audio devices in Windows"
    );
    Ok(chosen)
}

type Samples = Arc<Mutex<VecDeque<i16>>>;

fn input_stream<T: SizedSample>(
    device: &Device,
    config: &StreamConfig,
    tx: Sender<Vec<i16>>,
    errors: Sender<String>,
) -> Result<Stream>
where
    i16: FromSample<T>,
{
    let channels = usize::from(config.channels);
    let overflow = errors.clone();
    Ok(device.build_input_stream(
        config,
        move |data: &[T], _| {
            let mono = data
                .chunks_exact(channels)
                .map(|frame| {
                    let sum: i64 = frame.iter().map(|v| i64::from(v.to_sample::<i16>())).sum();
                    (sum / channels as i64) as i16
                })
                .collect();
            if tx.try_send(mono).is_err() {
                let _ = overflow.try_send("Microphone queue overflow".into());
            }
        },
        move |e| {
            let _ = errors.try_send(format!("Input device stopped: {e}"));
        },
        None,
    )?)
}

fn output_stream<T: SizedSample + FromSample<i16>>(
    device: &Device,
    config: &StreamConfig,
    samples: Samples,
    errors: Sender<String>,
) -> Result<Stream> {
    let channels = usize::from(config.channels);
    Ok(device.build_output_stream(
        config,
        move |data: &mut [T], _| {
            let Ok(mut queue) = samples.try_lock() else {
                data.fill(T::EQUILIBRIUM);
                return;
            };
            for frame in data.chunks_mut(channels) {
                frame.fill(T::from_sample(queue.pop_front().unwrap_or(0)));
            }
        },
        move |e| {
            let _ = errors.try_send(format!("Playback device stopped: {e}"));
        },
        None,
    )?)
}

macro_rules! open_stream {
    ($format:expr, $open:ident, $($arg:expr),+) => {
        match $format {
            SampleFormat::I8 => $open::<i8>($($arg),+),
            SampleFormat::I16 => $open::<i16>($($arg),+),
            SampleFormat::I32 => $open::<i32>($($arg),+),
            SampleFormat::I64 => $open::<i64>($($arg),+),
            SampleFormat::U8 => $open::<u8>($($arg),+),
            SampleFormat::U16 => $open::<u16>($($arg),+),
            SampleFormat::U32 => $open::<u32>($($arg),+),
            SampleFormat::U64 => $open::<u64>($($arg),+),
            SampleFormat::F32 => $open::<f32>($($arg),+),
            SampleFormat::F64 => $open::<f64>($($arg),+),
            other => bail!("Unsupported audio format: {other:?}"),
        }
    }
}

pub fn capture(
    host: &Host,
    name: &str,
    tx: Sender<Vec<i16>>,
    errors: Sender<String>,
) -> Result<(Stream, u16)> {
    let device = select(host.input_devices()?, name)?;
    let config = device.default_input_config()?;
    let rate =
        u16::try_from(config.sample_rate().0).context("Choose a microphone rate up to 65535 Hz")?;
    ensure!(
        rate >= 8000 && config.channels() > 0,
        "Unsupported input configuration"
    );
    let stream = open_stream!(
        config.sample_format(),
        input_stream,
        &device,
        &config.config(),
        tx,
        errors
    )?;
    Ok((stream, rate))
}

pub fn playback(
    host: &Host,
    name: &str,
    samples: Samples,
    errors: Sender<String>,
) -> Result<Stream> {
    let device = select(host.output_devices()?, name)?;
    let config = device.default_output_config()?;
    ensure!(
        config.sample_rate().0 == 48000 && config.channels() > 0,
        "Select 48000 Hz for playback in Windows"
    );
    open_stream!(
        config.sample_format(),
        output_stream,
        &device,
        &config.config(),
        samples,
        errors
    )
}
