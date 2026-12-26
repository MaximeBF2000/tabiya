//! Development only: serves the core over localhost so the UI can be tested in a normal browser.
//! Never part of the shipped app. Run with `npm run bridge`, then `npm run dev`.
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tabiya_core::Host;
use tiny_http::{Header, Response, Server};

fn main() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let data = std::env::var("TABIYA_DATA").map(PathBuf::from).unwrap_or(root.join("target/bridge-data"));
    let events: Arc<Mutex<Vec<(u64, String, Value)>>> = Arc::default();
    let ev = events.clone();
    let seq = std::sync::atomic::AtomicU64::new(1);
    let core = Arc::new(Host::new(root.join("resources"), data.clone(), Box::new(move |n, v| {
        let mut g = ev.lock().unwrap();
        g.push((seq.fetch_add(1, std::sync::atomic::Ordering::SeqCst), n.into(), v));
        if g.len() > 3000 { g.drain(..1000); }
    })));
    let server = Arc::new(Server::http("127.0.0.1:1421").unwrap());
    println!("bridge on 1421, data in {}", data.display());
    for mut rq in server.incoming_requests() {
        let (core, events) = (core.clone(), events.clone());
        std::thread::spawn(move || {
            let cors = Header::from_bytes("Access-Control-Allow-Origin", "http://localhost:1420").unwrap();
            let own = rq.headers().iter().find(|h| h.field.equiv("Origin")).is_none_or(|h| h.value.as_str() == "http://localhost:1420");
            if !own { let _ = rq.respond(Response::from_string("forbidden").with_status_code(403)); return; }
            let mut body = String::new();
            let _ = rq.as_reader().read_to_string(&mut body);
            let out = if let Some(n) = rq.url().strip_prefix("/events?since=") {
                let n: u64 = n.parse().unwrap_or(0);
                json!(events.lock().unwrap().iter().filter(|e| e.0 > n).map(|e| json!([e.0, e.1, e.2])).collect::<Vec<_>>())
            } else {
                let v: Value = serde_json::from_str(&body).unwrap_or_default();
                match core.call(v["cmd"].as_str().unwrap_or(""), &v["args"]) { Ok(v) => json!({"ok": v}), Err(e) => json!({"err": e}) }
            };
            let _ = rq.respond(Response::from_string(out.to_string()).with_header(cors));
        });
    }
}
