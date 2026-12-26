//! Measures play against real people: how often, and how badly, a player goes wrong.
//! Uses the files the installed app downloaded, or those in TABIYA_ASSETS.
//! strength sample <Rapid|Blitz> <games per 100 points> < games.pgn > humans.txt
//! strength match  humans.txt            how often each Maia net predicts the human move
//! strength human  humans.txt [games]    error rates of real players by rating
//! strength bots   <games> <elo:style>.. the same error rates for the bots, playing themselves
//! strength duel   <games> <elo:style> <elo:style> ..  pairs of bots against each other
use shakmaty::{san::San, Chess, Position};
use std::collections::BTreeMap;
use std::io::BufRead;
use std::sync::{atomic::{AtomicUsize, Ordering}, Mutex};
use tabiya_core::{board::*, bots::{self, Bot}, engine::{Engine, Go, Pool}, maia::Maia, review::accuracy};

fn sf() -> std::path::PathBuf { tabiya_core::setup::dev_assets().join("stockfish-19") }
fn nets() -> std::path::PathBuf { tabiya_core::setup::dev_assets().join("maia") }
fn threads() -> usize { std::env::var("THREADS").ok().and_then(|t| t.parse().ok()).unwrap_or(12) }

/// Runs `f` over 0..n on several threads and collects the results.
fn par<T: Send>(n: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let (next, out) = (AtomicUsize::new(0), Mutex::new(vec![]));
    std::thread::scope(|s| for _ in 0..threads() { s.spawn(|| loop {
        let i = next.fetch_add(1, Ordering::SeqCst); if i >= n { break; }
        let r = f(i); out.lock().unwrap().push(r);
    }); });
    out.into_inner().unwrap()
}

/// moves counted, accuracy sum, lost win chance, slips over 10 / 20 / 30 points, positions already decided
#[derive(Default, Clone, Copy)]
struct M { n: f64, acc: f64, loss: f64, s: [f64; 3], games: f64, all: [f64; 2], gift: [f64; 2] }
impl M {
    fn add(&mut self, o: &M) { self.n += o.n; self.acc += o.acc; self.loss += o.loss; self.games += o.games; for i in 0..3 { self.s[i] += o.s[i]; } for i in 0..2 { self.all[i] += o.all[i]; self.gift[i] += o.gift[i]; } }
    fn show(&self) -> String { let p = |x: f64| x / self.n * 100.0; format!("games {:>4}  moves {:>6}  accuracy {:>5.1}  loss {:>5.2}  per 100 moves: 10+ {:>5.2}  20+ {:>5.2}  30+ {:>5.2}  gifts: level {:>4.1} losing {:>4.1}", self.games, self.n, self.acc / self.n, self.loss / self.n, p(self.s[0]), p(self.s[1]), p(self.s[2]), self.gift[0] / self.all[0].max(1.0) * 100.0, self.gift[1] / self.all[1].max(1.0) * 100.0) }
}
/// Only positions still in play count, so quick resignations and long mop-ups do not distort the picture.
fn measure(pool: &Pool, moves: &[String]) -> [M; 2] {
    let mut p = Chess::default();
    let mut out = [M { games: 1.0, ..M::default() }; 2];
    // Win chance and pawns for White.
    let eval = |p: &Chess| -> (f64, f64) {
        if p.is_checkmate() { return if p.turn().is_white() { (0.0, -15.0) } else { (100.0, 15.0) }; }
        if p.legal_moves().is_empty() || p.is_insufficient_material() { return (50.0, 0.0); }
        pool.eval(&Go { fen: fen_of(p), depth: Some(10), multipv: 1, ..Default::default() }).unwrap().first().map_or((50.0, 0.0), |l| (l.win_for(true), l.score().clamp(-1500, 1500) as f64 / 100.0))
    };
    let (mut w, mut c) = (50.0, 0.0);
    for (i, u) in moves.iter().enumerate().take(120) {
        let many = p.legal_moves().len() > 1;
        let Ok(m) = mv(&p, u) else { break }; p.play_unchecked(m);
        if i < 7 { continue; }
        let (v, d) = eval(&p);
        // Gifts: moves that give away three pawns or more, in level games and in games already lost.
        if i >= 8 && many { let (was, now) = if i % 2 == 0 { (c, d) } else { (-c, -d) }; let k = if was < -3.0 { 1 } else if was < 3.0 { 0 } else { 9 };
            if k < 2 && was > -12.0 { out[i % 2].all[k] += 1.0; if was - now >= 3.0 { out[i % 2].gift[k] += 1.0; } } }
        if i >= 8 && many && w > 10.0 && w < 90.0 {
            let loss = (if i % 2 == 0 { w - v } else { v - w }).max(0.0);
            let t = &mut out[i % 2]; t.n += 1.0; t.acc += accuracy(loss); t.loss += loss;
            for (k, x) in [10.0, 20.0, 30.0].iter().enumerate() { if loss >= *x { t.s[k] += 1.0; } }
        }
        w = v; c = d;
    }
    out
}

struct Rec { we: i32, be: i32, moves: Vec<String> }
fn load(f: &str) -> Vec<Rec> {
    std::fs::read_to_string(f).unwrap().lines().map(|l| { let mut t = l.split(' '); Rec { we: t.next().unwrap().parse().unwrap(), be: t.next().unwrap().parse().unwrap(), moves: t.map(String::from).collect() } }).collect()
}
/// `1400:attacker`, or raw settings `maia,temp,care,depth` while tuning.
fn spec(s: &str) -> Bot { if s.contains(',') { return Bot { elo: 1400.0, style: format!("raw {s}"), book: vec![] }; } let (e, st) = s.split_once(':').unwrap_or((s, "balanced")); Bot { elo: e.parse().unwrap(), style: st.into(), book: vec![] } }

/// Result for White, and the moves.
fn play(e: &[Engine; 2], maia: &Maia, judge: &Pool, w: &Bot, b: &Bot) -> (f64, Vec<String>) {
    let (mut p, mut l) = (Chess::default(), vec![]);
    let mut seen: BTreeMap<String, u8> = Default::default();
    let r = loop {
        if p.is_checkmate() { break if p.turn().is_white() { 0.0 } else { 1.0 }; }
        let c = seen.entry(epd_of(&p)).or_default(); *c += 1;
        if *c >= 3 || p.legal_moves().is_empty() || p.is_insufficient_material() || p.halfmoves() >= 100 || l.len() >= 300 { break 0.5; }
        let s = p.turn().is_white();
        let bot = if s { w } else { b };
        let e = &e[!s as usize];
        let u = if let Some(r) = bot.style.strip_prefix("raw ") {
            let v: Vec<f64> = r.split(',').map(|x| x.parse().unwrap()).collect();
            bots::choose_with(e, maia, START, &l, bot, &bots::Skill { maia: v[0], temp: v[1], care: v[2], depth: v[3] as u32, multipv: v.get(4).map_or(40, |x| *x as u32), style: 0.0 })
        } else { bots::choose(e, maia, START, &l, bot) }.unwrap().unwrap().uci;
        p.play_unchecked(mv(&p, &u).unwrap()); l.push(u);
    };
    let _ = judge;
    (r, l)
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    match a[0].as_str() {
        "sample" => {
            let (speed, per): (&str, usize) = (&a[1], a[2].parse().unwrap());
            let mut have: BTreeMap<i32, usize> = Default::default();
            let (mut we, mut be, mut ok) = (0, 0, false);
            for l in std::io::stdin().lock().split(b'\n') {
                let l = l.unwrap(); let l = String::from_utf8_lossy(&l);
                if let Some(h) = l.strip_prefix('[') {
                    let Some((k, v)) = h.split_once(" \"") else { continue }; let v = v.trim_end_matches("\"]");
                    match k { "Event" => ok = v.contains(speed), "WhiteElo" => we = v.parse().unwrap_or(0), "BlackElo" => be = v.parse().unwrap_or(0), "FEN" => ok = false, _ => {} }
                } else if ok && l.starts_with("1.") && (we - be as i32).abs() <= 60 {
                    let c = have.entry((we + be) / 200 * 100).or_default(); if *c >= per { continue; }
                    let (mut p, mut out, mut deep) = (Chess::default(), vec![], false);
                    for t in l.split(' ') {
                        if t.starts_with('{') { deep = true; }
                        if deep { if t.ends_with('}') { deep = false; } continue; }
                        if t.starts_with(|c: char| c.is_ascii_digit()) { continue; }
                        let Some(m) = t.trim_end_matches(['!', '?']).parse::<San>().ok().and_then(|s| s.to_move(&p).ok()) else { break };
                        out.push(uci(m)); p.play_unchecked(m);
                    }
                    if out.len() >= 24 { *c += 1; println!("{we} {be} {}", out.join(" ")); }
                }
            }
        }
        "match" => {
            let g = load(&a[1]); let maia = Maia::new(nets());
            let r = par(g.len(), |i| {
                let r = &g[i]; let mut h = vec![Chess::default()]; let mut o = vec![];
                for (k, u) in r.moves.iter().enumerate().take(80) {
                    let m = mv(h.last().unwrap(), u).unwrap();
                    if k >= 10 && k % 4 < 2 { let e = if k % 2 == 0 { r.we } else { r.be };
                        for n in [1100.0, 1500.0, 1900.0] { let p = maia.policy(&h, n).unwrap(); let b = p.iter().max_by(|x, y| x.1.total_cmp(&y.1)).unwrap().0; let q = p.iter().find(|x| x.0 == m).unwrap().1; o.push((e / 200 * 200, n as i32, (b == m) as u8 as f64, q)); } }
                    let q = after(h.last().unwrap(), m); h.push(q);
                }
                o
            });
            let mut t: BTreeMap<(i32, i32), [f64; 3]> = Default::default();
            for (e, n, hit, q) in r.into_iter().flatten() { let x = t.entry((e, n)).or_default(); x[0] += 1.0; x[1] += hit; x[2] += q; }
            for ((e, n), x) in t { println!("players {e}  net {n}: {:>5.1}% predicted, log-likelihood {:.3}  ({} moves)", x[1] / x[0] * 100.0, x[2] / x[0], x[0]); }
        }
        "human" => {
            let g = load(&a[1]); let cap: usize = a.get(2).map_or(9999, |x| x.parse().unwrap());
            let mut by: BTreeMap<i32, Vec<&Rec>> = Default::default();
            for r in &g { let v = by.entry((r.we + r.be) / 200 * 100).or_default(); if v.len() < cap { v.push(r); } }
            let all: Vec<(i32, &Rec)> = by.iter().flat_map(|(k, v)| v.iter().map(|r| (*k, *r))).collect();
            let pool = Pool::new(sf(), threads());
            let mut t: BTreeMap<i32, M> = Default::default();
            for (k, m) in par(all.len(), |i| (all[i].0, measure(&pool, &all[i].1.moves))) { for x in m { t.entry(k).or_default().add(&x); } }
            for (k, m) in t { println!("{:>5}  {}", k + 50, m.show()); }
        }
        // How often a move is one that almost nobody at that level would play. Reads "<label> <moves..>" lines.
        "odd" => {
            let maia = Maia::new(nets());
            let g: Vec<(String, f64, Vec<String>)> = std::fs::read_to_string(&a[1]).unwrap().lines().map(|l| { let mut t = l.split(' '); (t.next().unwrap().into(), t.next().unwrap().parse().unwrap(), t.map(String::from).collect()) }).collect();
            let r = par(g.len(), |i| { let mut h = vec![Chess::default()]; let mut o = [0.0; 3];
                for (k, u) in g[i].2.iter().enumerate().take(80) { let m = mv(h.last().unwrap(), u).unwrap();
                    if k >= 8 { let q = maia.policy(&h, g[i].1).unwrap().iter().find(|x| x.0 == m).unwrap().1.exp(); o[0] += 1.0; if q < 0.01 { o[1] += 1.0; } if q < 0.003 { o[2] += 1.0; } }
                    let q = after(h.last().unwrap(), m); h.push(q); } (g[i].0.clone(), o) });
            let mut t: BTreeMap<String, [f64; 3]> = Default::default();
            for (k, o) in r { let x = t.entry(k).or_default(); for i in 0..3 { x[i] += o[i]; } }
            for (k, x) in t { println!("{k:<22} moves {:>6}  under 1%: {:>5.2}%  under 0.3%: {:>5.2}%", x[0], x[1] / x[0] * 100.0, x[2] / x[0] * 100.0); }
        }
        "bots" | "duel" => {
            let n: usize = a[1].parse().unwrap(); let duel = a[0] == "duel";
            let specs: Vec<(Bot, Bot)> = if duel { a[2..].chunks(2).map(|c| (spec(&c[0]), spec(&c[1]))).collect() } else { a[2..].iter().map(|s| (spec(s), spec(s))).collect() };
            let maia = Maia::new(nets());
            let pool = Pool::new(sf(), threads());
            let slots: Mutex<Vec<[Engine; 2]>> = Mutex::new((0..threads()).map(|_| [Engine::new(sf(), 1, 16), Engine::new(sf(), 1, 16)]).collect());
            let r = par(n * specs.len(), |i| {
                let (k, sw) = (i % specs.len(), (i / specs.len()) % 2 == 1);
                let e = slots.lock().unwrap().pop().unwrap();
                let (x, y) = &specs[k]; let (w, b) = if sw { (y, x) } else { (x, y) };
                let (res, l) = play(&e, &maia, &pool, w, b);
                slots.lock().unwrap().push(e);
                if std::env::var("DUMP").is_ok() { eprintln!("{}", l.join(" ")); }
                let m = if duel { [M::default(); 2] } else { measure(&pool, &l) };
                (k, if sw { 1.0 - res } else { res }, (res == 0.5) as u8 as f64, l.len() as f64, m)
            });
            for (k, (x, y)) in specs.iter().enumerate() {
                let v: Vec<_> = r.iter().filter(|z| z.0 == k).collect(); let c = v.len() as f64;
                let (s, d, l) = (v.iter().map(|z| z.1).sum::<f64>() / c, v.iter().map(|z| z.2).sum::<f64>() / c, v.iter().map(|z| z.3).sum::<f64>() / c);
                if duel { let q = s.clamp(0.01, 0.99); println!("{:>5} {:<24} v {:>5} {:<24} score {:.1}%  gap {:+.0}  draws {:.0}%", x.elo, x.style, y.elo, y.style, s * 100.0, 400.0 * (q / (1.0 - q)).log10(), d * 100.0); }
                else { let mut m = M::default(); for z in &v { for q in &z.4 { m.add(q); } } println!("{:>5} {:<24} {}  draws {:.0}%  plies {:.0}", x.elo, x.style, m.show(), d * 100.0, l); }
            }
        }
        _ => panic!("unknown mode"),
    }
}
