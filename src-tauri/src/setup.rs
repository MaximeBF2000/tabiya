//! First start: downloads what the app needs but does not carry (Stockfish, the Maia networks, the Lichess
//! puzzles) into the `assets` folder next to the user's data. Interrupted downloads carry on where they stopped.
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{atomic::{AtomicU64, Ordering::Relaxed}, mpsc, Arc, Mutex};
use std::time::Duration;

type R<T> = Result<T, String>;
fn e(x: impl std::fmt::Display) -> String { x.to_string() }

const STOCKFISH: (&str, &str) = ("https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-macos-universal.tar.gz", "a1f0e3bcc5a6927a11fe6fc8e54a779754645f3c2bae2cf13420fd1957adaa77");
const MAIA: &str = "https://raw.githubusercontent.com/CSSLab/maia-chess/1303068186418e38e2e1f93f058e8efd9efccefd/maia_weights";
const NETS: [(u32, &str); 9] = [
    (1100, "e1cf1cd0c96b8a4fa6a275f4b9fd54ed1ffebf9fe44641b9fceded310e9619c4"), (1200, "ead4ba953f233ae732999ebc1e2b675378148527ebcfad2f0acbc5e4c224d98e"),
    (1300, "36195f87bf4761834baa0bf87472b18509a7261a9d7d6f1a8443261369a733f2"), (1400, "d5353ea6766356dad2d28920c6692f37a5f30963767f1a3105d33b4d0af011e8"),
    (1500, "35ab6f20421d59e1df3b17c5a5016947af4c6761368ef84044a9a9c7619a9a00"), (1600, "d2c9e5948581acf4b9fc0b1e720c5dc0fe64ce80cfc4a239d3f8a42e1176c876"),
    (1700, "d277eacd792d340a30abb464dc65127254e65cac57abca17facc469889b96478"), (1800, "0031ad7c4256b1fd09fbebd28418d644d68b26cd2a45df4967ccf5c7ec9c4965"),
    (1900, "e2f565f42d7cd9f122557e6dc4eb84e5bbaedceda1d404dc485d3611c7c97a12"),
];
const PUZZLES: &str = "https://database.lichess.org/lichess_db_puzzle.csv.zst";

/// Download sizes in bytes, for the progress bars. The puzzle dump grows a little every month.
const PARTS: [(&str, u64); 3] = [("engine", 82_323_876), ("maia", 11_573_411), ("puzzles", 311_006_374)];

#[derive(Default)]
struct Part { got: AtomicU64, size: AtomicU64, building: AtomicU64 }

pub struct Setup { dir: PathBuf, parts: [Part; 3], state: Mutex<(bool, Option<String>)> }

impl Setup {
    pub fn new(dir: PathBuf) -> Arc<Self> { Arc::new(Setup { dir, parts: Default::default(), state: Mutex::default() }) }
    pub fn stockfish(&self) -> PathBuf { self.dir.join("stockfish-19") }
    pub fn maia(&self) -> PathBuf { self.dir.join("maia") }
    pub fn puzzles(&self) -> PathBuf { self.dir.join("puzzles.sqlite") }
    /// Files only get their final name once complete and checked, so being there is enough.
    fn has(&self, i: usize) -> bool {
        match i { 0 => self.stockfish().exists(), 1 => NETS.iter().all(|n| self.net(n.0).exists()), _ => self.puzzles().exists() }
    }
    fn net(&self, r: u32) -> PathBuf { self.maia().join(format!("maia-{r}.pb.gz")) }
    pub fn ready(&self) -> bool { (0..3).all(|i| self.has(i)) }

    pub fn status(&self) -> Value {
        let (running, error) = self.state.lock().unwrap().clone();
        let parts: Vec<Value> = PARTS.iter().enumerate().map(|(i, (key, size))| {
            let p = &self.parts[i];
            let size = match p.size.load(Relaxed) { 0 => *size, s => s };
            json!({"key": key, "size": size, "got": if self.has(i) { size } else { p.got.load(Relaxed) }, "done": self.has(i), "building": p.building.load(Relaxed)})
        }).collect();
        json!({"ready": self.ready() && !running, "running": running, "error": error, "parts": parts})
    }

    pub fn start(self: &Arc<Self>) {
        { let mut s = self.state.lock().unwrap(); if s.0 { return; } *s = (true, None); }
        let me = self.clone();
        std::thread::spawn(move || {
            // A panic must not leave the screen waiting for ever.
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| me.run())).unwrap_or_else(|_| Err("Something went wrong while preparing the files.".into()));
            *me.state.lock().unwrap() = (false, r.err());
        });
    }

    fn run(&self) -> R<()> {
        fs::create_dir_all(self.maia()).map_err(e)?;
        let jobs: [fn(&Self) -> R<()>; 3] = [Self::get_engine, Self::get_maia, Self::get_puzzles];
        std::thread::scope(|s| {
            let h: Vec<_> = jobs.iter().enumerate().filter(|(i, _)| !self.has(*i)).map(|(_, f)| s.spawn(move || f(self))).collect();
            h.into_iter().map(|h| h.join().unwrap_or_else(|_| Err("Something went wrong while preparing the files.".into()))).fold(Ok(()), |a, b| a.and(b))
        })
    }

    fn get_engine(&self) -> R<()> {
        let (tar, out) = (self.dir.join("stockfish.tar.gz"), self.stockfish());
        download(STOCKFISH.0, &tar, Some(STOCKFISH.1), &self.parts[0])?;
        let x = std::process::Command::new("/usr/bin/tar").arg("-xzOf").arg(&tar).arg("stockfish/stockfish-macos-universal").output().map_err(e)?;
        let bin = apple_silicon(&x.stdout).ok_or("The Stockfish download could not be unpacked")?;
        let tmp = self.dir.join("stockfish.new");
        fs::write(&tmp, bin).map_err(e)?;
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755)).map_err(e)?;
        fs::rename(&tmp, out).map_err(e)?;
        let _ = fs::remove_file(tar);
        Ok(())
    }

    fn get_maia(&self) -> R<()> {
        for (r, sha) in NETS {
            let out = self.net(r);
            if out.exists() { self.parts[1].got.fetch_add(fs::metadata(&out).map_or(0, |m| m.len()), Relaxed); continue; }
            download(&format!("{MAIA}/maia-{r}.pb.gz"), &out, Some(sha), &self.parts[1])?;
        }
        Ok(())
    }

    fn get_puzzles(&self) -> R<()> {
        let dump = self.dir.join("puzzles.csv.zst");
        if !dump.exists() { download(PUZZLES, &dump, None, &self.parts[2])?; }
        let tmp = self.dir.join("puzzles.new");
        let r = build_puzzles(&dump, &tmp, &self.parts[2].building);
        if r.is_err() { let _ = fs::remove_file(&tmp); let _ = fs::remove_file(&dump); return r; }
        fs::rename(&tmp, self.puzzles()).map_err(e)?;
        let _ = fs::remove_file(dump);
        Ok(())
    }
}

/// The Apple silicon program inside a macOS universal binary.
fn apple_silicon(b: &[u8]) -> Option<&[u8]> {
    let n = |i: usize| b.get(i..i + 4).map(|x| u32::from_be_bytes(x.try_into().unwrap()) as usize);
    if n(0)? != 0xcafe_babe { return None; }
    (0..n(4)?.min(8)).map(|i| 8 + i * 20).find(|i| n(*i) == Some(0x0100_000c)).and_then(|i| b.get(n(i + 8)?..n(i + 8)? + n(i + 12)?))
}

/// Downloads to `<out>.part`, resuming if possible, and renames once complete and checked.
fn download(url: &str, out: &Path, sha: Option<&str>, p: &Part) -> R<()> {
    let name = out.file_name().unwrap().to_string_lossy().to_string();
    let (part, tag) = (out.with_file_name(format!("{name}.part")), out.with_file_name(format!("{name}.etag")));
    let before = p.got.load(Relaxed);
    let mut stuck = 0;
    loop {
        let had = fs::metadata(&part).map_or(0, |m| m.len());
        match fetch(url, &part, &tag, p, before) {
            Ok(()) => {
                let ok = match sha { None => true, Some(s) => {
                    let mut h = Sha256::new();
                    std::io::copy(&mut File::open(&part).map_err(e)?, &mut h).map_err(e)?;
                    h.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>() == s
                } };
                let _ = fs::remove_file(&tag);
                if ok { return fs::rename(&part, out).map_err(e); }
                let _ = fs::remove_file(&part);
                p.got.store(before, Relaxed);
                stuck += 1;
                if stuck >= 3 { return Err(format!("{name} did not match its checksum")); }
            }
            Err(Fail::Disk(x)) => return Err(format!("Could not save the download: {x}")),
            Err(Fail::Net(x)) => {
                // Only give up after three tries in a row without any progress.
                if fs::metadata(&part).map_or(0, |m| m.len()) > had { stuck = 0; } else { stuck += 1; }
                if stuck >= 3 {
                    let host = url.split('/').nth(2).unwrap_or(url);
                    return Err(format!("Could not download from {host}. Check your internet connection, then try again. ({x})"));
                }
                std::thread::sleep(Duration::from_secs(1 + stuck));
            }
        }
    }
}

enum Fail { Net(String), Disk(String) }

fn fetch(url: &str, part: &Path, tag: &Path, p: &Part, before: u64) -> Result<(), Fail> {
    let (net, disk) = (|x: String| Fail::Net(x), |x: std::io::Error| Fail::Disk(x.to_string()));
    let mut have = fs::metadata(part).map_or(0, |m| m.len());
    let etag = fs::read_to_string(tag).unwrap_or_default();
    if etag.is_empty() { have = 0; }
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(15))).timeout_recv_response(Some(Duration::from_secs(30))).build().into();
    let mut rq = agent.get(url).header("User-Agent", "Tabiya chess trainer").header("Accept-Encoding", "identity");
    // If-Range: the server sends the rest only when the file is still the same one.
    if have > 0 { rq = rq.header("Range", format!("bytes={have}-")).header("If-Range", &etag); }
    let rs = match rq.call() {
        Err(ureq::Error::StatusCode(416)) => { let _ = fs::remove_file(part); return Err(net("the partial file no longer fits".into())); }
        r => r.map_err(|x| net(x.to_string()))?,
    };
    if rs.status().as_u16() != 206 { have = 0; }
    let h = |k: &str| rs.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let left: Option<u64> = h("content-length").parse().ok();
    // Weak tags cannot be used to resume.
    let t = h("etag");
    fs::write(tag, if t.starts_with("W/") { "" } else { &t }).map_err(disk)?;
    if let Some(l) = left { if have + l > 50_000_000 { p.size.store(have + l, Relaxed); } }
    let mut f = fs::OpenOptions::new().create(true).write(true).truncate(have == 0).append(have > 0).open(part).map_err(disk)?;
    p.got.store(before + have, Relaxed);
    // Reading happens on its own thread, so a connection that goes silent is noticed.
    let (tx, rx) = mpsc::sync_channel::<Result<Vec<u8>, String>>(16);
    let mut body = rs.into_body().into_reader();
    std::thread::spawn(move || loop {
        let mut b = vec![0; 1 << 16];
        match body.read(&mut b) {
            Ok(0) => return,
            Ok(n) => { b.truncate(n); if tx.send(Ok(b)).is_err() { return; } }
            Err(x) => { let _ = tx.send(Err(x.to_string())); return; }
        }
    });
    let mut n = 0;
    loop {
        match rx.recv_timeout(Duration::from_secs(30)) {
            Ok(Ok(b)) => { f.write_all(&b).map_err(disk)?; n += b.len() as u64; p.got.fetch_add(b.len() as u64, Relaxed); }
            Ok(Err(x)) => return Err(net(x)),
            Err(mpsc::RecvTimeoutError::Timeout) => return Err(net("the connection went silent".into())),
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    if left.is_some_and(|l| l != n) { return Err(net("the download was cut short".into())); }
    f.sync_all().map_err(disk)
}

struct Puzzle { id: String, fen: String, moves: String, rating: i64, themes: String, opening: String }
#[derive(PartialEq)]
struct Rank(f64, Arc<Puzzle>);
impl PartialEq for Puzzle { fn eq(&self, o: &Self) -> bool { self.id == o.id } }
impl Eq for Rank {}
impl Ord for Rank { fn cmp(&self, o: &Self) -> std::cmp::Ordering { self.0.total_cmp(&o.0).then_with(|| self.1.id.cmp(&o.1.id)) } }
impl PartialOrd for Rank { fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> { Some(self.cmp(o)) } }
type Heap = BinaryHeap<Reverse<Rank>>;

struct Counted<'a>(File, &'a AtomicU64);
impl Read for Counted<'_> { fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> { let n = self.0.read(b)?; self.1.fetch_add(n as u64, Relaxed); Ok(n) } }

/// Keeps the best-liked, best-measured puzzles in each 50-point rating band, and enough of every theme,
/// so beginners and very strong players both get a deep pool.
pub fn build_puzzles(dump: &Path, out: &Path, progress: &AtomicU64) -> R<()> {
    const PER_BAND: usize = 13_000;
    const PER_THEME: usize = 250;
    const COMMON: [&str; 13] = ["master", "masterVsMaster", "superGM", "oneMove", "short", "long", "veryLong", "crushing", "advantage", "equality", "mate", "middlegame", "opening"];
    progress.store(1, Relaxed);
    let _ = fs::remove_file(out);
    let push = |h: &mut Heap, cap: usize, r: Rank| if h.len() < cap { h.push(Reverse(r)); } else if r > h.peek().unwrap().0 { h.pop(); h.push(Reverse(r)); };
    let (mut bands, mut rare): (HashMap<i64, Heap>, HashMap<(String, i64), Heap>) = Default::default();
    let mut rd = BufReader::with_capacity(1 << 20, zstd::Decoder::new(Counted(File::open(dump).map_err(e)?, progress)).map_err(e)?);
    let mut line = String::new();
    rd.read_line(&mut line).map_err(e)?;
    if !line.starts_with("PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl") { return Err("Lichess changed the format of its puzzle file".into()); }
    loop {
        line.clear();
        if rd.read_line(&mut line).map_err(e)? == 0 { break; }
        let c: Vec<&str> = line.trim_end().split(',').collect();
        if c.len() < 9 { continue; }
        let n = |i: usize| c[i].parse::<i64>().unwrap_or(0);
        let (rating, dev, pop, plays) = (n(3), n(4), n(5), n(6));
        if dev > 110 || pop < 70 || plays < 40 { continue; }
        let score = pop as f64 + plays.min(3000) as f64 / 200.0 - dev as f64 / 10.0;
        let z = Arc::new(Puzzle { id: c[0].into(), fen: c[1].into(), moves: c[2].into(), rating, themes: c[7].into(), opening: c.get(9).and_then(|o| o.split(' ').next()).unwrap_or("").into() });
        push(bands.entry(rating / 50).or_default(), PER_BAND, Rank(score, z.clone()));
        for t in c[7].split_whitespace().filter(|t| !COMMON.contains(t)) { push(rare.entry((t.into(), rating / 200)).or_default(), PER_THEME, Rank(score, z.clone())); }
    }
    let chosen: std::collections::BTreeMap<String, Arc<Puzzle>> = bands.into_values().chain(rare.into_values()).flatten().map(|r| (r.0 .1.id.clone(), r.0 .1)).collect();
    if chosen.len() < 100_000 { return Err("The puzzle file from Lichess was incomplete".into()); }
    let mut db = Connection::open(out).map_err(e)?;
    db.execute_batch("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; PRAGMA page_size=8192;
        CREATE TABLE puzzle(id INTEGER PRIMARY KEY, lid TEXT, fen TEXT, moves TEXT, rating INT, themes TEXT, opening TEXT);
        CREATE TABLE theme(id INTEGER PRIMARY KEY, name TEXT UNIQUE, n INT);
        CREATE TABLE pt(theme INT, rating INT, puzzle INT, PRIMARY KEY(theme, rating, puzzle)) WITHOUT ROWID;").map_err(e)?;
    let tx = db.transaction().map_err(e)?;
    {
        let (mut ids, mut names): (HashMap<String, usize>, Vec<(String, i64)>) = (HashMap::from([("all".into(), 0)]), vec![("all".into(), 0)]);
        let mut pt = vec![];
        let mut q = tx.prepare("INSERT INTO puzzle VALUES(?,?,?,?,?,?,?)").map_err(e)?;
        for (i, z) in chosen.values().enumerate() {
            let i = i as i64 + 1;
            q.execute(params![i, z.id, z.fen, z.moves, z.rating, z.themes, z.opening]).map_err(e)?;
            for t in std::iter::once("all").chain(z.themes.split_whitespace()) {
                let k = *ids.entry(t.into()).or_insert_with(|| { names.push((t.into(), 0)); names.len() - 1 });
                names[k].1 += 1;
                pt.push((k as i64, z.rating, i));
            }
        }
        pt.sort_unstable();
        let mut q = tx.prepare("INSERT INTO pt VALUES(?,?,?)").map_err(e)?;
        for (a, b, c) in pt { q.execute([a, b, c]).map_err(e)?; }
        let mut q = tx.prepare("INSERT INTO theme VALUES(?,?,?)").map_err(e)?;
        for (i, (n, c)) in names.iter().enumerate() { q.execute(params![i as i64, n, c]).map_err(e)?; }
    }
    tx.commit().map_err(e)?;
    db.execute_batch("CREATE UNIQUE INDEX lid ON puzzle(lid); CREATE INDEX op ON puzzle(opening, rating); ANALYZE;").map_err(e)
}

/// Where development tools and tests find the files: TABIYA_ASSETS, else the installed app's folder.
pub fn dev_assets() -> PathBuf {
    std::env::var_os("TABIYA_ASSETS").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(std::env::var("HOME").unwrap_or_default()).join("Library/Application Support/com.tabiya.trainer/assets"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn picks_the_apple_silicon_half() {
        let mut b = vec![];
        for x in [0xcafe_babeu32, 2, 0x0100_0007, 3, 48, 4, 0, 0x0100_000c, 0, 52, 4, 0] { b.extend(x.to_be_bytes()); }
        b.extend(b"x86_arm_");
        assert_eq!(super::apple_silicon(&b), Some(&b"arm_"[..]));
        assert_eq!(super::apple_silicon(b"<html>not found"), None);
    }
}
