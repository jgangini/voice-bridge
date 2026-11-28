mod devices;

use anyhow::{Context, Result, bail, ensure};
use clap::Parser;
use cpal::traits::StreamTrait;
use futures_util::{SinkExt, StreamExt};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{Message, client::IntoClientRequest};

#[derive(Parser)]
struct Args {
    #[arg(long)]
    list_devices: bool,
    #[arg(long)]
    headless: bool,
    #[arg(long)]
    engine: Option<String>,
    #[arg(long)]
    input: Option<String>,
    #[arg(long)]
    output: Option<String>,
    // Accepted for compatibility with previous installed launchers.
    #[arg(long, default_value = "127.0.0.1")]
    control_host: String,
    #[arg(long, default_value_t = 0)]
    control_port: u16,
}

fn packet(seq: u32, rate: u16, samples: &[i16]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(16 + samples.len() * 2);
    frame.extend(seq.to_le_bytes());
    frame.extend(rate.to_le_bytes());
    frame.extend(1u16.to_le_bytes());
    frame.extend(0u64.to_le_bytes());
    for sample in samples {
        frame.extend(sample.to_le_bytes());
    }
    frame
}

fn queue_frame(queue: &mut VecDeque<i16>, bytes: &[u8]) -> Result<()> {
    ensure!(
        bytes.len() > 16 && bytes.len().is_multiple_of(2),
        "Invalid PCM frame"
    );
    ensure!(
        bytes[4..6] == 48000u16.to_le_bytes() && bytes[6..8] == 1u16.to_le_bytes(),
        "Expected 48 kHz mono PCM"
    );
    ensure!(
        queue.len() + (bytes.len() - 16) / 2 <= 48000 * 120,
        "Playback fell behind"
    );
    queue.extend(
        bytes[16..]
            .chunks_exact(2)
            .map(|s| i16::from_le_bytes([s[0], s[1]])),
    );
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let args = Args::parse();
    let host = cpal::default_host();
    if args.list_devices {
        println!("{}", devices::inventory(&host)?);
        return Ok(());
    }
    ensure!(
        args.headless && args.control_host == "127.0.0.1" && args.control_port == 0,
        "Expected local headless mode"
    );
    let url = args.engine.context("Missing --engine")?;
    let mut request = url.as_str().into_client_request()?;
    let uri = request.uri();
    ensure!(
        uri.scheme_str() == Some("ws")
            && uri.host() == Some("127.0.0.1")
            && matches!(uri.path(), "/ws/audio" | "/ws/listen")
            && uri.query().is_none(),
        "Expected a local Voice Bridge engine URL"
    );
    request
        .headers_mut()
        .insert("x-voice-bridge-audio", "stream-v1".parse()?);
    let (mic_tx, mut mic) = mpsc::channel(64);
    let (errors, mut failed) = mpsc::channel(1);
    let playback = Arc::new(Mutex::new(VecDeque::new()));
    let (input, rate) = devices::capture(
        &host,
        &args.input.context("Missing --input")?,
        mic_tx,
        errors.clone(),
    )
    .context("Could not open the input device")?;
    let output = devices::playback(
        &host,
        &args.output.context("Missing --output")?,
        playback.clone(),
        errors,
    )
    .context("Could not open the playback device")?;
    output
        .play()
        .context("Could not start the playback device")?;
    // The engine exposes the slot as active once the host connects. Open the
    // devices first so a failed Windows open cannot announce a live session.
    let (socket, _) = tokio_tungstenite::connect_async(request)
        .await
        .context("Could not connect to the local audio engine")?;
    let (mut sink, mut source) = socket.split();
    input.play().context("Could not start the input device")?;
    let mut sequence = 0u32;
    loop {
        tokio::select! {
            error = failed.recv() => bail!("Audio device stopped: {}", error.unwrap_or_default()),
            chunk = mic.recv() => {
                let chunk = chunk.context("Microphone closed")?;
                for samples in chunk.chunks(4096) {
                    let frame = packet(sequence, rate, samples);
                    sequence = sequence.wrapping_add(1);
                    tokio::time::timeout(Duration::from_secs(3), sink.send(Message::Binary(frame.into())))
                        .await
                        .context("The local audio engine stopped accepting audio")?
                        .context("Lost the connection to the local audio engine")?;
                }
            }
            reply = source.next() => match reply.transpose().context("Lost the connection to the local audio engine")? {
                Some(Message::Binary(bytes)) => queue_frame(&mut playback.lock().expect("playback lock"), &bytes)?,
                Some(Message::Text(text)) => {
                    let control: serde_json::Value = serde_json::from_str(&text)?;
                    if control["type"] == "outgoing_mode" {
                        playback.lock().expect("playback lock").clear();
                    }
                }
                Some(Message::Close(_)) | None => bail!("The local audio engine closed the stream"),
                _ => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcm_matches_engine_header_and_signed_little_endian_samples() {
        let bytes = packet(7, 48000, &[-1, 256]);
        assert_eq!(&bytes[..8], &[7, 0, 0, 0, 128, 187, 1, 0]);
        let mut queue = VecDeque::new();
        queue_frame(&mut queue, &bytes).unwrap();
        assert_eq!(queue, [-1, 256]);
        assert!(queue_frame(&mut queue, &bytes[..15]).is_err());
        assert!(queue_frame(&mut queue, &packet(8, 44100, &[10])).is_err());
        assert_eq!(queue, [-1, 256]);
    }
}
