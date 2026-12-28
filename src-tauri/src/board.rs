//! Chess helpers shared by the bots and the coach.
use shakmaty::{attacks, fen::Fen, san::SanPlus, uci::UciMove, Bitboard, Board, CastlingMode, Chess, Color, EnPassantMode, Move, Position, Role, Square};

pub const START: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

pub fn parse(fen: &str) -> Result<Chess, String> {
    fen.parse::<Fen>().map_err(|e| format!("Invalid FEN: {e}"))?
        .into_position(CastlingMode::Standard).map_err(|e| format!("Illegal position: {e}"))
}
pub fn fen_of(p: &Chess) -> String { Fen::from_position(p, EnPassantMode::Legal).to_string() }
pub fn epd_of(p: &Chess) -> String { fen_of(p).split(' ').take(4).collect::<Vec<_>>().join(" ") }
pub fn mv(p: &Chess, uci: &str) -> Result<Move, String> {
    uci.parse::<UciMove>().map_err(|e| e.to_string())?.to_move(p).map_err(|_| format!("Illegal move {uci}"))
}
pub fn uci(m: Move) -> String { UciMove::from_standard(m).to_string() }
pub fn san(p: &Chess, m: Move) -> String { SanPlus::from_move(p.clone(), m).to_string() }
pub fn after(p: &Chess, m: Move) -> Chess { let mut q = p.clone(); q.play_unchecked(m); q }

/// Where the moved piece really lands (castling is encoded as king-takes-rook).
pub fn dest(m: Move) -> Square {
    match m {
        Move::Castle { king, rook } => Square::from_coords(if rook.file() > king.file() { shakmaty::File::G } else { shakmaty::File::C }, king.rank()),
        _ => m.to(),
    }
}

pub fn pv_san(p: &Chess, pv: &[String], max: usize) -> Vec<String> {
    let (mut q, mut out) = (p.clone(), vec![]);
    for u in pv.iter().take(max) {
        let Ok(m) = mv(&q, u) else { break };
        out.push(SanPlus::from_move_and_play_unchecked(&mut q, m).to_string());
    }
    out
}

/// "12. Nf3 Nc6 13. d4", numbered from the position the moves start in.
pub fn numbered(p: &Chess, sans: &[String]) -> String {
    let (mut n, mut white, mut out) = (p.fullmoves().get(), p.turn().is_white(), vec![]);
    for (i, s) in sans.iter().enumerate() {
        if white { out.push(format!("{n}.")); } else if i == 0 { out.push(format!("{n}...")); }
        out.push(s.clone());
        if !white { n += 1; }
        white = !white;
    }
    out.join(" ")
}

pub fn val(r: Role) -> i32 {
    match r { Role::Pawn => 100, Role::Knight | Role::Bishop => 300, Role::Rook => 500, Role::Queen => 900, Role::King => 10_000 }
}
pub fn material(b: &Board, c: Color) -> i32 {
    [Role::Pawn, Role::Knight, Role::Bishop, Role::Rook, Role::Queen].iter().map(|r| (b.by_color(c) & b.by_role(*r)).count() as i32 * val(*r)).sum()
}

/// Pieces of `c` that are pinned to their own king.
pub fn pinned(b: &Board, c: Color) -> Bitboard {
    let mut out = Bitboard::EMPTY;
    let Some(k) = b.king_of(c) else { return out };
    let occ = b.occupied();
    let snipers = ((attacks::rook_attacks(k, Bitboard::EMPTY) & b.rooks_and_queens())
        | (attacks::bishop_attacks(k, Bitboard::EMPTY) & b.bishops_and_queens())) & b.by_color(!c);
    for s in snipers {
        let between = attacks::between(k, s) & occ;
        if between.count() == 1 { out = out | (between & b.by_color(c)); }
    }
    out
}

/// Static exchange evaluation: material won by playing `m` if both sides trade sensibly on its square.
pub fn see(p: &Chess, m: Move) -> i32 {
    let b = p.board();
    let (from, to) = match m { Move::Normal { from, to, .. } | Move::EnPassant { from, to } => (from, to), _ => return 0 };
    let promo = m.promotion().map_or(0, |r| val(r) - 100);
    let mut gain = vec![m.capture().map_or(0, val) + promo];
    let mut on_sq = val(m.promotion().unwrap_or(m.role()));
    let mut occ = b.occupied();
    occ.discard(from);
    if m.is_en_passant() { occ.discard(Square::from_coords(to.file(), from.rank())); }
    let pins = [pinned(b, Color::White), pinned(b, Color::Black)];
    let mut side = !p.turn();
    loop {
        let mut atk = b.attacks_to(to, side, occ) & occ & b.by_color(side);
        for s in atk & pins[if side.is_white() { 0 } else { 1 }] {
            if b.king_of(side).is_some_and(|k| !attacks::aligned(k, s, to)) { atk.discard(s); }
        }
        let Some(s) = atk.into_iter().min_by_key(|s| val(b.role_at(*s).unwrap())) else { break };
        let role = b.role_at(s).unwrap();
        if role == Role::King && (b.attacks_to(to, !side, occ) & occ & b.by_color(!side)).any() { break; }
        gain.push(on_sq - gain.last().unwrap());
        on_sq = val(role);
        occ.discard(s);
        side = !side;
    }
    while gain.len() > 1 {
        let g = gain.pop().unwrap();
        let l = gain.last_mut().unwrap();
        *l = -(-*l).max(g);
    }
    gain[0]
}

/// Same position with the other side to move, if that is legal.
pub fn flip(p: &Chess) -> Option<Chess> { p.clone().swap_turn().ok() }

/// Captures and promotions that win material for the side to move, best first.
pub fn winning_captures(p: &Chess) -> Vec<(Move, i32)> {
    let mut v: Vec<_> = p.legal_moves().into_iter().filter(|m| m.is_capture() || m.is_promotion()).map(|m| (m, see(p, m))).filter(|x| x.1 >= 100).collect();
    v.sort_by_key(|x| -x.1);
    v
}
pub fn mate_in_one(p: &Chess) -> Option<Move> { p.legal_moves().into_iter().find(|m| after(p, *m).is_checkmate()) }

pub fn is_endgame(b: &Board) -> bool {
    let np = |c| material(b, c) - 100 * (b.by_color(c) & b.pawns()).count() as i32;
    np(Color::White) <= 1300 && np(Color::Black) <= 1300
}
