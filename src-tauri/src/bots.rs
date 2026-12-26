//! Human-like opponents: the Maia networks supply the habits of real players at a rating, Stockfish says how
//! much each move costs, and level and style decide how much either one counts.
use crate::board::*;
use crate::engine::{Engine, Go, Line};
use crate::maia::Maia;
use serde::{Deserialize, Serialize};
use shakmaty::{san::San, Chess, Color, Move, Position, Role};

#[derive(Clone, Debug, Deserialize)]
pub struct Bot {
    pub elo: f64,
    #[serde(default)]
    pub style: String,
    /// Opening lines in SAN ("1. e4 e5 2. f4") this bot likes to steer into.
    #[serde(default)]
    pub book: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Choice {
    pub uci: String,
    pub san: String,
    pub book: bool,
    pub line: Option<Line>,
}

/// Piecewise-linear lookup over rating anchors.
fn lerp(x: f64, t: &[(f64, f64)]) -> f64 {
    if x <= t[0].0 { return t[0].1; }
    for w in t.windows(2) {
        if x <= w[1].0 { return w[0].1 + (w[1].1 - w[0].1) * (x - w[0].0) / (w[1].0 - w[0].0); }
    }
    t[t.len() - 1].1
}

/// How a level plays. `maia` is the network's rating, `temp` flattens or sharpens its habits, and `care` is how
/// strongly the player avoids moves that a search of `depth` shows to be bad.
#[derive(Clone, Debug)]
pub struct Skill { pub maia: f64, pub temp: f64, pub care: f64, pub depth: u32, pub multipv: u32, pub style: f64 }

/// Settings per rating, on the Chess.com rapid scale. Fitted with examples/strength.rs so that each level goes wrong
/// as often, and as badly, as real players of that rating (human error rates come from Lichess games, ratings converted
/// with ChessGoals' July 2026 comparison).
const LEVELS: &[(f64, [f64; 5])] = &[
    // rating   maia   temp  care  depth  lines
    (300., [1100., 1.25, 0.000, 4., 40.]),
    (500., [1100., 1.12, 0.000, 4., 40.]),
    (700., [1100., 1.03, 0.000, 4., 40.]),
    (900., [1200., 1.00, 0.004, 5., 40.]),
    (1100., [1500., 0.95, 0.010, 6., 40.]),
    (1400., [1800., 0.88, 0.030, 6., 40.]),
    (1700., [1900., 0.85, 0.055, 7., 30.]),
    (2000., [1900., 0.85, 0.085, 8., 16.]),
    (2200., [1900., 0.85, 0.140, 9., 12.]),
    (2500., [1900., 0.90, 0.380, 10., 8.]),
    (2800., [1900., 1.10, 0.900, 12., 5.]),
    (3000., [1900., 1.40, 3.000, 15., 3.]),
    (3200., [1900., 1.50, 9.000, 22., 1.]),
];

pub fn skill(elo: f64) -> Skill {
    let at = |i: usize| lerp(elo, &LEVELS.iter().map(|l| (l.0, l.1[i])).collect::<Vec<_>>());
    Skill { maia: at(0), temp: at(1), care: at(2), depth: at(3).round() as u32, multipv: at(4).round() as u32, style: lerp(elo, &[(300., 0.25), (900., 0.6), (2000., 0.6), (2800., 0.0)]) }
}

fn gumbel() -> f64 { -(-(rand::random::<f64>().clamp(1e-9, 1.0 - 1e-9)).ln()).ln() }

fn book_move(p: &Chess, played: &[Move], bot: &Bot) -> Option<Move> {
    let max_ply = lerp(bot.elo, &[(250., 3.), (800., 6.), (1400., 10.), (2000., 18.)]) as usize;
    if played.len() >= max_ply { return None; }
    let mut options = vec![];
    for line in &bot.book {
        let mut q = Chess::default();
        let mut n = 0;
        for tok in line.split_whitespace().filter(|t| !t.ends_with('.')) {
            let Some(m) = tok.parse::<San>().ok().and_then(|s| s.to_move(&q).ok()) else { break };
            if n == played.len() { if q == *p { options.push(m); } break; }
            if m != played[n] { break; }
            q.play_unchecked(m);
            n += 1;
        }
    }
    (!options.is_empty()).then(|| options[rand::random_range(0..options.len())])
}

/// How much a style likes a move, roughly -1..1.
fn taste(style: &str, p: &Chess, m: Move) -> f64 {
    let us = p.turn();
    let q = after(p, m);
    let b = p.board();
    let (from, to) = (m.from().unwrap(), dest(m));
    let ek = b.king_of(!us).unwrap();
    let ok = b.king_of(us).unwrap();
    let fwd = |s: shakmaty::Square| if us.is_white() { s.rank().to_u32() as i32 } else { 7 - s.rank().to_u32() as i32 };
    let check = q.is_check();
    let cap = m.is_capture();
    let s = see(p, m);
    let even_trade = cap && s.abs() < 100 && m.capture().is_some_and(|c| c != Role::Pawn && val(c) == val(m.role()));
    let sac = s <= -100;
    let nearer = (from.distance(ek) as f64 - to.distance(ek) as f64) / 7.0;
    let storm = m.role() == Role::Pawn && to.file().distance(ek.file()) <= 2 && fwd(to) >= 3 && ok.file().distance(ek.file()) > 1;
    let early = b.occupied().count() > 26;
    let develops = early && matches!(m.role(), Role::Knight | Role::Bishop) && fwd(from) == 0;
    let castle = m.is_castle();
    let threat = !check && flip(&q).is_some_and(|f| winning_captures(&f).first().is_some_and(|x| x.1 >= 200));
    let b2f = |x: bool, v: f64| if x { v } else { 0.0 };
    match style {
        "attacker" => nearer * 0.9 + b2f(check, 0.6) + b2f(storm, 0.6) + b2f(sac, 0.3) + b2f(threat, 0.4) - b2f(even_trade, 0.6) + b2f(develops, 0.3),
        "gambiteer" => nearer * 0.6 + b2f(check, 0.4) + b2f(sac, 0.9) + b2f(develops, 0.7) + b2f(threat, 0.4) - b2f(even_trade, 0.5) - b2f(cap && m.capture() == Some(Role::Pawn), 0.2),
        "trickster" => b2f(check, 0.4) + b2f(threat, 0.8) + b2f(early && m.role() == Role::Queen, 0.2) + b2f(m.role() == Role::Knight, 0.3),
        "positional" => b2f(develops, 0.5) + b2f(castle, 0.8) + b2f(m.role() == Role::Pawn && !storm && (2..=4).contains(&to.file().to_u32()), 0.3) - b2f(early && m.role() == Role::Queen, 0.5) - b2f(sac, 0.7) - b2f(check, 0.1) + b2f(m.role() == Role::Rook && (b.by_color(us) & b.pawns() & shakmaty::Bitboard::from_file(to.file())).is_empty(), 0.5),
        "defender" => b2f(castle, 1.0) + b2f(to.distance(ok) <= 2 && !cap, 0.4) - b2f(storm || (m.role() == Role::Pawn && from.distance(ok) <= 1), 0.5) - b2f(sac, 0.9) + b2f(even_trade, 0.2) - nearer * 0.3,
        "grinder" => b2f(even_trade, 1.0) + b2f(even_trade && m.role() == Role::Queen, 0.6) - b2f(sac, 0.8) + b2f(m.role() == Role::King && is_endgame(b), 0.4) + b2f(m.role() == Role::Pawn && is_endgame(b), 0.4),
        "greedy" => b2f(cap && s > -100, 0.9) + b2f(threat, 0.3) - b2f(sac, 0.7),
        _ => 0.0,
    }
}

pub fn choose(engine: &Engine, maia: &Maia, start_fen: &str, moves: &[String], bot: &Bot) -> Result<Option<Choice>, String> {
    choose_with(engine, maia, start_fen, moves, bot, &skill(bot.elo))
}

pub fn choose_with(engine: &Engine, maia: &Maia, start_fen: &str, moves: &[String], bot: &Bot, sk: &Skill) -> Result<Option<Choice>, String> {
    let mut hist = vec![parse(start_fen)?];
    let mut played = vec![];
    for u in moves {
        let p = hist.last().unwrap();
        let m = mv(p, u)?;
        let q = after(p, m);
        played.push(m);
        hist.push(q);
    }
    let p = hist.last().unwrap();
    let pack = |m: Move, book: bool, line: Option<Line>| Choice { uci: uci(m), san: san(p, m), book, line };
    let legal = p.legal_moves();
    if legal.is_empty() { return Err("The game is over".into()); }
    if start_fen == START {
        if let Some(m) = book_move(p, &played, bot) { return Ok(Some(pack(m, true, None))); }
    }
    let token = engine.begin();
    if legal.len() == 1 { return Ok(Some(pack(legal[0], false, None))); }
    let go = Go { fen: start_fen.into(), moves: moves.to_vec(), depth: Some(sk.depth), movetime: Some(2500), nodes: None, multipv: sk.multipv.min(legal.len() as u32) };
    let Some(lines) = engine.search(token, &go, &mut |_, _| {})? else { return Ok(None) };
    if lines.is_empty() { return Ok(Some(pack(legal[rand::random_range(0..legal.len())], false, None))); }
    if sk.multipv == 1 { return Ok(Some(pack(mv(p, &lines[0].pv[0])?, false, Some(lines[0].clone())))); }

    let white = p.turn() == Color::White;
    // Win chance alone barely moves once a game is lost or won, so material keeps counting there too.
    let worth = |l: &Line| l.win_for(white) + (l.score() * if white { 1 } else { -1 }).clamp(-2500, 2500) as f64 / 100.0 * 2.0;
    let best = lines.iter().map(worth).fold(f64::MIN, f64::max);
    let worst = lines.iter().map(|l| best - worth(l)).fold(0.0, f64::max);
    let before: Vec<String> = hist[..hist.len() - 1].iter().map(epd_of).collect();
    let fine = lines.iter().map(|l| l.win_for(white)).fold(0.0, f64::max) > 45.0;
    let mut pick: Option<(f64, Move, Option<&Line>)> = None;
    for (m, habit) in maia.policy(&hist, sk.maia)? {
        let u = uci(m);
        let l = lines.iter().find(|l| l.pv[0] == u);
        let loss = l.map_or(worst, |l| best - worth(l)).min(60.0);
        let mut v = habit / sk.temp - sk.care * loss + sk.style * taste(&bot.style, p, m) + gumbel();
        // Nobody who stands well shuffles back and forth.
        if fine && before.contains(&epd_of(&after(p, m))) { v -= 2.5; }
        if bot.elo > 600.0 && after(p, m).is_checkmate() { v += 4.0; }
        if pick.is_none_or(|b| v > b.0) { pick = Some((v, m, l)); }
    }
    let (_, m, l) = pick.unwrap();
    Ok(Some(pack(m, false, l.cloned())))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn maia() -> Maia { Maia::new(crate::setup::dev_assets().join("maia")) }
    fn at(fen: &str, elo: f64) -> Vec<(String, f64)> {
        let mut v: Vec<_> = maia().policy(&[parse(fen).unwrap()], elo).unwrap().into_iter().map(|(m, l)| (uci(m), l.exp())).collect();
        v.sort_by(|a, b| b.1.total_cmp(&a.1)); v
    }
    #[test]
    fn networks_know_how_people_play() {
        if !crate::setup::dev_assets().join("maia").exists() { eprintln!("SKIPPED: open the app once, or set TABIYA_ASSETS"); return; }
        let v = at(START, 1500.0);
        assert_eq!(v.len(), 20);
        assert!((v.iter().map(|x| x.1).sum::<f64>() - 1.0).abs() < 1e-3);
        assert!(["e2e4", "d2d4"].contains(&v[0].0.as_str()), "{v:?}");
        // Castling is by far the most natural move here, for either side.
        let c = at("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 1 5", 1500.0);
        assert!(c.iter().any(|x| x.0 == "e1g1" && x.1 > 0.1), "{c:?}");
        // A free queen gets taken.
        assert_eq!(at("rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3", 1300.0)[0].0, "f3h4");
    }
    #[test]
    fn levels_rise_smoothly() {
        let v: Vec<Skill> = (3..=32).map(|i| skill(i as f64 * 100.0)).collect();
        assert!(v.windows(2).all(|w| w[1].care >= w[0].care && w[1].depth >= w[0].depth && w[1].multipv <= w[0].multipv));
        assert_eq!(skill(3200.0).multipv, 1);
    }
}
