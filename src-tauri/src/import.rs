//! Fetches a player's public games from Lichess or Chess.com. Runs only when the user asks for it,
//! and sends nothing but the username they typed.
use crate::board::*;
use serde_json::Value;
use shakmaty::{san::San, Chess, Position};
use std::io::{BufRead, BufReader};
use std::time::Duration;

#[derive(Default, Debug, Clone)]
pub struct Game {
    pub id: String, pub url: String, pub ts: i64, pub white: String, pub black: String, pub white_elo: Option<i64>, pub black_elo: Option<i64>, pub mine_white: bool,
    pub result: String, pub termination: String, pub speed: String, pub base: f64, pub inc: f64, pub moves: Vec<String>, pub clocks: Vec<f64>, pub opening: Option<String>, pub eco: Option<String>,
}

const AGENT: &str = "Tabiya chess trainer (desktop app)";

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(15))).timeout_global(Some(Duration::from_secs(240))).user_agent(AGENT).build().into()
}
fn explain(site: &str, user: &str, e: ureq::Error) -> String {
    match e {
        ureq::Error::StatusCode(404) => format!("{site} has no player called {user}. Check the spelling."),
        ureq::Error::StatusCode(429) => format!("{site} is asking for a pause between imports. Wait a minute and try again."),
        ureq::Error::StatusCode(c) => format!("{site} answered with error {c}. Try again later."),
        _ => format!("Could not reach {site}. Check your internet connection."),
    }
}

pub fn fetch(site: &str, user: &str, max: usize, bullet: bool, progress: &dyn Fn(usize)) -> Result<Vec<Game>, String> {
    if user.is_empty() || user.len() > 40 || !user.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') { return Err("That does not look like a username. Use letters, digits, - and _ only.".into()); }
    match site { "lichess" => lichess(user, max, bullet, progress), "chesscom" => chesscom(user, max, bullet, progress), _ => Err("Unknown site".into()) }
}

fn lichess(user: &str, max: usize, bullet: bool, progress: &dyn Fn(usize)) -> Result<Vec<Game>, String> {
    let perf = if bullet { "bullet,blitz,rapid,classical,correspondence" } else { "blitz,rapid,classical,correspondence" };
    let url = format!("https://lichess.org/api/games/user/{user}?max={max}&perfType={perf}&clocks=true&opening=true&finished=true");
    let mut r = agent().get(&url).header("Accept", "application/x-ndjson").call().map_err(|e| explain("Lichess", user, e))?;
    let mut out = vec![];
    for l in BufReader::new(r.body_mut().as_reader()).lines() {
        let l = l.map_err(|_| "The connection to Lichess dropped. Try again.")?;
        if l.trim().is_empty() { continue; }
        if let Some(g) = serde_json::from_str(&l).ok().and_then(|v| lichess_game(&v, user)) { out.push(g); if out.len() % 5 == 0 { progress(out.len()); } }
    }
    // Lichess may send more than asked for when several time controls are mixed.
    out.sort_by_key(|g| std::cmp::Reverse(g.ts));
    out.truncate(max);
    Ok(out)
}

pub fn lichess_game(v: &Value, user: &str) -> Option<Game> {
    if v["variant"].as_str().unwrap_or("standard") != "standard" || v["initialFen"].is_string() { return None; }
    let side = |c: &str| (v["players"][c]["user"]["name"].as_str().map(String::from).unwrap_or_else(|| v["players"][c]["aiLevel"].as_i64().map_or("Anonymous".into(), |n| format!("Stockfish level {n}"))), v["players"][c]["rating"].as_i64());
    let ((white, white_elo), (black, black_elo)) = (side("white"), side("black"));
    let (moves, _) = parse_moves(v["moves"].as_str()?)?;
    if moves.len() < 2 { return None; }
    let id = v["id"].as_str()?;
    Some(Game {
        url: format!("https://lichess.org/{id}"), id: id.into(), ts: v["createdAt"].as_i64()? / 1000, mine_white: white.eq_ignore_ascii_case(user), white, black, white_elo, black_elo,
        result: match v["winner"].as_str() { Some("white") => "1-0", Some("black") => "0-1", _ => "1/2-1/2" }.into(),
        termination: match v["status"].as_str().unwrap_or("") { "mate" => "Checkmate", "resign" => "Resignation", "outoftime" => "Out of time", "timeout" => "Abandoned", "stalemate" => "Stalemate", "draw" => "Draw", _ => "Finished" }.into(),
        speed: v["speed"].as_str().unwrap_or("").into(), base: v["clock"]["initial"].as_f64().unwrap_or(0.0), inc: v["clock"]["increment"].as_f64().unwrap_or(0.0),
        clocks: v["clocks"].as_array().map(|a| a.iter().filter_map(|x| x.as_f64()).map(|x| x / 100.0).collect()).unwrap_or_default(), moves, ..Default::default()
    })
}

fn chesscom(user: &str, max: usize, bullet: bool, progress: &dyn Fn(usize)) -> Result<Vec<Game>, String> {
    let a = agent();
    let get = |url: &str| -> Result<Value, String> { a.get(url).call().map_err(|e| explain("Chess.com", user, e))?.body_mut().with_config().limit(200 << 20).read_json().map_err(|_| "Chess.com sent something unreadable. Try again.".to_string()) };
    let months = get(&format!("https://api.chess.com/pub/player/{}/games/archives", user.to_lowercase()))?;
    let mut out = vec![];
    for m in months["archives"].as_array().into_iter().flatten().rev().filter_map(|x| x.as_str()) {
        if !m.starts_with("https://api.chess.com/pub/player/") { continue; }
        let v = get(m)?;
        for g in v["games"].as_array().into_iter().flatten().rev() {
            if !bullet && g["time_class"] == "bullet" { continue; }
            if let Some(g) = chesscom_game(g, user) { out.push(g); if out.len() >= max { return Ok(out); } }
        }
        progress(out.len());
    }
    Ok(out)
}

pub fn chesscom_game(v: &Value, user: &str) -> Option<Game> {
    if v["rules"] != "chess" { return None; }
    let pgn = v["pgn"].as_str()?;
    if pgn.contains("[SetUp \"1\"]") { return None; }
    let (moves, clocks) = parse_moves(&pgn.lines().filter(|l| !l.starts_with('[')).collect::<Vec<_>>().join(" "))?;
    if moves.len() < 2 { return None; }
    let side = |c: &str| (v[c]["username"].as_str().unwrap_or("Anonymous").to_string(), v[c]["rating"].as_i64(), v[c]["result"].as_str().unwrap_or("").to_string());
    let ((white, white_elo, wr), (black, black_elo, br)) = (side("white"), side("black"));
    let url = v["url"].as_str().unwrap_or("").to_string();
    let tc = v["time_control"].as_str().unwrap_or("");
    let (base, inc) = if tc.contains('/') { (0.0, 0.0) } else { let mut t = tc.split('+').map(|x| x.parse::<f64>().unwrap_or(0.0)); (t.next().unwrap_or(0.0), t.next().unwrap_or(0.0)) };
    Some(Game {
        id: v["uuid"].as_str().map(String::from).unwrap_or_else(|| url.clone()), url, ts: v["end_time"].as_i64()?, mine_white: white.eq_ignore_ascii_case(user), white, black, white_elo, black_elo,
        result: if wr == "win" { "1-0" } else if br == "win" { "0-1" } else { "1/2-1/2" }.into(),
        termination: match if wr == "win" { br.as_str() } else { wr.as_str() } { "checkmated" => "Checkmate", "resigned" => "Resignation", "timeout" => "Out of time", "stalemate" => "Stalemate", "agreed" => "Draw agreed", "repetition" => "Threefold repetition", "insufficient" | "timevsinsufficient" => "Not enough pieces to mate", "50move" => "Fifty-move rule", "abandoned" => "Abandoned", _ => "Finished" }.into(),
        speed: v["time_class"].as_str().unwrap_or("").into(), base, inc, moves, clocks, ..Default::default()
    })
}

/// SAN movetext, with or without comments, to UCI moves and the clock after each move.
pub fn parse_moves(t: &str) -> Option<(Vec<String>, Vec<f64>)> {
    let (mut p, mut moves, mut clocks, mut comment, mut want) = (Chess::default(), vec![], vec![], false, false);
    for w in t.replace('{', " { ").replace('}', " } ").split_whitespace() {
        match w { "{" => { comment = true; continue } "}" => { comment = false; continue } _ => {} }
        if comment {
            if want { clocks.push(w.trim_end_matches(']').split(':').fold(0.0, |a, x| a * 60.0 + x.parse::<f64>().unwrap_or(0.0))); }
            want = w == "[%clk";
            continue;
        }
        if matches!(w, "1-0" | "0-1" | "1/2-1/2" | "*") { break; }
        let w = w.trim_start_matches(|c: char| c.is_ascii_digit() || c == '.').trim_end_matches(['!', '?']);
        if w.is_empty() || w.starts_with('$') || w.starts_with("-") { continue; }
        let m = w.parse::<San>().ok()?.to_move(&p).ok()?;
        moves.push(uci(m));
        p.play_unchecked(m);
    }
    Some((moves, clocks))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn reads_both_sites() {
        let l = json!({"id": "abcd1234", "variant": "standard", "speed": "blitz", "createdAt": 1700000000000i64, "status": "resign", "winner": "black", "clock": {"initial": 300, "increment": 3},
            "players": {"white": {"user": {"name": "Someone"}, "rating": 1500}, "black": {"user": {"name": "Me"}, "rating": 1480}}, "moves": "e4 c5 Nf3 d6", "clocks": [30000, 30000, 29900, 29800]});
        let g = lichess_game(&l, "me").unwrap();
        assert!(!g.mine_white && g.result == "0-1" && g.moves == ["e2e4", "c7c5", "g1f3", "d7d6"] && g.clocks[3] == 298.0);
        let c = json!({"rules": "chess", "url": "https://www.chess.com/game/live/1", "uuid": "u-1", "end_time": 1700000000, "time_class": "rapid", "time_control": "600+5", "white": {"username": "ME", "rating": 900, "result": "win"}, "black": {"username": "x", "rating": 910, "result": "timeout"},
            "pgn": "[Event \"Live Chess\"]\n[White \"ME\"]\n\n1. e4 {[%clk 0:10:03.2]} 1... e5 {[%clk 0:10:01]} 2. Nf3 {[%clk 0:09:58]} 2... Nc6 {[%clk 0:09:50]} 3. Bb5 {[%clk 0:09:40]} 3... a6 {[%clk 0:09:30]} 4. O-O {[%clk 0:09:20]} 1-0\n"});
        assert!(chesscom_game(&c, "me").is_some_and(|g| g.moves.len() == 7 && g.moves[6] == "e1g1"));
        let g = chesscom_game(&c, "me").unwrap();
        assert!(g.mine_white && g.result == "1-0" && g.termination == "Out of time" && g.base == 600.0 && g.inc == 5.0 && (g.clocks[0] - 603.2).abs() < 0.01);
    }
}
