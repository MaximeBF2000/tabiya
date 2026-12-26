//! Whole-game analysis: evaluates every position in parallel, then grades and explains each move.
use crate::board::*;
use crate::coach::{self, Explanation, Voice};
use crate::engine::{Go, Line, Pool};
use serde::Serialize;
use shakmaty::{Chess, Color, Position};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

#[derive(Serialize, Clone)]
pub struct Ply {
    pub san: String,
    pub uci: String,
    pub fen: String,
    pub class: &'static str,
    pub loss: f64,
    pub accuracy: f64,
    pub phase: &'static str,
    pub eval: Line,
    pub best: String,
    #[serde(rename = "bestSan")]
    pub best_san: String,
    /// True when one move clearly stood out, which makes the position a good exercise.
    pub sharp: bool,
    pub why: Explanation,
}

#[derive(Serialize)]
pub struct Review {
    pub plies: Vec<Ply>,
    pub start: Line,
    pub white: f64,
    pub black: f64,
}

pub fn terminal(p: &Chess) -> Option<Line> {
    if p.is_checkmate() { return Some(Line { depth: 99, cp: None, mate: Some(if p.turn().is_white() { -1 } else { 1 }), pv: vec![] }); }
    if p.legal_moves().is_empty() || p.is_insufficient_material() { return Some(Line { depth: 99, cp: Some(0), mate: None, pv: vec![] }); }
    None
}

/// Grade a move from win probabilities (mover's view, 0..100).
#[allow(clippy::too_many_arguments)]
pub fn classify(p: &Chess, m: shakmaty::Move, before: &[Line], after_line: &Line, in_book: bool, prev_loss: f64) -> (&'static str, f64) {
    let white = p.turn().is_white();
    let is_best = before[0].pv.first() == Some(&uci(m));
    let w0 = before[0].win_for(white);
    let w1 = after_line.win_for(white);
    let loss = if is_best { 0.0 } else { (w0 - w1).max(0.0) };
    if p.legal_moves().len() == 1 { return ("forced", 0.0); }
    if in_book && loss < 8.0 { return ("book", loss); }
    let second = before.get(1).map(|l| l.win_for(white));
    let own_mate = |l: &Line| l.mate.is_some_and(|x| (x > 0) == white);
    if loss < 2.0 {
        let gap = second.map_or(0.0, |s| w0 - s);
        let sac = see(p, m) <= -200 || {
            let q = after(p, m);
            !m.is_capture() && !q.is_check() && winning_captures(&q).first().is_some_and(|x| x.1 >= 300) && winning_captures(&flip(p).unwrap_or(p.clone())).first().is_none_or(|x| x.1 < 300)
        };
        if sac && w1 >= 50.0 && second.unwrap_or(0.0) < 97.0 && p.board().occupied().count() > 7 { return ("brilliant", loss); }
        let recapture = m.is_capture() && see(p, m) >= 100;
        if is_best && gap >= 15.0 && !recapture && w1 >= 40.0 { return ("great", loss); }
        return (if is_best { "best" } else { "excellent" }, loss);
    }
    // Letting a forced mate go while still crushing is only imprecise.
    if own_mate(&before[0]) && !own_mate(after_line) && loss < 10.0 { return ("inaccuracy", loss); }
    if prev_loss >= 10.0 && loss >= 10.0 && w1 >= 35.0 { return ("miss", loss); }
    (match loss { l if l < 5.0 => "good", l if l < 10.0 => "inaccuracy", l if l < 20.0 => "mistake", _ => "blunder" }, loss)
}

pub fn accuracy(loss: f64) -> f64 { (103.1668 * (-0.04354 * loss).exp() - 3.1669).clamp(0.0, 100.0) }

fn game_accuracy(v: &[f64]) -> f64 {
    if v.is_empty() { return 100.0; }
    let n = v.len() as f64;
    let mean = v.iter().sum::<f64>() / n;
    let harm = n / v.iter().map(|x| 1.0 / x.max(5.0)).sum::<f64>();
    (mean + harm) / 2.0
}

pub fn run(pool: &Pool, book: &HashMap<String, (String, String)>, start: &str, moves: &[String], depth: u32, hero: Option<Color>, progress: &(dyn Fn(usize, usize) + Sync)) -> Result<Review, String> {
    let mut positions = vec![parse(start)?];
    let mut played = vec![];
    for u in moves {
        let p = positions.last().unwrap();
        let m = mv(p, u)?;
        played.push(m);
        positions.push(after(p, m));
    }
    let total = positions.len();
    let evals: Mutex<Vec<Vec<Line>>> = Mutex::new(vec![vec![]; total]);
    let (next, done) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let err: Mutex<Option<String>> = Mutex::new(None);
    std::thread::scope(|s| {
        for _ in 0..pool.size.saturating_sub(1).max(1) {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::SeqCst);
                if i >= total || err.lock().unwrap().is_some() { break; }
                let p = &positions[i];
                let r = match terminal(p) {
                    Some(l) => Ok(vec![l]),
                    None => pool.eval(&Go { fen: fen_of(p), depth: Some(depth), nodes: Some(1_500_000), multipv: 2, ..Default::default() }),
                };
                match r {
                    Ok(v) => evals.lock().unwrap()[i] = v,
                    Err(e) => *err.lock().unwrap() = Some(e),
                }
                progress(done.fetch_add(1, Ordering::SeqCst) + 1, total);
            });
        }
    });
    if let Some(e) = err.into_inner().unwrap() { return Err(e); }
    let evals = evals.into_inner().unwrap();
    let v = Voice(hero, false);
    let mut plies: Vec<Ply> = vec![];
    let mut in_book = start == START;
    let mut prev_loss = 0.0;
    for (i, m) in played.iter().enumerate() {
        let p = &positions[i];
        let white = p.turn().is_white();
        in_book = in_book && book.contains_key(&epd_of(&positions[i + 1]));
        let (before, after_line) = (&evals[i], &evals[i + 1][0]);
        let (class, loss) = classify(p, *m, before, after_line, in_book, prev_loss);
        prev_loss = loss;
        let best = before[0].pv.first().cloned().unwrap_or_default();
        let gap = before.get(1).map_or(0.0, |l| before[0].win_for(white) - l.win_for(white));
        plies.push(Ply {
            san: san(p, *m), uci: moves[i].clone(), fen: fen_of(&positions[i + 1]), class, loss,
            accuracy: accuracy(loss),
            phase: if is_endgame(p.board()) { "endgame" } else if i < 20 { "opening" } else { "middlegame" },
            eval: after_line.clone(),
            best_san: mv(p, &best).map(|b| san(p, b)).unwrap_or_default(), best,
            sharp: gap >= 8.0,
            why: coach::explain_played(p, *m, class, &before[0], Some(after_line), v),
        });
    }
    let first_white = positions[0].turn().is_white();
    let side = |w: bool| game_accuracy(&plies.iter().enumerate().filter(|(i, x)| ((i % 2 == 0) == first_white) == w && x.class != "book" && x.class != "forced").map(|(_, x)| x.accuracy).collect::<Vec<_>>());
    Ok(Review { start: evals[0][0].clone(), white: side(true), black: side(false), plies })
}
