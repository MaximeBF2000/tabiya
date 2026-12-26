//! Runs the Maia networks (https://github.com/CSSLab/maia-chess, GPL-3.0): small nets trained on millions
//! of Lichess games to predict the move a player of a given rating would make.

use shakmaty::{Chess, Color, EnPassantMode, Move, Position, Role, Square, zobrist::Zobrist64};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

const F: usize = 64;
type Planes = Vec<f32>; // [channel][64], square 0 = a1 seen by the side to move

// ---- just enough protobuf to read lc0 weight files ----
enum V<'a> { B(&'a [u8]), F(f32), N }
fn varint(b: &[u8], i: &mut usize) -> Option<u64> {
    let (mut r, mut s) = (0u64, 0);
    loop { let x = *b.get(*i)?; *i += 1; r |= ((x & 127) as u64) << s; s += 7; if x < 128 { return Some(r); } if s > 63 { return None; } }
}
fn fields(b: &[u8]) -> Option<Vec<(u64, V<'_>)>> {
    let (mut i, mut out) = (0, vec![]);
    while i < b.len() {
        let t = varint(b, &mut i)?;
        out.push((t >> 3, match t & 7 {
            0 => { varint(b, &mut i)?; V::N }
            1 => { i += 8; V::N }
            5 => { let v = f32::from_le_bytes(b.get(i..i + 4)?.try_into().ok()?); i += 4; V::F(v) }
            2 => { let n = varint(b, &mut i)? as usize; let v = b.get(i..i.checked_add(n)?)?; i += n; V::B(v) }
            _ => return None,
        }));
    }
    Some(out)
}
fn sub<'a>(b: &'a [u8], id: u64) -> Option<&'a [u8]> { fields(b)?.into_iter().find_map(|(f, v)| match v { V::B(x) if f == id => Some(x), _ => None }) }
/// A tensor stored as 16-bit steps between its smallest and largest value.
fn layer(b: &[u8], id: u64) -> Option<Vec<f32>> {
    let (mut lo, mut hi, mut raw) = (0.0, 0.0, &[][..]);
    for (f, v) in fields(sub(b, id)?)? { match (f, v) { (1, V::F(x)) => lo = x, (2, V::F(x)) => hi = x, (3, V::B(x)) => raw = x, _ => {} } }
    Some(raw.chunks_exact(2).map(|c| lo + u16::from_le_bytes([c[0], c[1]]) as f32 / 65535.0 * (hi - lo)).collect())
}

/// 3x3 convolution; batch normalisation is folded into the weights and biases on load.
struct Conv { w: Vec<f32>, b: Vec<f32>, inp: usize, out: usize }
impl Conv {
    fn load(b: &[u8], inp: usize, out: usize) -> Option<Conv> {
        let mut w = layer(b, 1)?;
        if w.len() != inp * out * 9 { return None; }
        let mut bias = layer(b, 2).unwrap_or(vec![0.0; out]);
        if let (Some(mean), Some(var)) = (layer(b, 3), layer(b, 4)) {
            let (g, beta) = (layer(b, 5).unwrap_or(vec![1.0; out]), layer(b, 6).unwrap_or(vec![0.0; out]));
            for o in 0..out {
                let k = g[o] / (var[o] + 1e-5).sqrt();
                for x in &mut w[o * inp * 9..(o + 1) * inp * 9] { *x *= k; }
                bias[o] = (bias[o] - mean[o]) * k + beta[o];
            }
        }
        // Reordered so that all output channels of one input value sit together.
        let mut r = vec![0.0; w.len()];
        for o in 0..out { for i in 0..inp { for k in 0..9 { r[(k * inp + i) * out + o] = w[(o * inp + i) * 9 + k]; } } }
        Some(Conv { w: r, b: bias, inp, out })
    }
    /// Input and output are [square][channel].
    fn run(&self, x: &[f32]) -> Planes {
        let mut y = vec![0.0f32; 64 * self.out];
        for (s, y) in y.chunks_exact_mut(self.out).enumerate() {
            y.copy_from_slice(&self.b);
            let (r, f) = ((s / 8) as i32, (s % 8) as i32);
            for k in 0..9 {
                let (rr, ff) = (r + k as i32 / 3 - 1, f + k as i32 % 3 - 1);
                if !(0..8).contains(&rr) || !(0..8).contains(&ff) { continue; }
                let at = (rr * 8 + ff) as usize * self.inp;
                for (i, v) in x[at..at + self.inp].iter().enumerate() {
                    if *v == 0.0 { continue; }
                    let w = &self.w[(k * self.inp + i) * self.out..][..self.out];
                    for (a, b) in y.iter_mut().zip(w) { *a += v * b; }
                }
            }
        }
        y
    }
}
fn relu(x: &mut [f32]) { for v in x { *v = v.max(0.0); } }

struct Block { a: Conv, b: Conv, w1: Vec<f32>, b1: Vec<f32>, w2: Vec<f32>, b2: Vec<f32> }
impl Block {
    fn run(&self, x: &mut [f32]) {
        let mut h = self.a.run(x); relu(&mut h);
        let mut y = self.b.run(&h);
        // Squeeze and excitation: rescale every channel from its average.
        let mut avg = [0.0f32; F];
        for s in y.chunks_exact(F) { for (a, v) in avg.iter_mut().zip(s) { *a += v / 64.0; } }
        let n = self.b1.len();
        let h: Vec<f32> = (0..n).map(|o| (self.b1[o] + (0..F).map(|i| self.w1[o * F + i] * avg[i]).sum::<f32>()).max(0.0)).collect();
        let g: Vec<f32> = (0..2 * F).map(|o| self.b2[o] + (0..n).map(|i| self.w2[o * n + i] * h[i]).sum::<f32>()).collect();
        for (sx, sy) in x.chunks_exact_mut(F).zip(y.chunks_exact_mut(F)) {
            for c in 0..F { sx[c] = (sx[c] + sy[c] / (1.0 + (-g[c]).exp()) + g[F + c]).max(0.0); }
        }
    }
}

struct Net { input: Conv, blocks: Vec<Block>, pol1: Conv, pol2: Conv }
impl Net {
    fn load(path: &Path) -> Option<Net> {
        let mut b = vec![];
        flate2::read::GzDecoder::new(std::fs::File::open(path).ok()?).read_to_end(&mut b).ok()?;
        let w = sub(&b, 10)?;
        let mut blocks = vec![];
        for (f, v) in fields(w)? {
            let V::B(r) = v else { continue };
            if f != 2 { continue; }
            let se = sub(r, 3)?;
            blocks.push(Block { a: Conv::load(sub(r, 1)?, F, F)?, b: Conv::load(sub(r, 2)?, F, F)?, w1: layer(se, 1)?, b1: layer(se, 2)?, w2: layer(se, 3)?, b2: layer(se, 4)? });
        }
        Some(Net { input: Conv::load(sub(w, 1)?, 112, F)?, blocks, pol1: Conv::load(sub(w, 11)?, F, F)?, pol2: Conv::load(sub(w, 3)?, F, 80)? })
    }
    fn run(&self, x: &[f32]) -> Planes {
        let mut h = self.input.run(x); relu(&mut h);
        for b in &self.blocks { b.run(&mut h); }
        let mut p = self.pol1.run(&h); relu(&mut p);
        self.pol2.run(&p)
    }
}

/// The 112 input planes: eight positions of history plus castling rights and the fifty-move counter.
fn encode(hist: &[Chess]) -> Planes {
    let mut x = vec![0.0f32; 64 * 112];
    let now = hist.last().unwrap();
    let us = now.turn();
    let flip = |s: Square| if us == Color::White { s as usize } else { s.flip_vertical() as usize };
    let key = |p: &Chess| p.zobrist_hash::<Zobrist64>(EnPassantMode::Legal);
    for i in 0..8 {
        // Before a set-up position its oldest board is repeated; the normal start has no history.
        let k = match (hist.len() - 1).checked_sub(i) { Some(k) => k, None if hist[0] == Chess::default() => break, None => 0 };
        let p = &hist[k];
        for (s, pc) in p.board().clone() {
            let role = match pc.role { Role::Pawn => 0, Role::Knight => 1, Role::Bishop => 2, Role::Rook => 3, Role::Queen => 4, Role::King => 5 };
            x[flip(s) * 112 + i * 13 + role + if pc.color == us { 0 } else { 6 }] = 1.0;
        }
        let h = key(p);
        if hist[..k].iter().any(|q| key(q) == h) { for s in 0..64 { x[s * 112 + i * 13 + 12] = 1.0; } }
    }
    use shakmaty::CastlingSide::{KingSide, QueenSide};
    let c = now.castles();
    let aux = [c.has(us, QueenSide) as u8 as f32, c.has(us, KingSide) as u8 as f32, c.has(!us, QueenSide) as u8 as f32, c.has(!us, KingSide) as u8 as f32, (us == Color::Black) as u8 as f32, now.halfmoves() as f32, 0.0, 1.0];
    for s in 0..64 { x[s * 112 + 104..s * 112 + 112].copy_from_slice(&aux); }
    x
}

/// Move as the nets spell it, seen by the side to move, to its place in the policy planes.
fn table() -> &'static HashMap<&'static str, usize> {
    static T: OnceLock<HashMap<&'static str, usize>> = OnceLock::new();
    T.get_or_init(|| include_str!("maia_moves.txt").split(' ').filter_map(|x| x.split_once(':')).map(|(m, i)| (m, i.parse().unwrap())).collect())
}

pub const LOW: f64 = 1100.0;
pub const HIGH: f64 = 1900.0;

pub struct Maia { dir: PathBuf, nets: Mutex<HashMap<u32, Arc<Net>>> }
impl Maia {
    pub fn new(dir: PathBuf) -> Maia { Maia { dir, nets: Default::default() } }
    fn net(&self, r: u32) -> Result<Arc<Net>, String> {
        let mut g = self.nets.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(n) = g.get(&r) { return Ok(n.clone()); }
        let n = Arc::new(Net::load(&self.dir.join(format!("maia-{r}.pb.gz"))).ok_or(format!("Could not read the Maia {r} network"))?);
        g.insert(r, n.clone());
        Ok(n)
    }
    /// Natural log of how likely a player rated `elo` (Lichess scale, 1100 to 1900) is to play each legal move.
    pub fn policy(&self, hist: &[Chess], elo: f64) -> Result<Vec<(Move, f64)>, String> {
        let e = elo.clamp(LOW, HIGH);
        let lo = ((e / 100.0).floor() * 100.0).min(HIGH - 100.0);
        let t = (e - lo) / 100.0;
        let p = hist.last().ok_or("no position")?;
        let x = encode(hist);
        let legal = p.legal_moves();
        let mut out: Vec<(Move, f64)> = legal.iter().map(|m| (*m, 0.0)).collect();
        for (r, share) in [(lo, 1.0 - t), (lo + 100.0, t)] {
            if share < 0.01 { continue; }
            let y = self.net(r as u32)?.run(&x);
            let l: Vec<f64> = legal.iter().map(|m| {
                let f = |s: Square| if p.turn() == Color::White { s } else { s.flip_vertical() };
                let mut k = format!("{}{}", f(m.from().unwrap()), f(m.to())); // castling is king takes rook, which is how `to` gives it
                match m.promotion() { Some(Role::Queen) => k.push('q'), Some(Role::Rook) => k.push('r'), Some(Role::Bishop) => k.push('b'), _ => {} }
                table().get(k.as_str()).map_or(-20.0, |i| y[i % 64 * 80 + i / 64] as f64)
            }).collect();
            let top = l.iter().cloned().fold(f64::MIN, f64::max);
            let z: f64 = l.iter().map(|v| (v - top).exp()).sum();
            for (o, v) in out.iter_mut().zip(&l) { o.1 += share * (v - top).exp() / z; }
        }
        for o in &mut out { o.1 = o.1.max(1e-9).ln(); }
        Ok(out)
    }
}
