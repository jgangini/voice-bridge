use crate::bridge::{Bridge, Request};
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};
use tauri::{AppHandle, Manager};

#[derive(Deserialize)]
struct Message {
    id: u64,
    request: Value,
}

pub(super) fn serve(app: AppHandle) {
    std::thread::spawn(move || {
        let input = io::stdin().lock();
        let bridge = app.state::<Bridge>();
        for line in input.lines().map_while(Result::ok) {
            let Ok(message) = serde_json::from_str::<Message>(&line) else {
                break;
            };
            let result = if message.request["action"] == "preview_voice_sample" {
                bridge.recorded_sample().map(|bytes| json!(bytes))
            } else {
                serde_json::from_value::<Request>(message.request)
                    .map_err(|_| "Invalid Voice Bridge request.".into())
                    .and_then(|request| bridge.handle(&app, request))
            };
            let reply = match result {
                Ok(value) => json!({"id": message.id, "value": value}),
                Err(error) => json!({"id": message.id, "error": error}),
            };
            let mut output = io::stdout().lock();
            if writeln!(output, "{reply}").and_then(|_| output.flush()).is_err() {
                break;
            }
        }
        let _ = bridge.handle(&app, Request::StopAudio);
        app.exit(0);
    });
}
