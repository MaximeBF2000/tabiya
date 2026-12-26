//! Turns engine output into verified, human-readable reasons.
//! Every statement here is derived from the board itself, never from a language model.
use crate::board::*;
use crate::engine::Line;
use serde::Serialize;
use shakmaty::{attacks, Bitboard, Board, Chess, Color, File, Move, Position, Rank, Role, Square};

#[derive(Clone, Debug, Serialize)]
pub struct Point {
    pub kind: &'static str,
    pub text: String,
    pub squares: Vec<String>,
    #[serde(skip)]
    pub weight: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub demo: Option<Demo>,
}

/// A short sequence the board can act out to prove a point.
#[derive(Clone, Debug, Serialize)]
pub struct Demo {
    pub label: &'static str,
    pub fen: String,
    pub moves: Vec<String>,
    /// Arrows drawn once `at` moves have been played.
    pub at: usize,
    pub marks: Vec<[String; 2]>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Explanation {
    pub san: String,
    pub uci: String,
    pub headline: String,
    pub points: Vec<Point>,
    pub line: Vec<String>,
    pub motif: Option<&'static str>,
}

/// Chooses between "your knight" and "White's knight". With the flag set, the opponent speaks: "my knight".
#[derive(Clone, Copy)]
pub struct Voice(pub Option<Color>, pub bool);

impl From<Option<Color>> for Voice { fn from(h: Option<Color>) -> Self { Voice(h, false) } }

impl Voice {
    pub fn poss(&self, c: Color) -> &'static str {
        match self.0 { Some(h) if h == c => "your", Some(_) => if self.1 { "my" } else { "their" }, None => if c.is_white() { "White's" } else { "Black's" } }
    }
    pub fn subj(&self, c: Color) -> &'static str {
        match self.0 { Some(h) if h == c => "you", Some(_) => if self.1 { "I" } else { "they" }, None => if c.is_white() { "White" } else { "Black" } }
    }
    pub fn obj(&self, c: Color) -> &'static str { match self.subj(c) { "they" => "them", "I" => "me", x => x } }
    /// Verb with the right agreement: "you win" / "White wins".
    pub fn does(&self, c: Color, plural: &str, singular: &str) -> String {
        format!("{} {}", self.subj(c), if self.0.is_some() { plural } else { singular })
    }
}

pub fn role_name(r: Role) -> &'static str {
    match r { Role::Pawn => "pawn", Role::Knight => "knight", Role::Bishop => "bishop", Role::Rook => "rook", Role::Queen => "queen", Role::King => "king" }
}
pub fn cap(s: &str) -> String {
    let mut c = s.chars();
    c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str())
}
fn join(v: &[String]) -> String {
    match v.len() { 0 => String::new(), 1 => v[0].clone(), n => format!("{} and {}", v[..n - 1].join(", "), v[n - 1]) }
}
/// Joins a move and its reason: "Qxd5, which takes ..." or "Nc7+. Fork: ...".
fn which(san: &str, why: &str) -> String {
    const VERBS: [&str; 24] = ["Takes", "Wins", "Trades", "Captures", "Pins", "Opens", "Traps", "Removes", "Threatens", "Promotes", "Puts", "Gives", "Moves", "Protects", "Stops", "Offers", "Develops", "Claims", "Supports", "Challenges", "Aims", "Activates", "Forces", "Improves"];
    let verb = why.split(' ').next().is_some_and(|w| VERBS.contains(&w));
    if verb { format!("{san}, which {}{}", why[..1].to_lowercase(), &why[1..]) } else { format!("{san}. {why}") }
}
fn on(b: &Board, s: Square) -> String { format!("{} on {}", b.role_at(s).map_or("piece", role_name), s) }

fn slider(r: Role) -> bool { matches!(r, Role::Bishop | Role::Rook | Role::Queen) }

/// (front, back) enemy pairs lined up behind each other as seen by the slider on `s`.
fn xrays(b: &Board, s: Square) -> Vec<(Square, Square)> {
    let Some(p) = b.piece_at(s) else { return vec![] };
    if !slider(p.role) { return vec![]; }
    let occ = b.occupied();
    let them = b.by_color(!p.color);
    let now = attacks::attacks(s, p, occ);
    let mut out = vec![];
    for a in now & them {
        let mut o = occ;
        o.discard(a);
        for t in attacks::attacks(s, p, o) & !now & them {
            if attacks::aligned(s, a, t) { out.push((a, t)); }
        }
    }
    out
}

fn defended(b: &Board, s: Square, by: Color) -> bool { (b.attacks_to(s, by, b.occupied()) & b.by_color(by)).any() }

/// Is a piece of `val` worth naming as a target when attacked by something worth `by`?
fn is_target(b: &Board, s: Square, by: Role) -> bool {
    let p = b.piece_at(s).unwrap();
    p.role == Role::King || (p.role != Role::Pawn && (val(p.role) > val(by) || !defended(b, s, p.color)))
}

fn passed(b: &Board, s: Square, c: Color) -> bool {
    let mut front = Bitboard::EMPTY;
    for df in -1..=1 {
        let Some(f) = s.file().offset(df) else { continue };
        for r in Rank::ALL {
            if if c.is_white() { r > s.rank() } else { r < s.rank() } { front.add(Square::from_coords(f, r)); }
        }
    }
    (front & b.pawns() & b.by_color(!c)).is_empty()
}

fn rel_rank(s: Square, c: Color) -> u32 { if c.is_white() { s.rank().to_u32() + 1 } else { 8 - s.rank().to_u32() } }

/// Everything noteworthy about playing `m`, strongest reason first.
pub fn facts(p: &Chess, m: Move, v: Voice) -> Vec<Point> {
    let us = p.turn();
    let them = !us;
    let b = p.board();
    let q = after(p, m);
    let a = q.board();
    let to = dest(m);
    let from = m.from().unwrap();
    let role = a.role_at(to).unwrap_or(m.role());
    let me = v.poss(us);
    let they = v.poss(them);
    let mut out: Vec<Point> = vec![];
    let mut add = |weight: i32, kind: &'static str, text: String, sq: &[Square]| {
        out.push(Point { kind, text, squares: sq.iter().map(|s| s.to_string()).collect(), weight, demo: None });
    };

    if q.is_checkmate() {
        let k = a.king_of(them).unwrap();
        let back = rel_rank(k, them) == 1 && matches!(role, Role::Rook | Role::Queen) && to.rank() == k.rank();
        let smother = role == Role::Knight && (attacks::king_attacks(k) & !a.by_color(them)).is_empty();
        let text = if back { format!("Checkmate on the back rank: {they} king is boxed in by its own pawns.") }
            else if smother { format!("Smothered mate: {they} own pieces block every escape square.") }
            else { format!("Checkmate. {} king is attacked and has no escape square.", cap(they)) };
        add(200, if back { "backRankMate" } else if smother { "smotheredMate" } else { "mate" }, text, &[k]);
        return out;
    }
    if q.is_stalemate() { add(150, "stalemate", "Stalemate: there is no legal move left, so the game is drawn.".into(), &[]); return out; }

    let exch = see(p, m);
    // What the opponent can profitably take after the move (empty when they are in check and cannot).
    let replies = winning_captures(&q);
    let hanging_now = |s: Square| replies.iter().any(|(r, _)| r.is_capture() && r.to() == s);
    let safe = !hanging_now(to);

    // Captures
    if let Some(c) = m.capture() {
        let name = role_name(c);
        if exch >= val(c) - 1 && exch >= 100 && !defended(b, m.to(), them) {
            add(if c == Role::Pawn { 58 } else { 92 }, "hangingPiece", if c == Role::Pawn { format!("Takes an undefended pawn on {to}.") } else { format!("Takes {they} {name} on {to}, which nothing defends.") }, &[to]);
        } else if exch >= 100 {
            let what = match (m.role(), c) { (Role::Knight | Role::Bishop, Role::Rook) => "wins the exchange (rook for a minor piece)".to_string(), _ if val(c) > val(m.role()) => format!("wins material on {to}: a {name} for a {}", role_name(m.role())), _ if exch < val(c) - 100 => format!("takes the {name} on {to} and comes out ahead in the trades that follow"), _ if (b.attacks_to(m.to(), us, b.occupied()) & b.by_color(us)).count() > (b.attacks_to(m.to(), them, b.occupied()) & b.by_color(them)).count() => format!("wins the {name} on {to}: it is attacked more often than it is defended"),
                _ => format!("wins the {name} on {to}, because taking back would cost more") };
            add(88, "capture", format!("{}.", cap(&what)), &[to]);
        } else if exch.abs() < 100 && c != Role::Pawn {
            add(42, "trade", format!("Trades {me} {} for {they} {name}.", role_name(m.role())), &[to]);
        } else if c == Role::Pawn && exch >= 0 { add(38, "capture", format!("Captures the pawn on {to}."), &[to]); }
    }
    if exch <= -100 || (!safe && !m.is_castle() && !m.is_capture() && val(role) >= 300) {
        add(64, "sacrifice", format!("Offers the {}: taking it is not free, because of what follows.", on(a, to)), &[to]);
    }
    if m.is_promotion() { add(90, "promotion", format!("Promotes to a {}.", role_name(role)), &[to]); }

    // Fork
    if safe && !m.is_castle() {
        let t: Vec<Square> = (a.attacks_from(to) & a.by_color(them)).into_iter().filter(|s| is_target(a, *s, role)).collect();
        if t.len() >= 2 && role != Role::King {
            add(95, "fork", format!("Fork: the {} attacks {} at the same time, and only one can be saved.", role_name(role), join(&t.iter().map(|s| format!("the {}", on(a, *s))).collect::<Vec<_>>())), &t);
        }
    }

    // Pins and skewers that did not exist before
    let mine = a.by_color(us);
    for s in mine & a.sliders() {
        let had = if s == to { xrays(b, from) } else { xrays(b, s) };
        let r = a.role_at(s).unwrap();
        if hanging_now(s) { continue; }
        for (x, y) in xrays(a, s) {
            if had.contains(&(x, y)) { continue; }
            let (rx, ry) = (a.role_at(x).unwrap(), a.role_at(y).unwrap());
            if ry == Role::King && rx != Role::Pawn {
                add(84, "pin", format!("Pins the {} to the king, so it cannot legally leave that line.", on(a, x)), &[s, x, y]);
            } else if rx == Role::King && ry != Role::Pawn && (!defended(a, y, them) || val(ry) > val(r)) {
                add(90, "skewer", format!("Skewer: when the king steps aside, the {} falls.", on(a, y)), &[s, x, y]);
            } else if rx != Role::Pawn && rx != Role::King && val(ry) > val(rx) && val(ry) > val(r) && ry != Role::King {
                add(62, "pin", format!("Pins the {} against the {}: moving it would lose the bigger piece.", on(a, x), role_name(ry)), &[s, x, y]);
            } else if val(rx) > val(ry) && rx != Role::King && ry != Role::Pawn && val(rx) > val(r) && !defended(a, y, them) {
                add(78, "skewer", format!("Skewer: the {} must move and exposes the {}.", on(a, x), on(a, y)), &[s, x, y]);
            }
        }
    }

    // Discovered attacks
    for s in mine & a.sliders() {
        if s == to || b.piece_at(s) != a.piece_at(s) { continue; }
        for t in a.attacks_from(s) & !b.attacks_from(s) & a.by_color(them) {
            let rt = a.role_at(t).unwrap();
            if rt == Role::King { add(82, "discoveredCheck", format!("Discovered check from the {}: the moving piece gets a free turn.", on(a, s)), &[s, t]); }
            else if is_target(a, t, a.role_at(s).unwrap()) { add(76, "discoveredAttack", format!("Opens the line for the {}, which now attacks the {}.", on(a, s), on(a, t)), &[s, t]); }
        }
    }

    // Things the opponent was threatening that this move deals with
    if let Some(f) = flip(p) {
        let before = winning_captures(&f);
        let mut seen = vec![];
        for (r, _) in &before {
            let s = r.to();
            if !r.is_capture() || seen.contains(&s) { continue; }
            seen.push(s);
            if s == from && safe && b.role_at(from) != Some(Role::Pawn) { add(70, "escape", format!("Moves {me} {} out of danger.", role_name(m.role())), &[from, to]); }
            else if s != from && a.piece_at(s) == b.piece_at(s) && !hanging_now(s) && !q.is_check() {
                let gone = r.from().is_some_and(|x| x == to);
                if !gone { add(60, "defend", format!("Protects the {}, which was under attack.", on(a, s)), &[s]); }
            }
        }
        if mate_in_one(&f).is_some() && !q.is_check() && mate_in_one(&q).is_none() {
            add(86, "defendMate", format!("Stops the checkmate {} threatening.", if v.0.is_some() { format!("{} were", v.subj(them)) } else { format!("{} was", v.subj(them)) }), &[]);
        }
    }

    // New threats
    if let (false, Some(nf)) = (q.is_check(), flip(&q)) {
        let had_mate = mate_in_one(p).is_some();
        if let (false, Some(mm)) = (had_mate, mate_in_one(&nf)) {
            add(80, "mateThreat", format!("Threatens checkmate with {}.", san(&nf, mm)), &[mm.from().unwrap(), dest(mm)]);
        }
        let old: Vec<Square> = winning_captures(p).iter().map(|x| x.0.to()).collect();
        let forked = out_has(&out, "fork");
        if let Some((t, g)) = winning_captures(&nf).into_iter().find(|(t, g)| *g >= 200 && t.is_capture() && !old.contains(&t.to())) {
            if !forked { out.push(Point { kind: "threat", text: format!("Threatens {}, winning the {}.", san(&nf, t), role_name(t.capture().unwrap())), squares: vec![t.from().unwrap().to_string(), t.to().to_string()], weight: 56 + (g / 100).min(6), demo: None }); }
        }
        if let Some((t, _)) = winning_captures(&nf).into_iter().find(|(t, g)| *g < 200 && t.is_capture() && t.from() == Some(to) && !old.contains(&t.to())) {
            out.push(Point { kind: "attack", text: format!("Puts pressure on the {}.", on(a, t.to())), squares: vec![to.to_string(), t.to().to_string()], weight: 34, demo: None });
        }
        // Trapped pieces
        for s in a.by_color(them) & !a.pawns() & !a.kings() {
            if !winning_captures(&nf).iter().any(|x| x.0.to() == s && x.1 >= 200) { continue; }
            let stuck = q.legal_moves().into_iter().filter(|x| x.from() == Some(s)).all(|x| winning_captures(&after(&q, x)).iter().any(|y| y.0.to() == x.to() && y.1 + 100 >= val(a.role_at(s).unwrap()) - x.capture().map_or(0, val)));
            if stuck { out.push(Point { kind: "trappedPiece", text: format!("Traps the {}: it is attacked and every square it can reach is covered.", on(a, s)), squares: vec![s.to_string()], weight: 87, demo: None }); }
        }
        // Removed a defender
        if m.is_capture() {
            for (t, g) in winning_captures(&nf) {
                if t.is_capture() && t.to() != to && !old.contains(&t.to()) && g >= 200 && b.attacks_from(m.to()).contains(t.to()) {
                    out.push(Point { kind: "capturingDefender", text: format!("Removes the defender: the {} no longer has protection.", on(a, t.to())), squares: vec![to.to_string(), t.to().to_string()], weight: 79, demo: None });
                    break;
                }
            }
        }
    }
    let mut add = |weight: i32, kind: &'static str, text: String, sq: &[Square]| {
        out.push(Point { kind, text, squares: sq.iter().map(|s| s.to_string()).collect(), weight, demo: None });
    };

    if q.is_check() {
        let n = q.legal_moves().len();
        add(if n <= 2 { 57 } else { 40 }, if q.checkers().count() > 1 { "doubleCheck" } else { "check" },
            if q.checkers().count() > 1 { "Double check: only a king move is legal.".into() } else if n == 1 { "Gives check and leaves a single legal reply.".into() } else { "Gives check, so the reply is forced.".into() }, &[to]);
    }

    // Positional ideas
    let early = b.occupied().count() >= 24;
    let end = is_endgame(a);
    let own_pawns = a.pawns() & mine;
    let their_pawns = a.pawns() & a.by_color(them);
    if m.is_castle() { add(54, "castle", format!("Castles: {me} king gets safe and the rook joins the game."), &[to]); }
    if early && matches!(role, Role::Knight | Role::Bishop) && rel_rank(from, us) == 1 {
        add(30, "develop", format!("Develops the {} and brings {} closer to castling.", role_name(role), v.obj(us)), &[to]);
    }
    let centre = [Square::D4, Square::E4, Square::D5, Square::E5];
    if early && role == Role::Pawn && centre.contains(&to) { add(32, "center", format!("Claims the centre with a pawn on {to}."), &[to]); }
    else if early && role == Role::Pawn && !m.is_capture() {
        let hits: Vec<Square> = attacks::pawn_attacks(us, to).into_iter().filter(|s| their_pawns.contains(*s)).collect();
        if let Some(h) = hits.first() { add(28, "pawnBreak", format!("Challenges the pawn on {h}."), &[to, *h]); }
        else if centre.iter().any(|c| attacks::pawn_attacks(us, to).contains(*c)) { add(22, "center", "Supports the centre.".into(), &[to]); }
    }
    if role == Role::Rook && !m.is_castle() && from.file() != to.file() {
        let f = Bitboard::from_file(to.file());
        if (f & own_pawns).is_empty() {
            let open = (f & their_pawns).is_empty();
            add(33, "openFile", format!("Puts the rook on the {} {}-file.", if open { "open" } else { "half-open" }, to.file()), &[to]);
        }
    }
    if role == Role::Rook && rel_rank(to, us) == 7 && rel_rank(from, us) != 7 { add(36, "seventhRank", "The rook reaches the seventh rank, where it attacks pawns and confines the king.".into(), &[to]); }
    if role == Role::Knight && (4..=6).contains(&rel_rank(to, us)) && !attacks::pawn_attacks(them, to).is_empty() {
        let held = (attacks::pawn_attacks(them, to) & own_pawns).any();
        let kickable = their_pawns.into_iter().any(|x| x.file().distance(to.file()) == 1 && rel_rank(x, us) > rel_rank(to, us));
        if held && !kickable { add(37, "outpost", format!("The knight lands on an outpost: no enemy pawn can ever chase it from {to}."), &[to]); }
    }
    if role == Role::Pawn && passed(a, to, us) && (end || rel_rank(to, us) >= 5) {
        add(39, "passedPawn", if rel_rank(to, us) >= 6 { format!("Pushes the passed pawn to {to}, {} from promoting.", if rel_rank(to, us) == 7 { "one step" } else { "two steps" }) } else { "Advances a passed pawn: no enemy pawn can stop it.".into() }, &[to]);
    }
    if end && role == Role::King && !m.is_castle() && !m.is_capture() {
        let d = |s: Square| centre.iter().map(|c| c.distance(s)).min().unwrap();
        if d(to) < d(from) { add(31, "kingActivity", "Activates the king, a strong piece once the queens are gone.".into(), &[to]); }
        let ek = a.king_of(them).unwrap();
        if a.occupied().count() <= 8 && ((to.file() == ek.file() && to.rank().distance(ek.rank()) == 2) || (to.rank() == ek.rank() && to.file().distance(ek.file()) == 2)) && a.pawns().any() {
            add(41, "opposition", format!("Takes the opposition: {they} king must give way."), &[to, ek]);
        }
    }
    if matches!(role, Role::Queen | Role::Rook | Role::Bishop | Role::Knight) && !m.is_castle() {
        let gain = a.attacks_from(to).count() as i32 - b.attacks_from(from).count() as i32;
        if gain >= 4 { add(20, "activity", format!("The {} becomes much more active, from {} squares to {}.", role_name(role), b.attacks_from(from).count(), a.attacks_from(to).count()), &[to]); }
    }
    if role != Role::King && !end {
        let ek = a.king_of(them).unwrap();
        let zone = attacks::king_attacks(ek);
        let n = |bd: &Board, s: Square| (bd.attacks_from(s) & zone).count();
        if role != Role::Pawn && n(a, to) >= 2 && n(a, to) > n(b, from) { add(24, "kingAttack", format!("Aims at the squares around {they} king."), &[to, ek]); }
    }
    out.sort_by_key(|x| -x.weight);
    let mut kinds: Vec<&str> = vec![];
    out.retain(|x| { let dup = kinds.contains(&x.kind) || (x.kind == "threat" && kinds.contains(&"trappedPiece")); kinds.push(x.kind); !dup });
    out
}

fn out_has(v: &[Point], k: &str) -> bool { v.iter().any(|p| p.kind == k) }

/// Net result of a line once captures settle: (plies, centipawns for the mover, words).
pub fn outcome(p: &Chess, pv: &[String], v: Voice) -> Option<(usize, i32, String)> {
    let us = p.turn();
    let count = |b: &Board, c: Color, r: Role| (b.by_color(c) & b.by_role(r)).count() as i32;
    let bal = |b: &Board| material(b, us) - material(b, !us);
    let mut q = p.clone();
    let mut quiet: Vec<(usize, Chess)> = vec![];
    for (i, u) in pv.iter().take(12).enumerate() {
        let Ok(m) = mv(&q, u) else { break };
        q.play_unchecked(m);
        if !q.is_check() && winning_captures(&q).is_empty() { quiet.push((i + 1, q.clone())); }
        // Stop at the first quiet moment after the action so later drift is not credited to this move.
        if !quiet.is_empty() && i >= 3 && !m.is_capture() { break; }
    }
    // Show the shortest line that already proves the result.
    let last = bal(quiet.last()?.1.board());
    let at = quiet.iter().rposition(|x| bal(x.1.board()) != last).map_or(0, |i| i + 1);
    let (n, e) = quiet.swap_remove(at);
    let roles = [Role::Queen, Role::Rook, Role::Bishop, Role::Knight, Role::Pawn];
    let (mut won, mut lost, mut net) = (vec![], vec![], 0);
    for r in roles {
        let gained = count(p.board(), !us, r) - count(e.board(), !us, r);
        let given = count(p.board(), us, r) - count(e.board(), us, r);
        let d = gained - given;
        net += d * val(r);
        if d != 0 {
            let n = d.abs();
            let w = if n == 1 { format!("a {}", role_name(r)) } else { format!("{n} {}s", role_name(r)) };
            if d > 0 { won.push(w) } else { lost.push(w) }
        }
    }
    if net.abs() < 100 && !(won.is_empty() && lost.is_empty()) && net == 0 { return Some((n, 0, String::new())); }
    let text = match (won.is_empty(), lost.is_empty()) {
        (true, true) => String::new(),
        (false, true) => format!("{} {}", v.does(us, "win", "wins"), join(&won)),
        (true, false) => format!("{} {}", v.does(us, "lose", "loses"), join(&lost)),
        _ if net > 0 => format!("{} {} for {}", v.does(us, "win", "wins"), join(&won), join(&lost)),
        _ => format!("{} {} for {}", v.does(us, "give up", "gives up"), join(&lost), join(&won)),
    };
    Some((n, net, text))
}

pub fn eval_words(l: &Line, v: Voice) -> String {
    if let Some(m) = l.mate {
        let c = if m > 0 { Color::White } else { Color::Black };
        return if m == 0 { "checkmate".into() } else { format!("{} mate in {}", v.does(c, "have", "has"), m.abs()) };
    }
    let cp = l.cp.unwrap_or(0);
    let c = if cp >= 0 { Color::White } else { Color::Black };
    let be = |s: &str| format!("{} {s}", if v.0.is_some() { format!("{} are", v.subj(c)) } else { format!("{} is", v.subj(c)) });
    match cp.abs() { 0..=35 => "the position is level".into(), 36..=90 => be("slightly better"), 91..=200 => be("clearly better"), 201..=450 => be("winning"), _ => be("completely winning") }
}

/// Why is the engine's choice good?
pub fn explain_best(p: &Chess, l: &Line, v: Voice) -> Option<Explanation> {
    let m = mv(p, l.pv.first()?).ok()?;
    let us = p.turn();
    let mut pts = facts(p, m, v);
    let mine = |mate: i32| (mate > 0) == us.is_white();
    let line = pv_san(p, &l.pv, 8);
    if let Some(mt) = l.mate {
        if mine(mt) && mt.abs() > 1 { pts.insert(0, Point { kind: "mateIn", text: format!("Forces checkmate in {}: {}.", mt.abs(), line.iter().take((mt.unsigned_abs() as usize * 2 - 1).min(7)).cloned().collect::<Vec<_>>().join(" ")), squares: vec![], weight: 199, demo: None }); }
    } else if let Some((n, net, text)) = outcome(p, &l.pv, v) {
        // Tactical claims must survive the engine's best defence.
        if net >= 100 && n > 1 && !out_has(&pts, "hangingPiece") {
            pts.push(Point { kind: "wins", text: format!("After {}, {}.", line.iter().take(n).cloned().collect::<Vec<_>>().join(" "), text), squares: vec![], weight: 83, demo: None });
        } else if net < 100 {
            for x in pts.iter_mut().filter(|x| matches!(x.kind, "fork" | "skewer" | "trappedPiece" | "discoveredAttack" | "capturingDefender")) { x.weight -= 45; }
            if net > -100 { pts.retain(|x| x.kind != "fork" || x.weight > 60); }
        }
        if net > -100 { if let Some(x) = pts.iter_mut().find(|x| x.kind == "sacrifice") { if net >= 0 { x.text = x.text.replace("taking it is not free, because of what follows", "if it is taken, the material comes back"); } } }
    }
    pts.sort_by_key(|x| -x.weight);
    if pts.is_empty() { pts.push(Point { kind: "quiet", text: quiet_reason(p, m, v), squares: vec![dest(m).to_string()], weight: 1, demo: None }); }
    pts.truncate(4);
    demos(p, &l.pv, &mut pts, v);
    let ev = eval_words(l, v);
    let headline = match pts[0].kind {
        "mate" | "backRankMate" | "smotheredMate" => "Checkmate.".into(),
        _ if l.mate.is_some_and(mine) => format!("{} is a forced win.", line[0]),
        _ => format!("{} is best: {ev}.", line[0]),
    };
    Some(Explanation { san: line[0].clone(), uci: l.pv[0].clone(), headline, motif: Some(pts[0].kind), points: pts, line })
}

/// Common strategic reasons a move is poor even though no material is lost at once.
fn principle(p: &Chess, m: Move, v: Voice) -> Option<(&'static str, String)> {
    let (b, us) = (p.board(), p.turn());
    let (from, to, k) = (m.from()?, dest(m), b.king_of(us)?);
    let me = v.poss(us);
    let home = b.by_color(us) & (b.knights() | b.bishops()) & Bitboard::from_rank(if us.is_white() { Rank::First } else { Rank::Eighth });
    if m.role() == Role::Queen && !m.is_capture() && home.count() >= 3 && rel_rank(to, us) >= 3 {
        return Some(("earlyQueen", format!("The queen comes out before {me} other pieces, so it can be chased while they get developed.")));
    }
    if m.role() == Role::King && !m.is_castle() && !p.is_check() && p.castles().has_color(us) && !is_endgame(b) {
        return Some(("losesCastling", format!("Moving the king gives up castling, so it stays exposed and {me} rooks stay apart.")));
    }
    if m.role() == Role::Pawn && !is_endgame(b) && from.distance(k) == 1 && !(3..=4).contains(&k.file().to_u32()) && from.file().distance(k.file()) <= 1 {
        return Some(("weakensKing", format!("Pawns cannot move back: this one leaves a hole in front of {me} king.")));
    }
    if matches!(m.role(), Role::Knight) && matches!(to.file(), File::A | File::H) && !m.is_capture() {
        return Some(("rimKnight", "A knight on the edge reaches only half the squares it could.".into()));
    }
    None
}

/// Says only what the king move really does: head for the centre, leave it, or give up castling.
fn king_reason(p: &Chess, m: Move) -> String {
    if p.is_check() { return format!("Steps out of check to {}.", dest(m)); }
    let centre = |s: Square| (2 * s.file() as i32 - 7).abs().max((2 * s.rank() as i32 - 7).abs());
    let inward = m.from().map_or(0, |f| centre(f) - centre(dest(m)));
    let b = p.board();
    if is_endgame(b) {
        return if inward > 0 { "Brings the king towards the centre, where it is strong in an endgame.".into() } else { format!("Moves the king to {}.", dest(m)) };
    }
    if p.castles().has_color(p.turn()) { return "Gives up castling, because a king that has moved can no longer castle.".into(); }
    if inward > 0 { "Walks the king towards the centre, where it is easier to attack.".into() }
    else if inward < 0 { "Moves the king away from the centre, where it is harder to attack.".into() }
    else { format!("Moves the king to {}.", dest(m)) }
}

fn quiet_reason(p: &Chess, m: Move, v: Voice) -> String {
    let q = after(p, m);
    let n = |x: &Chess| x.legal_moves().len() as i32;
    let restrict = flip(p).map_or(0, |f| n(&f)) - n(&q);
    if restrict >= 4 { return format!("A quiet move that takes squares away from {} pieces.", v.poss(!p.turn())); }
    if m.role() != Role::Pawn && m.role() != Role::King && m.from().is_some_and(|f| rel_rank(f, p.turn()) > rel_rank(dest(m), p.turn())) {
        return format!("Pulls the {} back to {}.", role_name(m.role()), dest(m));
    }
    match m.role() {
        Role::Pawn => "A quiet pawn move, with no direct threat behind it.".into(),
        Role::King => king_reason(p, m),
        r => format!("Moves the {} to {}, with no direct threat behind it.", role_name(r), dest(m)),
    }
}

/// Verdict on a move that was actually played.
/// `best` is the engine's line before the move, `reply` its line afterwards.
pub fn explain_played(p: &Chess, m: Move, class: &str, best: &Line, reply: Option<&Line>, v: Voice) -> Explanation {
    let us = p.turn();
    let q = after(p, m);
    let name = san(p, m);
    let mut pts = facts(p, m, v);
    let best_move = best.pv.first().and_then(|u| mv(p, u).ok());
    let best_san = best_move.map(|b| san(p, b)).unwrap_or_default();
    let is_best = best_move == Some(m);
    let mut motif = pts.first().map(|x| x.kind);
    let bad = matches!(class, "inaccuracy" | "mistake" | "blunder" | "miss");
    let mut headline = match class {
        "brilliant" => format!("{name} is brilliant: a sound sacrifice."),
        "great" => format!("{name} is a great find, the only move that keeps the advantage."),
        "book" => format!("{name} is a known opening move."),
        "best" => format!("{name} is the best move."),
        "excellent" => format!("{name} is excellent, almost as good as {best_san}."),
        "good" => format!("{name} is fine, though {best_san} was a little better."),
        "forced" => format!("{name} was the only legal move."),
        _ => String::new(),
    };
    let mut line = vec![];
    if bad {
        // Reasons are ordered: forced losses, then lost time, then principles, then the better move.
        let mut why: Vec<Point> = vec![];
        if let Some(r) = reply.filter(|r| !r.pv.is_empty()) {
            let rm = mv(&q, &r.pv[0]).ok();
            let reply_san = pv_san(&q, &r.pv, 6);
            let theirs = |x: i32| (x > 0) != us.is_white();
            if let (Some(mt), Some(rm)) = (r.mate.filter(|x| theirs(*x)), rm) {
                let k = if after(&q, rm).is_checkmate() { "It allows checkmate next move".to_string() } else { format!("It allows a forced mate in {}", mt.abs()) };
                why.push(Point { kind: "allowsMate", text: format!("{k}, starting with {}.", reply_san[0]), squares: vec![rm.from().unwrap().to_string(), dest(rm).to_string()], weight: 120, demo: None });
            } else if let Some(rm) = rm {
                let out = outcome(&q, &r.pv, v);
                let gain = out.as_ref().map_or(0, |o| o.1);
                let rf = facts(&q, rm, v);
                if let Some(f) = rf.first().filter(|f| f.weight >= 55 && gain >= 100) {
                    why.push(Point { kind: f.kind, text: format!("It allows {}", which(&reply_san[0], &f.text)), squares: f.squares.clone(), weight: 110, demo: None });
                }
                // Did the moved piece abandon something?
                if rm.is_capture() && rm.to() != dest(m) && gain >= 100 && p.board().attacks_from(m.from().unwrap()).contains(rm.to()) && !q.board().attacks_from(dest(m)).contains(rm.to()) {
                    why.push(Point { kind: "abandons", text: format!("The {} was guarding {}, and now it isn't.", role_name(m.role()), rm.to()), squares: vec![rm.to().to_string()], weight: 105, demo: None });
                }
                if let Some((n, g, text)) = out.filter(|o| o.1 >= 100 && o.0 > 1) {
                    let _ = g;
                    why.push(Point { kind: "loses", text: format!("After {}, {}.", reply_san.iter().take(n).cloned().collect::<Vec<_>>().join(" "), text), squares: vec![], weight: 100, demo: None });
                }
            }
            // Nothing drops by force, but the reply gains time or the move breaks a principle.
            if why.is_empty() {
                if let Some(f) = rm.and_then(|rm| facts(&q, rm, v).into_iter().find(|f| matches!(f.kind, "threat" | "mateThreat" | "fork" | "pin" | "skewer" | "discoveredAttack" | "trappedPiece" | "capturingDefender"))) {
                    why.push(Point { kind: if f.kind == "threat" { "chased" } else { f.kind }, text: format!("It runs into {}", which(&reply_san[0], &f.text)), squares: f.squares, weight: 96, demo: None });
                }
            }
            line = reply_san;
        }
        if let Some((k, t)) = principle(p, m, v) { why.push(Point { kind: k, text: t, squares: vec![dest(m).to_string()], weight: 92, demo: None }); }
        if let (Some(bm), false) = (best_move, is_best) {
            let bx = explain_best(p, best, v);
            if let Some(f) = bx.as_ref().and_then(|x| x.points.first()) {
                why.push(Point { kind: "better", text: format!("Better was {}", which(&best_san, &f.text)), squares: vec![bm.from().unwrap().to_string(), dest(bm).to_string()], weight: 90, demo: None });
                if why.len() == 1 || class == "miss" { motif = Some(f.kind); }
            }
        }
        if why.iter().any(|w| w.weight >= 100) { motif = why.first().map(|w| w.kind); }
        let word = match class { "blunder" => "a blunder", "mistake" => "a mistake", "miss" => "a missed chance", _ => "an inaccuracy" };
        let before = eval_words(best, v);
        let now = reply.map(|r| eval_words(r, v)).unwrap_or_default();
        headline = if now.is_empty() || now == before { format!("{name} is {word}.") } else { format!("{name} is {word}. {}; now {now}.", cap(&before.replace(" are ", " were ").replace(" is ", " was ").replace(" have ", " had ").replace(" has ", " had "))) };
        pts = why;
    } else {
        
        if !is_best && matches!(class, "good") {
            if let Some(f) = explain_best(p, best, v).and_then(|x| x.points.into_iter().next()) { pts.push(Point { kind: "better", text: format!("More precise was {}", which(&best_san, &f.text)), ..f }); }
        }
        if let Some(r) = reply { line = pv_san(&q, &r.pv, 6); }
        if pts.is_empty() { pts.push(Point { kind: "quiet", text: quiet_reason(p, m, v), squares: vec![], weight: 1, demo: None }); }
    }
    pts.truncate(4);
    let mut played = vec![uci(m)];
    played.extend(reply.map(|r| r.pv.clone()).unwrap_or_default());
    if bad {
        // The refutation first, then the improvement.
        let (mut worse, mut better): (Vec<Point>, Vec<Point>) = pts.into_iter().partition(|x| x.kind != "better");
        demos(&q, &played[1..], &mut worse, v);
        for d in worse.iter_mut().filter_map(|x| x.demo.as_mut()) {
            d.fen = fen_of(p);
            d.moves.insert(0, played[0].clone());
            d.at += 1;
            if d.label == "Show the idea" { d.label = "Show the problem"; }
        }
        if !best.pv.is_empty() { demos(p, &best.pv, &mut better, v); }
        worse.append(&mut better);
        pts = worse;
    } else { demos(p, &played, &mut pts, v); }
    Explanation { san: name, uci: uci(m), headline, points: pts, line, motif }
}

/// Gives the points of a move something to show. `line` starts with that move at `p`.
pub fn demos(p: &Chess, line: &[String], pts: &mut [Point], v: Voice) {
    let Some(m) = line.first().and_then(|u| mv(p, u).ok()) else { return };
    let q = after(p, m);
    let to = dest(m).to_string();
    let n = outcome(p, line, v).map_or(1, |o| if o.1.abs() >= 100 { o.0 } else { 1 }).min(9);
    let mut end = p.clone();
    let mut mate_at = None;
    for (i, u) in line.iter().enumerate().take(15) {
        let Ok(x) = mv(&end, u) else { break };
        end.play_unchecked(x);
        if end.is_checkmate() { mate_at = Some(i + 1); break; }
    }
    let to_mate = mate_at.unwrap_or_else(|| line.len().min(9));
    let mut seen: Vec<(Vec<String>, bool)> = vec![];
    let hits = |s: &str| -> Vec<[String; 2]> {
        let Ok(s) = s.parse::<Square>() else { return vec![] };
        (q.board().attacks_to(s, !q.turn(), q.board().occupied()) & q.board().by_color(!q.turn())).into_iter().map(|a| [a.to_string(), s.to_string()]).collect()
    };
    for x in pts.iter_mut() {
        let sq = x.squares.clone();
        let from_to = || if sq.len() >= 2 { vec![[sq[0].clone(), sq[sq.len() - 1].clone()]] } else { vec![] };
        let (label, len, marks) = match x.kind {
            "mate" | "backRankMate" | "smotheredMate" => ("Show the checkmate", 1, sq.first().map(|s| hits(s)).unwrap_or_default()),
            "mateIn" | "allowsMate" => ("Show the checkmate", to_mate, vec![]),
            "fork" => ("Show the fork", n.max(1), sq.iter().filter(|s| **s != to).map(|s| [to.clone(), s.clone()]).collect()),
            "pin" => ("Show the pin", 1, from_to()),
            "skewer" => ("Show the skewer", n, from_to()),
            "discoveredAttack" | "discoveredCheck" | "doubleCheck" => ("Show the discovery", n, from_to()),
            "trappedPiece" => ("Show the trapped piece", n, sq.first().map(|s| hits(s)).unwrap_or_default()),
            "capturingDefender" => ("Show how it falls", n.max(3).min(line.len()), from_to()),
            "mateThreat" => ("Show the threat", 1, from_to()),
            "threat" | "attack" | "chased" => ("Show the threat", 1, from_to()),
            "hangingPiece" | "capture" => ("Show the capture", n, vec![]),
            "abandons" | "loses" => ("Show the lost piece", n, vec![]),
            "wins" => ("Show how it wins", n, vec![]),
            "sacrifice" => ("Show the idea", n.max(5).min(line.len()), vec![]),
            "promotion" | "passedPawn" => ("Show the idea", n.max(3).min(line.len()), vec![]),
            "better" => ("Show the better move", n.max(3).min(line.len()), vec![]),
            _ => continue,
        };
        let moves: Vec<String> = line[..len.min(line.len())].to_vec();
        // One button per sequence, unless this one draws something the other did not.
        if seen.iter().any(|(s, marked)| *s == moves && (*marked || marks.is_empty())) { continue; }
        seen.push((moves.clone(), !marks.is_empty()));
        x.demo = Some(Demo { label, fen: fen_of(p), moves, at: 1, marks });
    }
    if pts.iter().all(|x| x.demo.is_none()) {
        if let Some(x) = pts.first_mut() { x.demo = Some(Demo { label: "Show the idea", fen: fen_of(p), moves: line[..line.len().min(5)].to_vec(), at: 1, marks: vec![] }); }
    }
}

/// What a coach says about their own move: a question when there is something to find, else a remark.
pub fn talk(p: &Chess, m: Move, v: Voice) -> (Option<&'static str>, Vec<Point>) {
    let mut f = facts(p, m, v);
    f.truncate(2);
    demos(p, &[uci(m)], &mut f, v);
    // The move has just been played, so only a demo that points something out is worth a button.
    for x in &mut f { if x.demo.as_ref().is_some_and(|d| d.marks.is_empty()) { x.demo = None; } }
    let ask = f.first().filter(|x| x.weight >= 50).and_then(|x| match x.kind {
        "threat" | "mateThreat" => Some("I have something in mind. What am I threatening?"),
        "fork" | "skewer" | "pin" | "discoveredAttack" | "discoveredCheck" | "trappedPiece" => Some("Careful here. Which of your pieces is in trouble?"),
        "sacrifice" => Some("I am offering something. Should you take it?"),
        "hangingPiece" | "capture" => Some("What did I just win, and can you get it back?"),
        "check" | "doubleCheck" => Some("Check. What is the best way out?"),
        _ => None,
    });
    if f.is_empty() { f.push(Point { kind: "quiet", text: quiet_reason(p, m, v), squares: vec![], weight: 1, demo: None }); }
    (ask, f)
}

/// Threats the side *not* to move would carry out if given a free turn.
pub fn threats(p: &Chess, v: Voice) -> Vec<Point> {
    let Some(f) = flip(p) else { return vec![] };
    let them = f.turn();
    let mut out = vec![];
    if let Some(m) = mate_in_one(&f) {
        out.push(Point { kind: "mateThreat", text: format!("{} checkmate with {}.", cap(&v.does(them, "threaten", "threatens")), san(&f, m)), squares: vec![m.from().unwrap().to_string(), dest(m).to_string()], weight: 100, demo: None });
    }
    let mut seen = vec![];
    for (m, g) in winning_captures(&f) {
        if seen.contains(&m.to()) || !m.is_capture() { continue; }
        seen.push(m.to());
        out.push(Point { kind: "threat", text: format!("{} {}, winning {}.", cap(&v.does(them, "threaten", "threatens")), san(&f, m), if g >= val(m.capture().unwrap()) { format!("the {}", role_name(m.capture().unwrap())) } else { "material".into() }), squares: vec![m.from().unwrap().to_string(), m.to().to_string()], weight: 50 + g / 100, demo: None });
    }
    out.truncate(2);
    for x in &mut out {
        x.demo = Some(Demo { label: if x.kind == "mateThreat" { "Show the checkmate" } else { "Show the threat" }, fen: fen_of(&f), moves: f.legal_moves().into_iter().find(|m| m.from().is_some_and(|s| s.to_string() == x.squares[0]) && dest(*m).to_string() == x.squares[1] && (x.kind != "mateThreat" || after(&f, *m).is_checkmate())).map(uci).into_iter().collect(), at: 1, marks: vec![] });
    }
    out
}

/// Static features of the position, used by the overview card and to ground the LLM.
pub fn overview(p: &Chess, v: Voice) -> Vec<Point> {
    let b = p.board();
    let mut out: Vec<Point> = vec![];
    let mut add = |weight, kind, text: String, sq: Vec<Square>| out.push(Point { kind, text, squares: sq.iter().map(|s| s.to_string()).collect(), weight, demo: None });
    let d = material(b, Color::White) - material(b, Color::Black);
    if d == 0 { add(10, "material", "Material is equal.".into(), vec![]); }
    else {
        let c = if d > 0 { Color::White } else { Color::Black };
        let n = d.abs() as f64 / 100.0;
        add(80, "material", format!("{} up {} point{} of material.", cap(&if v.0.is_some() { format!("{} are", v.subj(c)) } else { format!("{} is", v.subj(c)) }), n, if n == 1.0 { "" } else { "s" }), vec![]);
    }
    let end = is_endgame(b);
    for c in [Color::White, Color::Black] {
        let own = b.by_color(c);
        let foe = b.by_color(!c);
        let pawns = own & b.pawns();
        let who = v.poss(c);
        let k = b.king_of(c).unwrap();
        let ps: Vec<Square> = pawns.into_iter().filter(|s| passed(b, *s, c) && rel_rank(*s, c) >= 4).collect();
        if !ps.is_empty() { add(60, "passedPawn", format!("{} passed pawn{} on {} can become a queen.", cap(who), if ps.len() > 1 { "s" } else { "" }, join(&ps.iter().map(|s| s.to_string()).collect::<Vec<_>>())), ps); }
        let iso: Vec<Square> = pawns.into_iter().filter(|s| !pawns.into_iter().any(|o| o.file().distance(s.file()) == 1)).collect();
        if !iso.is_empty() && iso.len() <= 3 { add(35, "isolated", format!("{} isolated pawn{} on {} cannot be defended by another pawn.", cap(who), if iso.len() > 1 { "s" } else { "" }, join(&iso.iter().map(|s| s.to_string()).collect::<Vec<_>>())), iso); }
        let dbl: Vec<File> = File::ALL.into_iter().filter(|f| (pawns & Bitboard::from_file(*f)).count() > 1).collect();
        if !dbl.is_empty() { add(28, "doubled", format!("{} pawns are doubled on the {}-file.", cap(who), dbl[0]), (pawns & Bitboard::from_file(dbl[0])).into_iter().collect()); }
        if (own & b.bishops()).count() == 2 && (foe & b.bishops()).count() < 2 { add(38, "bishopPair", format!("{} the bishop pair, which gets stronger as the board opens.", cap(&v.does(c, "have", "has"))), (own & b.bishops()).into_iter().collect()); }
        if !end {
            let shield = (attacks::king_attacks(k) & pawns).count();
            let hits = b.occupied().count() > 20 && (3..=4).contains(&k.file().to_u32());
            if hits && p.fullmoves().get() > 8 { add(55, "kingSafety", format!("{} king is still in the centre.", cap(who)), vec![k]); }
            else if shield == 0 && p.fullmoves().get() > 10 { add(50, "kingSafety", format!("{} king has no pawn cover.", cap(who)), vec![k]); }
            let home = own & (b.knights() | b.bishops()) & Bitboard::from_rank(if c.is_white() { Rank::First } else { Rank::Eighth });
            if home.count() >= 2 && p.fullmoves().get() > 7 { add(45, "develop", format!("{} minor pieces on {} still need developing.", cap(who), join(&home.into_iter().map(|s| s.to_string()).collect::<Vec<_>>())), home.into_iter().collect()); }
        }
        let pin = pinned(b, c) & !b.pawns();
        if let Some(s) = pin.first() { add(58, "pin", format!("{} {} is pinned to the king.", cap(who), on(b, s)), vec![s, k]); }
    }
    for f in File::ALL {
        if (Bitboard::from_file(f) & b.pawns()).is_empty() && (b.rooks() | b.queens()).any() && b.occupied().count() > 8 {
            let r = Bitboard::from_file(f) & b.rooks_and_queens();
            let owner = r.first().and_then(|s| b.color_at(s));
            add(30, "openFile", match owner { Some(c) if (r & b.by_color(!c)).is_empty() => format!("{} the open {f}-file.", cap(&v.does(c, "control", "controls"))), _ => format!("The {f}-file is open and up for grabs.") }, vec![]);
            break;
        }
    }
    out.sort_by_key(|x| -x.weight);
    out.truncate(6);
    out
}

/// First-level hint: points at the idea without giving the move away.
pub fn nudge(e: &Explanation) -> &'static str {
    match e.motif.unwrap_or("quiet") {
        "mate" | "backRankMate" | "smotheredMate" | "mateIn" => "There is a forced checkmate. Look at every check first.",
        "hangingPiece" | "capture" => "Something can be won right now. Check what is undefended.",
        "fork" => "One of your pieces can attack two targets at once.",
        "pin" => "Two enemy pieces stand on the same line. Can you exploit that?",
        "skewer" => "A valuable piece is standing in front of another one.",
        "discoveredAttack" | "discoveredCheck" | "doubleCheck" => "Moving one piece can uncover the power of another.",
        "capturingDefender" => "A key enemy piece is holding everything together. Remove it.",
        "trappedPiece" => "An enemy piece is running out of squares.",
        "sacrifice" | "wins" => "A forcing sequence wins material. Calculate checks and captures.",
        "defendMate" | "escape" | "defend" => "Your opponent has a threat. Deal with it before anything else.",
        "mateThreat" | "threat" | "check" => "You can make a threat that is hard to meet.",
        "castle" => "Think about your king's safety.",
        "develop" => "One of your pieces is still asleep at home.",
        "center" | "pawnBreak" => "Think about the centre and what a pawn move could do there.",
        "openFile" | "seventhRank" => "Your rook would like a better file or rank.",
        "passedPawn" | "promotion" => "A pawn wants to run.",
        "kingActivity" | "opposition" => "In endgames the king is a fighting piece.",
        "trade" => "Consider which exchanges favour you.",
        _ => "No tactics here. Find your least active piece and improve it.",
    }
}

/// Plain-text piece list, so a language model does not have to parse FEN.
pub fn describe(p: &Chess) -> String {
    let b = p.board();
    let side = |c: Color| [Role::King, Role::Queen, Role::Rook, Role::Bishop, Role::Knight, Role::Pawn].iter().filter_map(|r| {
        let v: Vec<String> = (b.by_color(c) & b.by_role(*r)).into_iter().map(|s| s.to_string()).collect();
        (!v.is_empty()).then(|| format!("{} {}", role_name(*r), v.join(" ")))
    }).collect::<Vec<_>>().join("; ");
    format!("White: {}.\nBlack: {}.\n{} to move.", side(Color::White), side(Color::Black), if p.turn().is_white() { "White" } else { "Black" })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn kinds(fen: &str, u: &str) -> Vec<&'static str> {
        let p = parse(fen).unwrap();
        facts(&p, mv(&p, u).unwrap(), Voice(None, false)).iter().map(|x| x.kind).collect()
    }
    #[test] fn fork() { assert_eq!(kinds("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1", "d5c7")[0], "fork"); }
    #[test] fn pin() { assert!(kinds("4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1", "f1b5").contains(&"pin")); }
    #[test] fn skewer() { assert!(kinds("8/8/8/q2k4/8/8/8/5K1R w - - 0 1", "h1h5").contains(&"skewer")); }
    #[test] fn back_rank() { assert_eq!(kinds("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1", "a1a8")[0], "backRankMate"); }
    #[test] fn hanging() { assert_eq!(kinds("4k3/8/8/3n4/8/8/3R4/4K3 w - - 0 1", "d2d5")[0], "hangingPiece"); }
    #[test] fn discovered() { assert!(kinds("3qk3/8/8/8/3N4/8/8/3RK3 w - - 0 1", "d4b3").contains(&"discoveredAttack")); }
    #[test] fn smothered() { assert_eq!(kinds("6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1", "g5f7")[0], "smotheredMate"); }
    #[test] fn exchange_eval() {
        let p = parse("4k3/8/2p5/3p4/8/2N5/8/4K3 w - - 0 1").unwrap();
        assert_eq!(see(&p, mv(&p, "c3d5").unwrap()), -200);
        let p = parse("3rk3/8/8/3p4/8/2N5/8/3RK3 w - - 0 1").unwrap();
        assert_eq!(see(&p, mv(&p, "c3d5").unwrap()), 100);
    }
    #[test] fn abandoned_guard() {
        // Black's knight on f6 guarded d5; after it leaves, White takes the bishop.
        let p = parse("6k1/5ppp/5n2/3b4/8/8/5PPP/3R2K1 b - - 0 1").unwrap();
        let best = Line { cp: Some(-300), pv: vec!["g7g6".into()], depth: 1, mate: None };
        let reply = Line { cp: Some(200), pv: vec!["d1d5".into()], depth: 1, mate: None };
        let e = explain_played(&p, mv(&p, "f6g4").unwrap(), "blunder", &best, Some(&reply), Voice(Some(Color::Black), false));
        assert!(e.points.iter().any(|x| x.kind == "abandons"), "{e:?}");
        assert!(e.points[0].text.contains("your bishop") || e.points[0].text.contains("Takes"), "{e:?}");
    }
    #[test] fn early_queen() {
        let p = parse("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2").unwrap();
        let best = Line { cp: Some(30), pv: vec!["g1f3".into()], depth: 1, mate: None };
        let reply = Line { cp: Some(-120), pv: vec!["g8f6".into(), "g4g3".into()], depth: 1, mate: None };
        let e = explain_played(&p, mv(&p, "d1g4").unwrap(), "mistake", &best, Some(&reply), Voice(Some(Color::White), false));
        assert_eq!(e.points.iter().map(|x| x.kind).collect::<Vec<_>>(), ["chased", "earlyQueen", "better"], "{e:?}");
    }
    #[test] fn queen_trade_is_not_a_sacrifice() {
        // Black takes the queen, White's bishop takes back, the king recaptures.
        let p = parse("8/3r4/pk3p2/2Q5/PB2Pr1N/3P2p1/2q5/1R4K1 b - - 0 1").unwrap();
        let f = facts(&p, mv(&p, "c2c5").unwrap(), Voice(Some(Color::Black), false));
        assert!(!f.iter().any(|x| x.kind == "sacrifice"), "{f:?}");
        assert!(f.iter().any(|x| x.text.contains("comes out ahead")), "{f:?}");
    }
    #[test] fn king_walks_are_not_called_safe() {
        let p = parse("rnbqkbnr/1pp1pppp/p7/3p4/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 3").unwrap();
        let m = mv(&p, "e8d7").unwrap();
        assert!(king_reason(&p, m).contains("castling"));
        let e = parse("4k3/8/8/8/8/8/4P3/4K2R b - - 0 1").unwrap();
        assert!(king_reason(&e, mv(&e, "e8e7").unwrap()).contains("endgame"));
    }
    #[test] fn threat_seen() {
        let p = parse("4k3/8/8/3n4/8/8/3R4/4K3 b - - 0 1").unwrap();
        assert!(!threats(&p, Voice(Some(Color::Black), false)).is_empty());
    }
}
