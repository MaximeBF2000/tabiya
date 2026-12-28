//! Optional local language model (Ollama). It only rephrases and discusses facts we computed.
use serde_json::{json, Value};
use std::io::{BufRead, BufReader};
use std::time::Duration;

/// The same model everywhere; the nvfp4 build is made for Apple silicon.
pub const DEFAULT_MODEL: &str = if cfg!(target_os = "macos") { "qwen4:35b-a3b-nvfp4" } else { "qwen4:35b-a3b-q4_K_M" };
pub const DEFAULT_URL: &str = "http://localhost:11434";

/// Where a setting came from: environment first, then the in-app setting, then the default.
pub struct Config { pub model: String, pub url: String, pub model_from_env: bool, pub url_from_env: bool }

fn env(k: &str) -> Option<String> { std::env::var(k).ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) }

pub fn config(settings: &Value) -> Config {
    let set = |k: &str| settings[k].as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from);
    let (m, u) = (env("TABIYA_LLM_MODEL"), env("TABIYA_LLM_URL"));
    Config {
        model_from_env: m.is_some(), url_from_env: u.is_some(),
        model: m.or_else(|| set("llmModel")).unwrap_or(DEFAULT_MODEL.into()),
        url: u.or_else(|| set("llmUrl")).unwrap_or(DEFAULT_URL.into()).trim_end_matches('/').to_string(),
    }
}

fn agent(secs: u64) -> ureq::Agent {
    ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(2))).timeout_global(Some(Duration::from_secs(secs))).build().into()
}

pub fn status(c: &Config) -> Value {
    let base = json!({"model": c.model, "suggested": DEFAULT_MODEL, "url": c.url, "modelFromEnv": c.model_from_env, "urlFromEnv": c.url_from_env});
    let mut out = base;
    match agent(4).get(format!("{}/api/tags", c.url)).call().map_err(|e| e.to_string()).and_then(|mut r| r.body_mut().read_json::<Value>().map_err(|e| e.to_string())) {
        Ok(v) => {
            let models: Vec<&str> = v["models"].as_array().map(|a| a.iter().filter_map(|m| m["name"].as_str()).collect()).unwrap_or_default();
            out["installed"] = json!(models.iter().any(|m| *m == c.model || *m == format!("{}:latest", c.model)));
            out["models"] = json!(models);
            out["online"] = json!(true);
        }
        Err(_) => { out["online"] = json!(false); out["installed"] = json!(false); out["models"] = json!([]); }
    }
    out
}

const SYSTEM: &str = "You are a warm, precise chess coach inside a training app. A chess engine and a rules-based analyser have already checked the position; their findings come with the student's latest question as VERIFIED FACTS.
Rules:
- Base every concrete claim (moves, threats, captures, evaluations) on the verified facts and engine lines. Never invent moves or variations. If the facts do not answer the question, say so and suggest what to try on the board.
- The verified facts describe the board as it is NOW. The game goes on between questions, so earlier messages may be about earlier positions: never repeat a move, threat or evaluation from them without finding it in the current facts.
- Explain the idea behind moves: what it attacks, defends, prepares, and what the opponent wants.
- Address the student as \"you\". Plain language, short sentences. 60 to 130 words unless asked for more.
- Write moves in standard notation such as Nf3. Put every move in **bold**, and nothing else. No headings, no tables, no emoji.
- End with one practical takeaway the student can reuse in other games, unless the question is a quick factual one.";

/// The facts go right before the newest question, so they are the last thing read and older answers cannot outweigh them.
fn messages(facts: &str, history: &Value) -> Vec<Value> {
    let mut m = vec![json!({"role": "system", "content": SYSTEM})];
    m.extend(history.as_array().cloned().unwrap_or_default());
    if let Some(l) = m.last_mut().filter(|l| l["role"] == "user") {
        l["content"] = json!(format!("VERIFIED FACTS ABOUT THE BOARD NOW\n{facts}\nSTUDENT'S QUESTION\n{}", l["content"].as_str().unwrap_or("")));
    }
    m
}

/// Streams a reply, calling `on` with each piece of text. `cancelled` is polled between chunks.
pub fn chat(c: &Config, facts: &str, history: &Value, on: &dyn Fn(&str), cancelled: &dyn Fn() -> bool) -> Result<String, String> {
    let messages = messages(facts, history);
    let body = |think: bool| {
        let mut b = json!({"model": c.model, "stream": true, "messages": messages, "keep_alive": "15m", "options": {"temperature": 0.4, "num_ctx": 8192, "num_predict": 700}});
        if think { b["think"] = json!(false); }
        b
    };
    let ag: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(3))).timeout_global(Some(Duration::from_secs(300))).http_status_as_error(false).build().into();
    let url = format!("{}/api/chat", c.url);
    let offline = |_| format!("Ollama is not reachable at {}. Start it to use the AI coach; everything else works without it.", c.url);
    let mut r = ag.post(&url).send_json(body(true)).map_err(offline)?;
    // Models without a thinking mode reject the flag, so any model can be swapped in.
    if r.status() == 400 { r = ag.post(&url).send_json(body(false)).map_err(offline)?; }
    if r.status() == 404 { return Err(format!("The model {} is not installed. Run: ollama pull {}", c.model, c.model)); }
    if !r.status().is_success() { return Err(format!("Ollama answered with an error: {}", r.body_mut().read_to_string().unwrap_or_default())); }
    let mut full = String::new();
    for line in BufReader::new(r.into_body().into_reader()).lines() {
        if cancelled() { break; }
        let v: Value = serde_json::from_str(&line.map_err(|e| e.to_string())?).unwrap_or_default();
        if let Some(e) = v["error"].as_str() { return Err(e.into()); }
        if let Some(t) = v["message"]["content"].as_str().filter(|t| !t.is_empty()) { full += t; on(t); }
        if v["done"] == json!(true) { break; }
    }
    Ok(full)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_the_newest_question_carries_the_facts() {
        let m = messages("Black to move.", &json!([{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}, {"role": "user", "content": "c"}]));
        assert_eq!(m.len(), 4);
        assert_eq!(m[1]["content"], "a");
        let last = m[3]["content"].as_str().unwrap();
        assert!(last.contains("Black to move.") && last.ends_with("c"));
    }
}
