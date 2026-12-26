//! Compares a player's games with real players of the same rating.
use crate::db::{family, to_lichess};
use crate::engine::Line;
use crate::explorer::Explorer;
use crate::review::accuracy;
use serde_json::{json, Value};
use std::collections::HashMap;

/// Per-game measurements for one side. `wins` holds White's winning chances before move 1 and after every
/// ply; `choice` says whether the mover had more than one legal move; `clk` is the clock after each ply.
pub fn metrics(wins: &[f64], choice: &[bool], clk: &[f64], base: f64, white: bool, end_ply: usize, score: f64) -> Vec<(&'static str, f64)> {
    let n = wins.len() - 1;
    let mine = |i: usize| (i % 2 == 0) == white;
    let w = |i: usize| if white { wins[i] } else { 100.0 - wins[i] };
    let loss = |i: usize| if mine(i) { (w(i) - w(i + 1)).max(0.0) } else { (w(i + 1) - w(i)).max(0.0) };
    let mean = |v: Vec<f64>| if v.is_empty() { None } else { Some(v.iter().sum::<f64>() / v.len() as f64) };
    let mut out = vec![];
    let acc = |from: usize, to: usize, min: usize| {
        let v: Vec<f64> = (from..to.min(n)).filter(|i| mine(*i) && choice.get(*i).copied().unwrap_or(true)).map(|i| accuracy(loss(i))).collect();
        if v.len() < min { None } else { mean(v) }
    };
    if let Some(v) = acc(0, n, 6) { out.push(("accuracy", v)); }
    if let Some(v) = acc(0, 20.min(end_ply), 5) { out.push(("opening", v)); }
    if let Some(v) = acc(20, end_ply, 5) { out.push(("middlegame", v)); }
    if end_ply < n { if let Some(v) = acc(end_ply.max(20), n, 5) { out.push(("endgame", v)); } }
    // Awareness: how often a serious slip by the opponent is punished at once.
    let chances: Vec<f64> = (0..n.saturating_sub(1)).filter(|i| !mine(*i) && loss(*i) >= 15.0).map(|i| if loss(i + 1) < 5.0 { 1.0 } else { 0.0 }).collect();
    if let Some(v) = mean(chances) { out.push(("awareness", v * 100.0)); }
    let mv = (0..n).filter(|i| mine(*i)).count().max(1) as f64;
    out.push(("blunders", (0..n).filter(|i| mine(*i) && loss(*i) >= 20.0).count() as f64 / mv * 40.0));
    let (hi, lo) = (0..=n).fold((0.0f64, 100.0f64), |(h, l), i| (h.max(w(i)), l.min(w(i))));
    if hi >= 80.0 { out.push(("conversion", score * 100.0)); }
    if lo <= 20.0 { out.push(("resourcefulness", score * 100.0)); }
    if base >= 60.0 && clk.len() >= n.min(20) {
        let first = if white { 0 } else { 1 };
        let c: Vec<f64> = clk.iter().skip(first).step_by(2).map(|x| (x / base).min(1.2)).collect();
        if c.len() >= 15 { out.push(("clock", c[14] * 100.0)); }
        let hurry: Vec<usize> = (0..n.min(clk.len())).filter(|i| mine(*i) && clk[*i] < base * 0.1).collect();
        if hurry.len() >= 5 { out.push(("pressure", hurry.iter().map(|i| accuracy(loss(*i))).sum::<f64>() / hurry.len() as f64)); }
    }
    out
}

pub struct Game { pub online: bool, pub source: String, pub white: bool, pub result: String, pub elo: Option<f64>, pub clocks: Vec<f64>, pub base: f64, pub review: Value, pub opening: Option<String> }

const ORDER: [&str; 10] = ["accuracy", "opening", "middlegame", "endgame", "awareness", "blunders", "conversion", "resourcefulness", "clock", "pressure"];

/// `elo` overrides the group to compare with; `fallback` is the in-app playing rating on the Lichess scale.
pub fn report(games: &[Game], ex: &Explorer, elo: Option<f64>, fallback: f64) -> Result<Value, String> {
    // Games against people are the fair comparison; bot games only stand in when there are too few.
    let online = games.iter().filter(|g| g.online).count() >= 5;
    let used: Vec<&Game> = games.iter().filter(|g| g.online == online).collect();
    let own: Vec<f64> = used.iter().filter(|g| g.online).filter_map(|g| g.elo.map(|e| to_lichess(&g.source, g.base, e))).collect();
    let guess = if own.is_empty() { fallback } else { own.iter().sum::<f64>() / own.len() as f64 };
    let level = elo.unwrap_or(guess).clamp(500.0, 2700.0);
    let mut acc: HashMap<&str, Vec<f64>> = HashMap::new();
    let mut ops: HashMap<(bool, String), Vec<(f64, f64)>> = HashMap::new();
    for g in &used {
        let Some(pl) = g.review["plies"].as_array().filter(|p| p.len() >= 16) else { continue };
        let win = |v: &Value| serde_json::from_value::<Line>(v.clone()).map(|l| l.win_for(true)).unwrap_or(50.0);
        let mut wins = vec![win(&g.review["start"])];
        wins.extend(pl.iter().map(|x| win(&x["eval"])));
        let choice: Vec<bool> = pl.iter().map(|x| x["class"] != "forced").collect();
        let end = pl.iter().position(|x| x["phase"] == "endgame").unwrap_or(usize::MAX);
        let score = match (g.result.as_str(), g.white) { ("1/2-1/2", _) => 0.5, ("1-0", true) | ("0-1", false) => 1.0, _ => 0.0 };
        for (k, v) in metrics(&wins, &choice, &g.clocks, g.base, g.white, end, score) {
            acc.entry(k).or_default().push(v);
            if k == "opening" { if let Some(o) = &g.opening { ops.entry((g.white, family(o).into())).or_default().push((v, score * 100.0)); } }
        }
    }
    let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len() as f64;
    let rows: Vec<Value> = ORDER.iter().filter_map(|k| {
        let v = acc.get(k)?;
        let (_, peer, sd) = ex.peer(level, k)?;
        let m = mean(v);
        // The rating whose typical player matches this number.
        let like = matches!(*k, "accuracy" | "opening" | "middlegame" | "endgame" | "blunders").then(|| (5..=26).map(|e| e as f64 * 100.0).filter_map(|e| ex.peer(e, k).map(|p| (e, (p.1 - m).abs()))).min_by(|a, b| a.1.total_cmp(&b.1)).map(|x| x.0)).flatten();
        Some(json!({"key": k, "mine": m, "peer": peer, "sd": sd, "n": v.len(), "like": like}))
    }).collect();
    let mut open: Vec<Value> = ops.into_iter().filter(|(_, v)| v.len() >= 3).map(|((white, name), v)| {
        let key = format!("{}|{}", if white { "w" } else { "b" }, name);
        let (a, s): (Vec<f64>, Vec<f64>) = v.into_iter().unzip();
        let (pa, ps) = (ex.peer(level, &format!("acc|{key}")), ex.peer(level, &format!("score|{key}")));
        json!({"white": white, "name": name, "n": a.len(), "acc": mean(&a), "score": mean(&s), "peerAcc": pa.map(|x| x.1), "peerSd": pa.map(|x| x.2), "peerScore": ps.map(|x| x.1 * 100.0)})
    }).collect();
    open.sort_by_key(|x| -x["n"].as_i64().unwrap_or(0));
    Ok(json!({"games": used.len(), "online": online, "level": level.round(), "guess": guess.round(), "peers": ex.count(), "converted": used.iter().any(|g| g.source == "chesscom"), "metrics": rows, "openings": open}))
}

#[cfg(test)]
mod tests {
    use super::metrics;
    #[test]
    fn measures_the_right_side() {
        // White blunders on move 11 (ply 20), Black punishes at once; White loses.
        let mut w = vec![50.0; 21];
        w.extend([20.0; 20]);
        let get = |white: bool, score: f64| -> std::collections::HashMap<_, _> { metrics(&w, &[true; 40], &[], 0.0, white, usize::MAX, score).into_iter().collect() };
        let (a, b) = (get(true, 0.0), get(false, 1.0));
        assert!(a["blunders"] > 0.0 && b["blunders"] == 0.0);
        assert!(a["accuracy"] < b["accuracy"] && a["opening"] > 99.0);
        assert_eq!(b["awareness"], 100.0);
        assert_eq!((a["resourcefulness"], b["conversion"]), (0.0, 100.0));
        assert!(!a.contains_key("awareness") && !a.contains_key("clock"));
    }
}
