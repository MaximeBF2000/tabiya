//! Builds `resources/explorer.sqlite` data from PGN on stdin. See scripts/build_explorer.sh.
//! harvest players|masters <out.sqlite>   (run once per source; both write to the same file)
use rusqlite::{params, Connection};
use shakmaty::{san::San, zobrist::Zobrist64, Chess, EnPassantMode, Position};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::sync::{mpsc, Arc, Mutex};
use tabiya_core::{board::is_endgame, engine::Line, explorer::pack};

const PLIES: usize = 30;
type Counts = HashMap<(u64, u8), HashMap<u16, [u32; 3]>>;
/// metric sums per (rating bucket, metric): n, sum, sum of squares
type Base = HashMap<(u16, String), [f64; 3]>;

#[derive(Default)]
struct Game { we: i32, be: i32, res: u8, speed: u8, base: f64, opening: String, moves: String, std: bool }

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let masters = a[0] == "masters";
    let threads = std::thread::available_parallelism().map_or(6, |n| n.get().saturating_sub(3).max(2));
    let (tx, rx) = mpsc::sync_channel::<Vec<Game>>(64);
    let rx = Arc::new(Mutex::new(rx));
    let hs: Vec<_> = (0..threads).map(|_| { let rx = rx.clone(); std::thread::spawn(move || {
        let (mut c, mut b, mut n) = (Counts::default(), Base::default(), 0u64);
        loop { let Ok(v) = rx.lock().unwrap().recv() else { break }; for g in &v { n += game(g, masters, &mut c, &mut b) as u64; } prune(&mut c, masters); }
        (c, b, n)
    }) }).collect();
    let (mut g, mut batch) = (Game { std: true, ..Default::default() }, vec![]);
    let mut r = BufReader::with_capacity(1 << 20, std::io::stdin().lock());
    let mut buf = vec![];
    loop {
        buf.clear();
        if r.read_until(b'\n', &mut buf).unwrap_or(0) == 0 { break; }
        let l = String::from_utf8_lossy(&buf); let l = l.trim_end();
        if let Some(h) = l.strip_prefix('[') {
            if !g.moves.is_empty() { batch.push(std::mem::replace(&mut g, Game { std: true, ..Default::default() })); if batch.len() == 500 { tx.send(std::mem::take(&mut batch)).unwrap(); } }
            let Some((k, v)) = h.split_once(" \"") else { continue }; let v = v.trim_end_matches("\"]");
            match k {
                "WhiteElo" => g.we = v.parse().unwrap_or(0), "BlackElo" => g.be = v.parse().unwrap_or(0),
                "Result" => g.res = match v { "1-0" => 0, "1/2-1/2" => 1, "0-1" => 2, _ => 9 },
                "Event" => g.speed = if v.contains("UltraBullet") { 0 } else if v.contains("Bullet") { 1 } else if v.contains("Blitz") { 2 } else { 3 },
                "TimeControl" => g.base = v.split('+').next().and_then(|x| x.parse().ok()).unwrap_or(0.0),
                "Opening" => g.opening = v.split(':').next().unwrap_or("").to_string(),
                "Variant" => g.std = v == "Standard", "FEN" => g.std = false, _ => {}
            }
        } else if !l.is_empty() { if !g.moves.is_empty() { g.moves.push(' '); } g.moves.push_str(l); }
    }
    if !g.moves.is_empty() { batch.push(g); }
    tx.send(batch).unwrap(); drop(tx);
    let (mut c, mut b, mut n) = (Counts::default(), Base::default(), 0);
    for h in hs { let (c1, b1, n1) = h.join().unwrap(); n += n1;
        for (k, m) in c1 { let t = c.entry(k).or_default(); for (mv, x) in m { let y = t.entry(mv).or_default(); for i in 0..3 { y[i] += x[i]; } } }
        for (k, x) in b1 { let y = b.entry(k).or_default(); for i in 0..3 { y[i] += x[i]; } } }
    let mut db = Connection::open(&a[1]).unwrap();
    db.execute_batch("CREATE TABLE IF NOT EXISTS pos(h INTEGER, band INT, m BLOB, PRIMARY KEY(h,band)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS peer(elo INT, metric TEXT, n REAL, mean REAL, sd REAL, PRIMARY KEY(elo,metric)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS info(k TEXT PRIMARY KEY, v TEXT);").unwrap();
    let t = db.transaction().unwrap();
    let (mut kept, min) = (0, if masters { 3 } else { 12 });
    { let mut q = t.prepare("INSERT OR REPLACE INTO pos VALUES(?,?,?)").unwrap();
      for ((h, band), m) in c {
        let total: u32 = m.values().flatten().sum(); if total < min { continue; }
        let mut v: Vec<(u16, [u32; 3])> = m.into_iter().filter(|(_, x)| { let s: u32 = x.iter().sum(); s >= if masters { 1 } else { 3 } && s * 400 >= total }).collect();
        v.sort_by_key(|x| std::cmp::Reverse(x.1.iter().sum::<u32>())); v.truncate(12);
        if v.is_empty() { continue; } kept += 1;
        q.execute(params![h as i64, band, pack(&v)]).unwrap();
      }
      let mut q = t.prepare("INSERT OR REPLACE INTO peer VALUES(?,?,?,?,?)").unwrap();
      for ((e, k), [n, s, ss]) in b { if n < 60.0 { continue; } let m = s / n; q.execute(params![e, k, n, m, (ss / n - m * m).max(0.0).sqrt()]).unwrap(); }
      t.execute("INSERT OR REPLACE INTO info VALUES(?,?)", params![a[0], n.to_string()]).unwrap(); }
    t.commit().unwrap();
    println!("{n} games, {kept} positions kept");
}

/// Drops one-off positions now and then so memory stays bounded.
fn prune(c: &mut Counts, masters: bool) { if c.len() > if masters { 9_000_000 } else { 2_500_000 } { c.retain(|_, m| m.values().flatten().sum::<u32>() > 1); } }

fn game(g: &Game, masters: bool, c: &mut Counts, b: &mut Base) -> bool {
    if !g.std || g.res > 2 { return false; }
    let band = if masters { if g.we.min(g.be) < 2200 { return false; } 9 } else {
        if g.speed < 2 || g.we == 0 || g.be == 0 || (g.we - g.be).abs() > 300 { return false; }
        match (g.we + g.be) / 2 { ..1000 => 0, 1000..1300 => 1, 1300..1600 => 2, 1600..1900 => 3, 1900..2200 => 4, _ => 5 }
    };
    let evals = !masters && g.moves.contains("[%eval");
    let mut p = Chess::default();
    let (mut ply, mut end_ply) = (0usize, usize::MAX);
    let mut ev: Vec<f64> = vec![]; let mut clk: Vec<f64> = vec![]; let mut legal: Vec<bool> = vec![];
    let mut it = g.moves.as_bytes(); let mut depth = 0;
    while !it.is_empty() {
        let e = it.iter().position(|x| *x == b' ').unwrap_or(it.len());
        let t = &it[..e]; it = &it[(e + 1).min(it.len())..];
        if t.is_empty() { continue; }
        if t[0] == b'{' { if t.last() != Some(&b'}') { depth = 1; } continue; }
        if t[0] == b'(' { return ply > 0; } // variations: skip the rare annotated game
        if depth == 1 {
            let s = std::str::from_utf8(t).unwrap_or("");
            if evals { if let Some(v) = s.strip_suffix(']') {
                if let Some(m) = v.strip_prefix('#') { ev.push(Line { depth: 1, cp: None, mate: m.parse().ok(), pv: vec![] }.win_for(true)); }
                else if v.contains(':') { let mut x = 0.0; for q in v.split(':') { x = x * 60.0 + q.parse::<f64>().unwrap_or(0.0); } clk.push(x); }
                else if let Ok(x) = v.parse::<f64>() { ev.push(Line { depth: 1, cp: Some((x * 100.0) as i32), mate: None, pv: vec![] }.win_for(true)); }
            } }
            if t.last() == Some(&b'}') { depth = 0; }
            continue;
        }
        if t[0].is_ascii_digit() { continue; }
        if t[0] == b'*' { break; }
        let mut n = t.len(); while n > 0 && matches!(t[n - 1], b'!' | b'?') { n -= 1; }
        let Some(m) = San::from_ascii(&t[..n]).ok().and_then(|s| s.to_move(&p).ok()) else { return ply > 0 };
        if ply < PLIES {
            let h: Zobrist64 = p.zobrist_hash(EnPassantMode::Legal);
            c.entry((h.0, band)).or_default().entry(tabiya_core::explorer::code(m)).or_default()[g.res as usize] += 1;
        } else if !evals { break; }
        if evals { legal.push(p.legal_moves().len() > 1); }
        p.play_unchecked(m); ply += 1;
        if evals && end_ply == usize::MAX && is_endgame(p.board()) { end_ply = ply; }
    }
    if !evals || ply < 16 || ev.len() + 1 < ply { return true; }
    // Same definitions as `tutor.rs`, so players are compared like for like.
    let mut wins = vec![52.0]; wins.extend(&ev);
    for white in [true, false] {
        let elo = if white { g.we } else { g.be };
        let bucket = ((elo + 50) / 100 * 100).clamp(500, 2700) as u16;
        let score = match (g.res, white) { (1, _) => 0.5, (0, true) | (2, false) => 1.0, _ => 0.0 };
        for (k, v) in tabiya_core::tutor::metrics(&wins, &legal, &clk, g.base, white, end_ply, score) {
            let y = b.entry((bucket, k.into())).or_default(); y[0] += 1.0; y[1] += v; y[2] += v * v;
            if k == "opening" && !g.opening.is_empty() {
                let o = format!("{}|{}", if white { "w" } else { "b" }, g.opening);
                // Openings use wider buckets: 200 points.
                let wide = (elo / 200 * 200).clamp(600, 2400) as u16 + 1;
                for (kk, vv) in [("acc", v), ("score", score)] { let y = b.entry((wide, format!("{kk}|{o}"))).or_default(); y[0] += 1.0; y[1] += vv; y[2] += vv * vv; }
            }
        }
    }
    true
}
