//! Opening statistics: what strong players, players at your level and you yourself play in a position.
use crate::board::*;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde_json::{json, Value};
use shakmaty::{zobrist::Zobrist64, Chess, EnPassantMode, Move, Position, Role};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

/// 16-bit move: from, to (king two squares when castling) and promotion.
pub fn code(m: Move) -> u16 {
    let r = match m.promotion() { Some(Role::Knight) => 1, Some(Role::Bishop) => 2, Some(Role::Rook) => 3, Some(Role::Queen) => 4, _ => 0 };
    m.from().map_or(0, |f| f as u16) | (dest(m) as u16) << 6 | r << 12
}
fn varint(o: &mut Vec<u8>, mut v: u32) { while v >= 128 { o.push(v as u8 | 128); v >>= 7; } o.push(v as u8); }
pub fn pack(v: &[(u16, [u32; 3])]) -> Vec<u8> {
    let mut o = vec![];
    for (m, r) in v { o.extend(m.to_le_bytes()); for x in r { varint(&mut o, *x); } }
    o
}
pub fn unpack(b: &[u8]) -> Vec<(u16, [u32; 3])> {
    let (mut i, mut out) = (0, vec![]);
    while i + 2 < b.len() {
        let m = u16::from_le_bytes([b[i], b[i + 1]]); i += 2;
        let mut r = [0u32; 3];
        for x in &mut r { let mut s = 0; while i < b.len() { let y = b[i]; i += 1; *x |= ((y & 127) as u32) << s; if y < 128 { break; } s += 7; } }
        out.push((m, r));
    }
    out
}
pub const BANDS: [&str; 6] = ["Under 1000", "1000–1300", "1300–1600", "1600–1900", "1900–2200", "Over 2200"];
pub fn band(elo: f64) -> usize { [1000.0, 1300.0, 1600.0, 1900.0, 2200.0].iter().filter(|x| elo >= **x).count() }

pub struct Explorer { db: Mutex<Connection> }
impl Explorer {
    pub fn open(p: &Path) -> Result<Self, String> {
        Connection::open_with_flags(p, OpenFlags::SQLITE_OPEN_READ_ONLY).map(|c| Explorer { db: Mutex::new(c) }).map_err(|e| format!("Opening explorer data missing: {e}"))
    }
    pub fn info(&self) -> Value {
        let c = self.db.lock().unwrap();
        let g = |k: &str| c.query_row("SELECT v FROM info WHERE k=?", [k], |r| r.get::<_, String>(0)).ok().and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
        json!({"masters": g("masters"), "players": g("players"), "bands": BANDS})
    }
    /// How many player results the baselines rest on.
    pub fn count(&self) -> i64 { self.db.lock().unwrap().query_row("SELECT CAST(sum(n) AS INT) FROM peer WHERE metric='accuracy'", [], |r| r.get(0)).unwrap_or(0) }
    pub fn at(&self, p: &Chess, band: usize) -> Result<Vec<(Move, [u32; 3])>, String> {
        let h: Zobrist64 = p.zobrist_hash(EnPassantMode::Legal);
        let b: Option<Vec<u8>> = self.db.lock().unwrap().prepare_cached("SELECT m FROM pos WHERE h=? AND band=?").and_then(|mut s| s.query_row(params![h.0 as i64, band as i64], |r| r.get(0)).optional()).map_err(|e| e.to_string())?;
        let legal: HashMap<u16, Move> = p.legal_moves().into_iter().map(|m| (code(m), m)).collect();
        Ok(unpack(&b.unwrap_or_default()).into_iter().filter_map(|(c, r)| legal.get(&c).map(|m| (*m, r))).collect())
    }
    /// (n, mean, sd) for players around `elo`, blending the two nearest rating buckets.
    pub fn peer(&self, elo: f64, metric: &str) -> Option<(f64, f64, f64)> {
        let c = self.db.lock().unwrap();
        let get = |e: i64| c.prepare_cached("SELECT n,mean,sd FROM peer WHERE elo=? AND metric=?").ok()?.query_row(params![e, metric], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok();
        if metric.contains('|') { return get(((elo as i64) / 200 * 200).clamp(600, 2400) + 1); }
        let lo = ((elo / 100.0).floor() * 100.0).clamp(500.0, 2700.0);
        let (a, b): (Option<(f64, f64, f64)>, Option<(f64, f64, f64)>) = (get(lo as i64), get(lo as i64 + 100));
        match (a, b) { (Some(a), Some(b)) => { let t = ((elo - lo) / 100.0).clamp(0.0, 1.0); Some((a.0 + b.0, a.1 + (b.1 - a.1) * t, a.2 + (b.2 - a.2) * t)) } (a, b) => a.or(b) }
    }
}

/// Adds up results for every move played from `target` in the given games.
pub fn mine(target: &Chess, games: &[(String, u8)]) -> Vec<(Move, [u32; 3])> {
    let want: Zobrist64 = target.zobrist_hash(EnPassantMode::Legal);
    let pieces = target.board().occupied().count();
    let mut out: HashMap<u16, [u32; 3]> = HashMap::new();
    for (moves, res) in games {
        let mut p = Chess::default();
        for u in moves.split(' ').take(60) {
            let Ok(m) = mv(&p, u) else { break };
            if p.board().occupied().count() < pieces { break; }
            if p.turn() == target.turn() && p.zobrist_hash::<Zobrist64>(EnPassantMode::Legal) == want { out.entry(code(m)).or_default()[*res as usize] += 1; break; }
            p.play_unchecked(m);
        }
    }
    let legal: HashMap<u16, Move> = target.legal_moves().into_iter().map(|m| (code(m), m)).collect();
    let mut v: Vec<_> = out.into_iter().filter_map(|(c, r)| legal.get(&c).map(|m| (*m, r))).collect();
    v.sort_by_key(|x| std::cmp::Reverse(x.1.iter().sum::<u32>()));
    v
}
