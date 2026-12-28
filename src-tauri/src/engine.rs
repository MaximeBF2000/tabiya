//! Stockfish process manager: cancellable searches over UCI.
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};

/// One principal variation. Scores are always from White's point of view.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Line {
    pub depth: u32,
    pub cp: Option<i32>,
    pub mate: Option<i32>,
    pub pv: Vec<String>,
}

impl Line {
    /// Win probability for White, 0..100.
    pub fn win(&self) -> f64 {
        match (self.mate, self.cp) {
            (Some(m), _) => if m > 0 { 100.0 } else { 0.0 },
            (_, Some(cp)) => win_pct(cp),
            _ => 50.0,
        }
    }
    pub fn win_for(&self, white: bool) -> f64 {
        if white { self.win() } else { 100.0 - self.win() }
    }
    /// Centipawns with mates folded in, for White.
    pub fn score(&self) -> i32 {
        match self.mate {
            Some(m) if m > 0 => 10_000 - m * 10,
            Some(m) => -10_000 - m * 10,
            None => self.cp.unwrap_or(0),
        }
    }
}

pub fn win_pct(cp: i32) -> f64 {
    100.0 / (1.0 + (-0.003_682_08 * cp.clamp(-1500, 1500) as f64).exp())
}

#[derive(Clone, Debug, Default)]
pub struct Go {
    pub fen: String,
    pub moves: Vec<String>,
    pub depth: Option<u32>,
    pub movetime: Option<u64>,
    pub nodes: Option<u64>,
    pub multipv: u32,
}

struct Proc {
    child: Child,
    out: BufReader<ChildStdout>,
    multipv: u32,
}

impl Drop for Proc {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct Engine {
    path: PathBuf,
    threads: u32,
    hash: u32,
    token: AtomicU64,
    stdin: Mutex<Option<ChildStdin>>,
    proc: Mutex<Option<Proc>>,
}

impl Engine {
    pub fn new(path: PathBuf, threads: u32, hash: u32) -> Self {
        Engine { path, threads, hash, token: AtomicU64::new(0), stdin: Mutex::new(None), proc: Mutex::new(None) }
    }

    /// Cancels whatever is running and returns the token for the next search.
    pub fn begin(&self) -> u64 {
        let t = self.token.fetch_add(1, Ordering::SeqCst) + 1;
        if let Some(s) = self.stdin.lock().unwrap().as_mut() {
            let _ = writeln!(s, "stop");
            let _ = s.flush();
        }
        t
    }

    fn spawn(&self) -> Result<Proc, String> {
        let mut cmd = Command::new(&self.path);
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        // CREATE_NO_WINDOW: without it every engine opens a console window.
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000);
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Could not start Stockfish: {e}"))?;
        let mut stdin = child.stdin.take().unwrap();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        write!(stdin, "uci\nsetoption name Threads value {}\nsetoption name Hash value {}\nisready\n", self.threads, self.hash)
            .and_then(|_| stdin.flush())
            .map_err(|e| e.to_string())?;
        let mut line = String::new();
        loop {
            line.clear();
            if out.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
                return Err("Stockfish exited during startup".into());
            }
            if line.trim() == "readyok" { break; }
        }
        *self.stdin.lock().unwrap() = Some(stdin);
        Ok(Proc { child, out, multipv: 1 })
    }

    /// Runs a search. `Ok(None)` means a newer request replaced this one.
    pub fn search(&self, token: u64, go: &Go, on: &mut dyn FnMut(u32, &[Line])) -> Result<Option<Vec<Line>>, String> {
        let mut guard = self.proc.lock().unwrap_or_else(|p| p.into_inner());
        for attempt in 0..2 {
            if self.token.load(Ordering::SeqCst) != token { return Ok(None); }
            if guard.is_none() { *guard = Some(self.spawn()?); }
            match self.run(guard.as_mut().unwrap(), token, go, on) {
                Ok(v) => return Ok(v),
                Err(e) => {
                    *self.stdin.lock().unwrap() = None;
                    *guard = None;
                    if attempt == 1 { return Err(e); }
                }
            }
        }
        unreachable!()
    }

    fn run(&self, p: &mut Proc, token: u64, go: &Go, on: &mut dyn FnMut(u32, &[Line])) -> Result<Option<Vec<Line>>, String> {
        let white = go.fen.split(' ').nth(1) != Some("b");
        let white = if go.moves.len() % 2 == 0 { white } else { !white };
        {
            let mut g = self.stdin.lock().unwrap();
            // Checked under the stdin lock so a concurrent `begin` either aborts us here or stops the search.
            if self.token.load(Ordering::SeqCst) != token { return Ok(None); }
            let s = g.as_mut().ok_or("engine closed")?;
            let mut cmd = String::new();
            let mpv = go.multipv.max(1);
            if p.multipv != mpv {
                cmd += &format!("setoption name MultiPV value {mpv}\n");
                p.multipv = mpv;
            }
            cmd += &format!("position fen {}", go.fen);
            if !go.moves.is_empty() { cmd += " moves "; cmd += &go.moves.join(" "); }
            cmd += "\ngo";
            if let Some(d) = go.depth { cmd += &format!(" depth {d}"); }
            if let Some(t) = go.movetime { cmd += &format!(" movetime {t}"); }
            if let Some(n) = go.nodes { cmd += &format!(" nodes {n}"); }
            cmd.push('\n');
            s.write_all(cmd.as_bytes()).and_then(|_| s.flush()).map_err(|e| e.to_string())?;
        }
        let mut lines: Vec<Line> = Vec::new();
        let mut buf = String::new();
        loop {
            buf.clear();
            if p.out.read_line(&mut buf).map_err(|e| e.to_string())? == 0 { return Err("Stockfish stopped unexpectedly".into()); }
            if buf.starts_with("bestmove") { break; }
            if let Some((idx, l)) = parse_info(&buf, white) {
                if lines.len() < idx { lines.resize(idx, Line::default()); }
                let depth = l.depth;
                lines[idx - 1] = l;
                if self.token.load(Ordering::SeqCst) == token && lines.iter().all(|x| x.depth == depth) { on(depth, &lines); }
            }
        }
        if self.token.load(Ordering::SeqCst) != token { return Ok(None); }
        lines.retain(|l| !l.pv.is_empty());
        Ok(Some(lines))
    }
}

fn parse_info(s: &str, white: bool) -> Option<(usize, Line)> {
    if !s.starts_with("info ") || s.contains("bound") { return None; }
    let sign = if white { 1 } else { -1 };
    let (mut l, mut idx) = (Line::default(), 1usize);
    let mut it = s.split_ascii_whitespace();
    while let Some(t) = it.next() {
        match t {
            "string" => return None,
            "depth" => l.depth = it.next()?.parse().ok()?,
            "multipv" => idx = it.next()?.parse().ok()?,
            "cp" => l.cp = Some(it.next()?.parse::<i32>().ok()? * sign),
            "mate" => l.mate = Some(it.next()?.parse::<i32>().ok()? * sign),
            "pv" => { l.pv = it.map(String::from).collect(); break; }
            _ => {}
        }
    }
    (!l.pv.is_empty() && idx > 0).then_some((idx, l))
}

/// A set of single-threaded engines for reviews and one-off evaluations.
pub struct Pool {
    free: Mutex<Vec<Arc<Engine>>>,
    cv: Condvar,
    pub size: usize,
}

impl Pool {
    pub fn new(path: PathBuf, size: usize) -> Self {
        Pool { free: Mutex::new((0..size).map(|_| Arc::new(Engine::new(path.clone(), 1, 32))).collect()), cv: Condvar::new(), size }
    }
    pub fn eval(&self, go: &Go) -> Result<Vec<Line>, String> {
        let e = {
            let mut g = self.free.lock().unwrap();
            loop {
                if let Some(e) = g.pop() { break e; }
                g = self.cv.wait(g).unwrap();
            }
        };
        let t = e.begin();
        let r = e.search(t, go, &mut |_, _| {});
        self.free.lock().unwrap().push(e);
        self.cv.notify_one();
        r.map(|v| v.unwrap_or_default())
    }
}
