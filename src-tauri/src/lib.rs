//! Tabiya core: every feature is reachable through `Core::call`, so the desktop shell and the
//! development bridge share exactly the same behaviour.
pub mod board;
pub mod bots;
pub mod coach;
pub mod db;
pub mod engine;
pub mod explorer;
pub mod import;
pub mod llm;
pub mod maia;
pub mod review;
pub mod setup;
pub mod tutor;

use board::*;
use coach::Voice;
use engine::{Engine, Go, Line, Pool};
use serde_json::{json, Value};
use shakmaty::{san::San, Chess, Color, Position};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

type R<T> = Result<T, String>;
pub type Emit = Box<dyn Fn(&str, Value) + Send + Sync>;

/// What the window talks to. Until the first-start downloads are there, only the setup commands work.
pub struct Host { setup: Arc<setup::Setup>, resources: PathBuf, data: PathBuf, emit: Arc<Emit>, core: OnceLock<Core>, opening: Mutex<()> }

impl Host {
    pub fn new(resources: PathBuf, data: PathBuf, emit: Emit) -> Self {
        let assets = std::env::var_os("TABIYA_ASSETS").map_or_else(|| data.join("assets"), PathBuf::from);
        Host { setup: setup::Setup::new(assets), resources, data, emit: Arc::new(emit), core: OnceLock::new(), opening: Mutex::default() }
    }
    fn core(&self) -> R<&Core> {
        if let Some(c) = self.core.get() { return Ok(c); }
        let _one = self.opening.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(c) = self.core.get() { return Ok(c); }
        if !self.setup.ready() { return Err("Tabiya is still being set up".into()); }
        let emit = self.emit.clone();
        let c = Core::new(&self.setup, &self.resources, &self.data, Box::new(move |n, v| emit(n, v)))?;
        Ok(self.core.get_or_init(|| c))
    }
    pub fn call(&self, cmd: &str, a: &Value) -> R<Value> {
        match cmd {
            "setup" => Ok(self.setup.status()),
            "setup_start" => { self.setup.start(); Ok(Value::Null) }
            _ => self.core()?.call(cmd, a),
        }
    }
}

pub struct Core {
    live: Engine,
    bot: Engine,
    maia: maia::Maia,
    pool: Pool,
    db: db::Db,
    explorer: explorer::Explorer,
    book: HashMap<String, (String, String)>,
    cache: Mutex<HashMap<String, Vec<Line>>>,
    chats: Mutex<HashSet<String>>,
    emit: Emit,
}

fn s<'a>(v: &'a Value, k: &str) -> R<&'a str> { v[k].as_str().ok_or_else(|| format!("missing {k}")) }
fn strs(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() }
fn to<T: serde::Serialize>(v: T) -> R<Value> { serde_json::to_value(v).map_err(|e| e.to_string()) }
fn hero(v: &Value) -> Option<Color> { match v["hero"].as_str() { Some("white") => Some(Color::White), Some("black") => Some(Color::Black), _ => None } }

fn load_book(tsv: &str) -> HashMap<String, (String, String)> {
    let mut out = HashMap::new();
    for row in tsv.lines() {
        let mut c = row.split('\t');
        let (Some(eco), Some(name), Some(pgn)) = (c.next(), c.next(), c.next()) else { continue };
        let mut p = Chess::default();
        for t in pgn.split_whitespace().filter(|t| !t.ends_with('.')) {
            if let Some(m) = t.parse::<San>().ok().and_then(|x| x.to_move(&p).ok()) {
                p.play_unchecked(m);
                out.entry(epd_of(&p)).or_insert_with(|| (String::new(), String::new()));
            }
        }
        out.insert(epd_of(&p), (eco.into(), name.into()));
    }
    out
}

impl Core {
    pub fn new(assets: &setup::Setup, resources: &Path, data: &Path, emit: Emit) -> R<Self> {
        let stockfish = assets.stockfish();
        std::fs::create_dir_all(data).map_err(|e| e.to_string())?;
        let cpus = std::thread::available_parallelism().map_or(4, |n| n.get());
        let tsv = std::fs::read_to_string(resources.join("openings.tsv")).map_err(|e| format!("openings.tsv: {e}"))?;
        Ok(Core {
            live: Engine::new(stockfish.clone(), (cpus / 4).clamp(1, 4) as u32, 256),
            bot: Engine::new(stockfish.clone(), 1, 32),
            maia: maia::Maia::new(assets.maia()),
            pool: Pool::new(stockfish, (cpus / 2).clamp(2, 8)),
            db: db::Db::open(&data.join("tabiya.sqlite"), &assets.puzzles())?,
            explorer: explorer::Explorer::open(&resources.join("explorer.sqlite"))?,
            book: load_book(&tsv),
            cache: Mutex::default(),
            chats: Mutex::default(),
            emit,
        })
    }

    /// One-off evaluation with a small cache; does not disturb the live analysis.
    fn eval(&self, fen: &str, depth: u32, multipv: u32) -> R<Vec<Line>> {
        let p = parse(fen)?;
        if let Some(l) = review::terminal(&p) { return Ok(vec![l]); }
        let key = format!("{fen}|{depth}|{multipv}");
        if let Some(v) = self.cache.lock().unwrap().get(&key) { return Ok(v.clone()); }
        let v = self.pool.eval(&Go { fen: fen.into(), depth: Some(depth), nodes: Some(6_000_000), multipv, ..Default::default() })?;
        if v.is_empty() { return Err("The engine returned no move".into()); }
        let mut c = self.cache.lock().unwrap();
        if c.len() > 4000 { c.clear(); }
        c.insert(key, v.clone());
        Ok(v)
    }

    fn lines_or_eval(&self, v: &Value, fen: &str, depth: u32, multipv: u32) -> R<Vec<Line>> {
        let given: Vec<Line> = serde_json::from_value(v.clone()).unwrap_or_default();
        if given.first().is_some_and(|l| l.depth >= depth && !l.pv.is_empty()) { Ok(given) } else { self.eval(fen, depth, multipv) }
    }

    /// The rating earned here, on the Lichess scale the explorer and the Tutor use.
    fn local(&self) -> R<f64> { Ok(db::to_lichess("tabiya", 0.0, self.db.rating("play")?.0)) }
    /// Strength estimate on the Lichess scale: online games when there are some, else the rating here.
    fn level(&self) -> R<f64> { match self.db.online_elo()? { Some(x) => Ok(x), None => self.local() } }

    fn name(&self, start: &str, moves: &[String]) -> R<Option<(String, String)>> {
        if start != START { return Ok(None); }
        let (mut p, mut last) = (Chess::default(), None);
        for u in moves.iter().take(40) {
            p.play_unchecked(mv(&p, u)?);
            if let Some(n) = self.book.get(&epd_of(&p)).filter(|n| !n.1.is_empty()) { last = Some(n.clone()); }
        }
        Ok(last)
    }

    pub fn call(&self, cmd: &str, a: &Value) -> R<Value> {
        match cmd {
            // ---- engine ----
            "analyse" => {
                let (fen, key) = (s(a, "fen")?, a["key"].clone());
                let p = parse(fen)?;
                let t = self.live.begin();
                if let Some(l) = review::terminal(&p) { return Ok(json!({"key": key, "lines": [l], "done": true})); }
                let n = a["multipv"].as_u64().unwrap_or(3).min(p.legal_moves().len() as u64) as u32;
                let mut last = Instant::now() - Duration::from_secs(1);
                let go = Go { fen: fen.into(), depth: Some(a["depth"].as_u64().unwrap_or(20) as u32), movetime: a["movetime"].as_u64(), multipv: n, ..Default::default() };
                let r = self.live.search(t, &go, &mut |depth, lines| {
                    if depth >= 6 && last.elapsed() > Duration::from_millis(90) {
                        last = Instant::now();
                        (self.emit)("analysis", json!({"key": key, "lines": lines}));
                    }
                })?;
                Ok(match r { Some(l) => json!({"key": key, "lines": l, "done": true}), None => json!({"key": key, "cancelled": true}) })
            }
            "stop" => { self.live.begin(); Ok(Value::Null) }
            "eval" => to(self.eval(s(a, "fen")?, a["depth"].as_u64().unwrap_or(16) as u32, a["multipv"].as_u64().unwrap_or(1) as u32)?),
            "bot_move" => {
                let bot: bots::Bot = serde_json::from_value(a["bot"].clone()).map_err(|e| e.to_string())?;
                to(bots::choose(&self.bot, &self.maia, s(a, "startFen")?, &strs(&a["moves"]), &bot)?)
            }
            "bot_cancel" => { self.bot.begin(); Ok(Value::Null) }
            // ---- coach ----
            "coach_position" => {
                let fen = s(a, "fen")?;
                let p = parse(fen)?;
                let v = Voice(hero(a), false);
                if let Some(l) = review::terminal(&p) { return Ok(json!({"lines": [l], "best": null, "threats": [], "overview": coach::overview(&p, v)})); }
                let lines = self.lines_or_eval(&a["lines"], fen, 14, 3)?;
                let best = coach::explain_best(&p, &lines[0], v);
                Ok(json!({"best": best, "nudge": best.as_ref().map(coach::nudge), "threats": coach::threats(&p, v), "overview": coach::overview(&p, v), "verdict": coach::cap(&coach::eval_words(&lines[0], v)),
                    "alternatives": lines.iter().skip(1).filter_map(|l| coach::explain_best(&p, l, v)).collect::<Vec<_>>(), "lines": lines}))
            }
            "coach_move" => {
                let (fen, u) = (s(a, "fen")?, s(a, "uci")?);
                let p = parse(fen)?;
                let m = mv(&p, u)?;
                let before = self.lines_or_eval(&a["lines"], fen, 14, 2)?;
                let q = after(&p, m);
                let reply = self.eval(&fen_of(&q), 14, 1)?;
                let book = a["book"].as_bool().unwrap_or(false) && self.book.contains_key(&epd_of(&q));
                let (class, loss) = review::classify(&p, m, &before, &reply[0], book, a["prevLoss"].as_f64().unwrap_or(0.0));
                let why = coach::explain_played(&p, m, class, &before[0], Some(&reply[0]), Voice(hero(a), false));
                Ok(json!({"class": class, "loss": loss, "why": why, "eval": reply[0], "best": before[0].pv.first(), "bestSan": before[0].pv.first().and_then(|b| mv(&p, b).ok()).map(|b| san(&p, b))}))
            }
            "coach_line" => {
                // Explains the solver's moves in a puzzle solution.
                let mut p = parse(s(a, "fen")?)?;
                let v = Voice(hero(a), false);
                let moves = strs(&a["moves"]);
                let mut end = p.clone();
                for u in &moves { end.play_unchecked(mv(&end, u)?); }
                let mates = end.is_checkmate();
                let mut out = vec![];
                for (i, u) in moves.iter().enumerate() {
                    let m = mv(&p, u)?;
                    if hero(a).is_none_or(|h| h == p.turn()) {
                        let mut f = coach::facts(&p, m, v);
                        if let Some((n, net, t)) = coach::outcome(&p, &moves[i..], v) { if net >= 100 && n > 1 { f.push(coach::Point { kind: "wins", text: format!("When the dust settles, {t}."), squares: vec![], weight: 0, demo: None }); } }
                        if mates && i + 1 < moves.len() {
                            for x in f.iter_mut().filter(|x| x.kind == "sacrifice") { x.text = format!("Gives up the {} to force checkmate.", coach::role_name(m.role())); }
                        }
                        f.truncate(3);
                        coach::demos(&p, &moves[i..], &mut f, v);
                        out.push(json!({"san": san(&p, m), "uci": u, "points": f}));
                    } else { out.push(json!({"san": san(&p, m), "uci": u, "points": []})); }
                    p.play_unchecked(m);
                }
                to(out)
            }
            "coach_talk" => {
                let p = parse(s(a, "fen")?)?;
                let (ask, points) = coach::talk(&p, mv(&p, s(a, "uci")?)?, Voice(hero(a), true));
                Ok(json!({"ask": ask, "points": points}))
            }
            // ---- imported games, explorer, tutor ----
            "import_games" => {
                let (site, user) = (s(a, "site")?, s(a, "user")?.trim());
                let max = a["max"].as_u64().unwrap_or(50).clamp(1, 500) as usize;
                let games = import::fetch(site, user, max, a["bullet"].as_bool().unwrap_or(false), &|n| (self.emit)("import", json!({"found": n})))?;
                let found = games.len();
                let mut added = 0;
                for mut g in games {
                    if let Some((eco, name)) = self.name(START, &g.moves)? { g.eco = Some(eco); g.opening = Some(name); }
                    added += self.db.save_import(site, &g)? as usize;
                }
                let mut acc = self.db.get("accounts")?;
                if !acc.is_object() { acc = json!({}); }
                acc[site] = json!(user);
                self.db.set("accounts", &acc)?;
                Ok(json!({"found": found, "added": added}))
            }
            "pending_reviews" => self.db.pending_reviews(),
            "review_game" => {
                let g = self.db.game(a["id"].as_i64().ok_or("id")?)?;
                let r = self.call("review", &json!({"id": g["id"], "startFen": g["startFen"], "moves": g["moves"].as_str().unwrap_or("").split(' ').filter(|x| !x.is_empty()).collect::<Vec<_>>(), "hero": g["color"], "depth": 13}))?;
                Ok(json!({"white": r["white"], "black": r["black"]}))
            }
            "explore" => {
                let p = parse(s(a, "fen")?)?;
                let level = self.level()?;
                let band = a["band"].as_u64().map_or(explorer::band(level), |b| b as usize).min(5);
                let rows = match s(a, "source")? {
                    "masters" => self.explorer.at(&p, 9)?,
                    "mine" => explorer::mine(&p, &self.db.my_games(a["color"].as_str())?),
                    _ => self.explorer.at(&p, band)?,
                };
                let total: u32 = rows.iter().flat_map(|r| r.1).sum();
                let moves: Vec<Value> = rows.iter().map(|(m, r)| {
                    let q = after(&p, *m);
                    json!({"uci": uci(*m), "san": san(&p, *m), "w": r[0], "d": r[1], "l": r[2], "name": self.book.get(&epd_of(&q)).map(|n| &n.1).filter(|n| !n.is_empty())})
                }).collect();
                Ok(json!({"moves": moves, "total": total, "band": band, "info": self.explorer.info()}))
            }
            "tutor" => tutor::report(&self.db.tutor_games()?, &self.explorer, a["elo"].as_f64(), self.local()?),
            "review" => {
                let id = s(a, "startFen").and(Ok(a["id"].as_i64()))?;
                let h = hero(a);
                let start = s(a, "startFen")?;
                let moves = strs(&a["moves"]);
                let r = review::run(&self.pool, &self.book, start, &moves, a["depth"].as_u64().unwrap_or(15) as u32, h, &|d, t| (self.emit)("review", json!({"id": id, "done": d, "total": t})))?;
                let v = to(&r)?;
                if let (Some(id), Some(h)) = (id, h) {
                    let mut p = parse(start)?;
                    let mut errors = vec![];
                    for (i, x) in r.plies.iter().enumerate() {
                        let fen = fen_of(&p);
                        if p.turn() == h && matches!(x.class, "mistake" | "blunder" | "miss") {
                            errors.push((i, x.why.motif.unwrap_or("quiet").to_string(), x.class.to_string(), x.phase.to_string()));
                            if x.sharp && !x.best.is_empty() {
                                self.db.add_card("mistake", &epd_of(&p), &json!({"fen": fen, "best": x.best, "bestSan": x.best_san, "played": x.uci, "playedSan": x.san, "why": x.why, "game": id, "ply": i, "prev": i.checked_sub(1).map(|j| &moves[j])}), 0)?;
                            }
                        }
                        p.play_unchecked(mv(&p, &x.uci)?);
                    }
                    let (mine, theirs) = if h.is_white() { (r.white, r.black) } else { (r.black, r.white) };
                    self.db.save_review(id, &v, mine, theirs, &errors)?;
                }
                Ok(v)
            }
            "review_san" => {
                let mut p = parse(s(a, "startFen")?)?;
                let mut out = vec![];
                for t in strs(&a["moves"]) {
                    let m = t.parse::<San>().ok().and_then(|x| x.to_move(&p).ok()).ok_or_else(|| format!("Illegal move {t} after {}", out.len()))?;
                    out.push(uci(m));
                    p.play_unchecked(m);
                }
                to(review::run(&self.pool, &HashMap::new(), s(a, "startFen")?, &out, 14, None, &|_, _| {})?)
            }
            // ---- openings ----
            "opening_name" => Ok(self.name(a["startFen"].as_str().unwrap_or(START), &strs(&a["moves"]))?.map_or(Value::Null, |(e, n)| json!({"eco": e, "name": n}))),
            "opening_children" => {
                let mut p = Chess::default();
                for u in strs(&a["moves"]) { p.play_unchecked(mv(&p, &u)?); }
                to(p.legal_moves().into_iter().filter_map(|m| self.book.get(&epd_of(&after(&p, m))).map(|n| json!({"uci": uci(m), "san": san(&p, m), "eco": n.0, "name": n.1}))).collect::<Vec<_>>())
            }
            // ---- puzzles ----
            "themes" => self.db.themes(),
            "puzzle" => self.db.puzzle(s(a, "id")?),
            "puzzle_next" => {
                let r = match a["rating"].as_i64() { Some(r) => r, None => self.db.rating("puzzle")?.0 as i64 };
                if let Some(o) = a["opening"].as_str() { return self.db.next_opening_puzzle(o, a["side"].as_str(), r + a["offset"].as_i64().unwrap_or(0)); }
                self.db.next_puzzle(a["theme"].as_str().unwrap_or("all"), r + a["offset"].as_i64().unwrap_or(0), a["spread"].as_i64().unwrap_or(60))
            }
            "puzzle_openings" => self.db.puzzle_openings(&self.book.values().filter(|n| !n.1.is_empty()).map(|n| { let f = db::family(&n.1); (db::plain(f), f.to_string()) }).collect()),
            "puzzle_history" => self.db.puzzle_history(a),
            "puzzle_attempt" => self.db.attempt(a),
            "score" => self.db.add_score(s(a, "mode")?, a["value"].as_i64().unwrap_or(0)),
            // ---- spaced repetition ----
            "cards" => self.db.cards(s(a, "kind")?, a["due"].as_bool().unwrap_or(true), a["limit"].as_i64().unwrap_or(50)),
            "card_add" => self.db.add_card(s(a, "kind")?, s(a, "key")?, &a["data"], a["delay"].as_i64().unwrap_or(0)).map(|_| Value::Null),
            "card_grade" => self.db.grade_card(s(a, "kind")?, s(a, "key")?, a["ok"].as_bool().unwrap_or(false)),
            // ---- games & stats ----
            "game_save" => {
                let id = self.db.save_game(a)?;
                let mut out = json!({"id": id});
                if let Some(score) = a["score"].as_f64() { out["rating"] = self.db.rate("play", a["botElo"].as_f64().unwrap_or(1200.0), 60.0, score)?; }
                Ok(out)
            }
            "games" => self.db.games(a["limit"].as_i64().unwrap_or(200)),
            "game" => self.db.game(a["id"].as_i64().ok_or("id")?),
            "game_delete" => self.db.delete_game(a["id"].as_i64().ok_or("id")?).map(|_| Value::Null),
            "stats" => self.db.stats(a["tz"].as_i64().unwrap_or(0)),
            "kv_get" => self.db.get(s(a, "key")?),
            "kv_set" => self.db.set(s(a, "key")?, &a["value"]).map(|_| Value::Null),
            "seed_rating" => self.db.seed_rating(a["rating"].as_f64().ok_or("rating")?.clamp(200.0, 2800.0)).map(|_| Value::Null),
            "reset" => self.db.reset().map(|_| Value::Null),
            // ---- language model ----
            "llm_status" => Ok(llm::status(&llm::config(&self.db.get("settings")?))),
            "llm_cancel" => { self.chats.lock().unwrap().remove(s(a, "id")?); Ok(Value::Null) }
            "llm_chat" => {
                let id = s(a, "id")?.to_string();
                self.chats.lock().unwrap().insert(id.clone());
                let (facts, refs) = match self.facts(a) { Ok(x) => x, Err(e) => { self.chats.lock().unwrap().remove(&id); return Err(e); } };
                let r = llm::chat(&llm::config(&self.db.get("settings")?), &facts, &a["messages"], &|t| (self.emit)("llm", json!({"id": id, "text": t})), &|| !self.chats.lock().unwrap().contains(&id));
                self.chats.lock().unwrap().remove(&id);
                r.map(|text| json!({"text": text, "refs": refs.iter().map(|(fen, sans)| json!({"fen": fen, "sans": sans})).collect::<Vec<_>>()}))
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }

    /// Grounding for the language model: the game so far, the board, engine lines and coach findings in words.
    /// Also returns every line mentioned, with the position it starts from, so the chat can show its moves on the board.
    fn facts(&self, a: &Value) -> R<(String, Vec<(String, Vec<String>)>)> {
        let mut refs: Vec<(String, Vec<String>)> = vec![];
        let fen = s(a, "fen")?;
        let p = parse(fen)?;
        let h = hero(a);
        let v = Voice(h, false);
        let mut t = String::new();
        if let Some(start) = a["startFen"].as_str() {
            let p0 = parse(start)?;
            let sans = pv_san(&p0, &strs(&a["moves"]), usize::MAX);
            t += &if start == START { "Game from the normal starting position.\n".to_string() } else { format!("Started from this position (FEN): {start}\n") };
            t += &if sans.is_empty() { "No moves have been played yet.\n".to_string() } else { format!("All moves so far: {}\n", numbered(&p0, &sans)) };
        }
        t += &format!("\nPosition on the board now (FEN): {fen}\n{}\n", coach::describe(&p));
        if let Some(h) = h { t += &format!("The student plays {}.\n", if h.is_white() { "White" } else { "Black" }); }
        if let Some(c) = a["context"].as_str() { t += c; t.push('\n'); }
        let bullets = |t: &mut String, title: &str, v: &[coach::Point]| if !v.is_empty() { *t += title; t.push('\n'); for x in v { *t += &format!("- {}\n", x.text); } };
        if let Some(u) = a["played"].as_object() {
            // The board shown is after this move, so explain it from the position before.
            let (f0, m) = (u.get("fen").and_then(|x| x.as_str()).unwrap_or(fen), u.get("uci").and_then(|x| x.as_str()).unwrap_or(""));
            let p0 = parse(f0)?;
            if let Some(w) = u.get("why").filter(|w| w["headline"].is_string()) {
                // Reuse the verdict already on screen so the chat never contradicts it.
                t += &format!("\nLast move played by {}: {}\nReasons:\n", v.subj(p0.turn()), w["headline"].as_str().unwrap_or(""));
                for x in w["points"].as_array().into_iter().flatten() { t += &format!("- {}\n", x["text"].as_str().unwrap_or("")); }
                let line = strs(&w["line"]);
                t += &format!("What happens next with best play: {}\n", line.join(" "));
                refs.push((fen.into(), line));
            } else if let Ok(m) = mv(&p0, m) {
                let before = self.eval(f0, 14, 3)?;
                let reply = self.eval(&fen_of(&after(&p0, m)), 14, 1)?;
                let (class, _) = review::classify(&p0, m, &before, &reply[0], false, 0.0);
                let e = coach::explain_played(&p0, m, class, &before[0], Some(&reply[0]), v);
                t += &format!("\nLast move played: {} by {}. Verdict: {}\n", e.san, v.subj(p0.turn()), e.headline);
                bullets(&mut t, "Reasons:", &e.points);
                let line = pv_san(&p0, &before[0].pv, 8);
                t += &format!("Best line instead was: {}\n", line.join(" "));
                refs.push((f0.into(), line));
            }
        }
        if review::terminal(&p).is_some() { return Ok((t + "The game is over in this position.\n", refs)); }
        let lines = self.lines_or_eval(&a["lines"], fen, 14, 3)?;
        t += &format!("\nCurrent evaluation: {}.\nEngine's top moves for the side to move now:\n", coach::eval_words(&lines[0], v));
        for l in &lines {
            let sc = match l.mate { Some(m) => format!("mate {m}"), None => format!("{:+.1}", l.cp.unwrap_or(0) as f64 / 100.0) };
            let line = pv_san(&p, &l.pv, 8);
            t += &format!("- ({sc} for White) {}\n", numbered(&p, &line));
            refs.push((fen.into(), line));
        }
        if let Some(b) = coach::explain_best(&p, &lines[0], v) { bullets(&mut t, &format!("Why {} is best:", b.san), &b.points); }
        bullets(&mut t, "Current threats against the side to move:", &coach::threats(&p, v));
        bullets(&mut t, "Features of the position:", &coach::overview(&p, v));
        Ok((t, refs))
    }
}
