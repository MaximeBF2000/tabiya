//! User data (games, ratings, spaced repetition) and the bundled read-only puzzle database.
use rusqlite::{params, Connection, OpenFlags, OptionalExtension, Row};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now() -> i64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64 }
const DAY: i64 = 86_400;
type R<T> = Result<T, String>;
fn e<E: std::fmt::Display>(x: E) -> String { x.to_string() }

pub struct Db {
    user: Mutex<Connection>,
    puzzles: Mutex<Connection>,
    recent: Mutex<HashSet<String>>,
    /// Opening names as the puzzle data spells them, found by their plain form.
    spelled: std::sync::OnceLock<std::collections::HashMap<String, String>>,
}

const SCHEMA: &str = "
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS game(id INTEGER PRIMARY KEY, ts INT, updated INT, white TEXT, black TEXT, color TEXT, bot TEXT, bot_elo INT, style TEXT,
  result TEXT, termination TEXT, start_fen TEXT, moves TEXT, tc TEXT, rated INT, opening TEXT, eco TEXT, accuracy REAL, opp_accuracy REAL, review TEXT);
CREATE TABLE IF NOT EXISTS error(game INT REFERENCES game(id) ON DELETE CASCADE, ply INT, motif TEXT, class TEXT, phase TEXT);
CREATE TABLE IF NOT EXISTS attempt(id INTEGER PRIMARY KEY, ts INT, puzzle TEXT, rating INT, themes TEXT, solved INT, ms INT, mode TEXT);
CREATE INDEX IF NOT EXISTS attempt_ts ON attempt(ts);
CREATE TABLE IF NOT EXISTS card(kind TEXT, key TEXT, data TEXT, ease REAL DEFAULT 2.3, ival REAL DEFAULT 0, due INT, reps INT DEFAULT 0, lapses INT DEFAULT 0, PRIMARY KEY(kind,key));
CREATE TABLE IF NOT EXISTS rating(ts INT, kind TEXT, value REAL);
CREATE TABLE IF NOT EXISTS score(ts INT, mode TEXT, value INT);
";

/// Adds what older databases lack. Existing rows are never touched.
fn migrate(c: &Connection) -> R<()> {
    let have: HashSet<String> = {
        let mut s = c.prepare("SELECT name FROM pragma_table_info('game')").map_err(e)?;
        let v = s.query_map([], |r| r.get(0)).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        v
    };
    for (n, t) in [("source", "TEXT"), ("ext", "TEXT"), ("my_elo", "INT"), ("opp_elo", "INT"), ("clocks", "TEXT"), ("url", "TEXT")] {
        if !have.contains(n) { c.execute_batch(&format!("ALTER TABLE game ADD COLUMN {n} {t}")).map_err(e)?; }
    }
    c.execute_batch("CREATE UNIQUE INDEX IF NOT EXISTS game_ext ON game(ext) WHERE ext IS NOT NULL;").map_err(e)
}

/// "Sicilian Defense: Najdorf Variation" -> "Sicilian Defense".
pub fn family(o: &str) -> &str { o.split([':', ',']).next().unwrap_or(o).trim() }

/// Puzzle data writes openings without accents or apostrophes; this makes both spellings meet.
pub fn plain(o: &str) -> String {
    o.chars().filter_map(|c| Some(match c { '\'' | '’' | '.' => return None, ' ' => '_', 'ä' | 'á' | 'à' | 'ã' => 'a', 'ö' | 'ó' | 'ø' => 'o', 'ü' | 'ú' => 'u', 'é' | 'è' | 'ê' => 'e', 'í' => 'i', 'ç' | 'ć' | 'č' => 'c', 'ñ' | 'ń' => 'n', 'š' | 'ś' => 's', 'ž' | 'ż' => 'z', 'ł' => 'l', 'Á' => 'A', 'Ö' => 'O', c => c })).collect::<String>().to_lowercase()
}

/// The same players on both sites: Chess.com blitz, Chess.com rapid, Lichess blitz, Lichess rapid.
/// ChessGoals' comparison, July 2026: https://chessgoals.com/rating-comparison/
const SITES: &[(f64, f64, f64, f64)] = &[(500.,815.,1090.,1290.),(600.,905.,1160.,1360.),(700.,995.,1225.,1425.),(800.,1085.,1290.,1490.),(900.,1170.,1360.,1555.),(1000.,1255.,1425.,1615.),(1100.,1340.,1490.,1680.),(1200.,1420.,1555.,1740.),(1300.,1500.,1620.,1795.),(1400.,1580.,1685.,1850.),(1500.,1655.,1755.,1905.),(1600.,1730.,1820.,1960.),(1700.,1800.,1885.,2015.),(1800.,1870.,1950.,2065.),(1900.,1935.,2015.,2115.),(2000.,1995.,2080.,2165.),(2100.,2055.,2145.,2215.),(2200.,2110.,2210.,2260.),(2300.,2165.,2275.,2310.),(2400.,2215.,2340.,2355.),(2500.,2260.,2410.,2400.),(2600.,2300.,2475.,2445.),(2700.,2340.,2540.,2490.),(2800.,2375.,2610.,2530.),(2900.,2405.,2675.,2575.),(3000.,2430.,2745.,2615.)];

/// Puts a rating on the Lichess scale. Ratings inside Tabiya (`source` "tabiya") follow Chess.com rapid.
/// `base` is the clock in seconds: Chess.com counts ten minutes and up as rapid.
pub fn to_lichess(source: &str, base: f64, elo: f64) -> f64 {
    let t: Vec<(f64, f64)> = match source {
        "chesscom" if base > 0.0 && base < 600.0 => SITES.iter().map(|r| (r.0, r.2)).collect(),
        "chesscom" | "tabiya" => SITES.iter().map(|r| (r.1, r.3)).collect(),
        _ => return elo,
    };
    // Straight lines between rows, carried on at both ends.
    let i = t.iter().position(|r| r.0 >= elo).unwrap_or(t.len() - 1).max(1);
    let (p, q) = if elo > t[t.len() - 1].0 { (t[t.len() - 6], t[t.len() - 1]) } else if i == 1 { (t[0], t[5]) } else { (t[i - 1], t[i]) };
    (p.1 + (q.1 - p.1) * (elo - p.0) / (q.0 - p.0)).max(400.0)
}

/// Glicko-1 update of one rating against a single opponent.
pub fn glicko(r: f64, rd: f64, opp: f64, opp_rd: f64, score: f64) -> (f64, f64) {
    let q = 10f64.ln() / 400.0;
    let g = 1.0 / (1.0 + 3.0 * q * q * opp_rd * opp_rd / (std::f64::consts::PI.powi(2))).sqrt();
    let ex = 1.0 / (1.0 + 10f64.powf(-g * (r - opp) / 400.0));
    let d2 = 1.0 / (q * q * g * g * ex * (1.0 - ex));
    let den = 1.0 / (rd * rd) + 1.0 / d2;
    ((r + q / den * g * (score - ex)).clamp(100.0, 3400.0), (1.0 / den).sqrt().max(45.0))
}

fn puzzle_json(r: &Row) -> rusqlite::Result<Value> {
    let (themes, moves): (String, String) = (r.get(4)?, r.get(2)?);
    Ok(json!({"id": r.get::<_, String>(0)?, "fen": r.get::<_, String>(1)?, "moves": moves.split(' ').collect::<Vec<_>>(),
        "rating": r.get::<_, i64>(3)?, "themes": themes.split(' ').collect::<Vec<_>>(), "opening": r.get::<_, Option<String>>(5)?}))
}

impl Db {
    pub fn open(user: &Path, puzzles: &Path) -> R<Self> {
        let u = Connection::open(user).map_err(e)?;
        u.execute_batch(SCHEMA).map_err(e)?;
        migrate(&u)?;
        let p = Connection::open_with_flags(puzzles, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|x| format!("Puzzle database missing: {x}"))?;
        let recent = {
            let mut s = u.prepare("SELECT puzzle FROM attempt ORDER BY ts DESC LIMIT 20000").map_err(e)?;
            let v = s.query_map([], |r| r.get(0)).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
            v
        };
        Ok(Db { user: Mutex::new(u), puzzles: Mutex::new(p), recent: Mutex::new(recent), spelled: Default::default() })
    }

    pub fn get(&self, key: &str) -> R<Value> {
        let s: Option<String> = self.user.lock().unwrap().query_row("SELECT value FROM kv WHERE key=?", [key], |r| r.get(0)).optional().map_err(e)?;
        Ok(s.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null))
    }
    pub fn set(&self, key: &str, v: &Value) -> R<()> {
        self.user.lock().unwrap().execute("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2", params![key, v.to_string()]).map_err(e)?;
        Ok(())
    }

    pub fn rating(&self, kind: &str) -> R<(f64, f64, i64)> {
        let v = self.get(&format!("rating.{kind}"))?;
        Ok((v["r"].as_f64().unwrap_or(1000.0), v["rd"].as_f64().unwrap_or(150.0), v["n"].as_i64().unwrap_or(0)))
    }
    /// Sets a starting rating from the onboarding choice.
    pub fn seed_rating(&self, r: f64) -> R<()> {
        for k in ["puzzle", "play"] { self.set(&format!("rating.{k}"), &json!({"r": r, "rd": 150.0, "n": 0}))?; }
        Ok(())
    }
    pub fn rate(&self, kind: &str, opp: f64, opp_rd: f64, score: f64) -> R<Value> {
        let (r, rd, n) = self.rating(kind)?;
        let (r2, rd2) = glicko(r, rd, opp, opp_rd, score);
        self.set(&format!("rating.{kind}"), &json!({"r": r2, "rd": rd2, "n": n + 1}))?;
        self.user.lock().unwrap().execute("INSERT INTO rating VALUES(?,?,?)", params![now(), kind, r2]).map_err(e)?;
        Ok(json!({"before": r.round(), "after": r2.round(), "delta": (r2.round() - r.round())}))
    }

    // ---- puzzles ----
    pub fn themes(&self) -> R<Value> {
        let c = self.puzzles.lock().unwrap();
        let mut s = c.prepare("SELECT name,n FROM theme").map_err(e)?;
        let v = s.query_map([], |r| Ok((r.get::<_, String>(0)?, json!(r.get::<_, i64>(1)?)))).map_err(e)?.collect::<Result<serde_json::Map<_, _>, _>>().map_err(e)?;
        Ok(Value::Object(v))
    }
    pub fn puzzle(&self, id: &str) -> R<Value> {
        self.puzzles.lock().unwrap().query_row("SELECT lid,fen,moves,rating,themes,opening FROM puzzle WHERE lid=?", [id], puzzle_json).map_err(e)
    }
    /// A fresh puzzle near `rating`; widens the search when a theme has nothing at that level.
    pub fn next_puzzle(&self, theme: &str, rating: i64, spread: i64) -> R<Value> {
        let c = self.puzzles.lock().unwrap();
        let tid: i64 = c.query_row("SELECT id FROM theme WHERE name=?", [theme], |r| r.get(0)).map_err(|_| format!("Unknown puzzle theme {theme}"))?;
        let max: i64 = c.query_row("SELECT max(id) FROM puzzle", [], |r| r.get(0)).map_err(e)?;
        let seen = self.recent.lock().unwrap();
        for k in [1, 1, 1, 3, 6, 40] {
            let w = (spread * k).max(10);
            let r0 = rating + rand::random_range(-w..=w);
            let mut best: Option<Value> = None;
            for asc in [true, false] {
                let sql = format!("SELECT p.lid,p.fen,p.moves,p.rating,p.themes,p.opening FROM (SELECT puzzle,rating FROM pt WHERE theme=?1 AND (rating,puzzle){}(?2,?3) ORDER BY rating {d},puzzle {d} LIMIT 24) x JOIN puzzle p ON p.id=x.puzzle",
                    if asc { ">=" } else { "<" }, d = if asc { "ASC" } else { "DESC" });
                let mut s = c.prepare_cached(&sql).map_err(e)?;
                let found: Vec<Value> = s.query_map(params![tid, r0, rand::random_range(0..=max)], puzzle_json).map_err(e)?.filter_map(Result::ok).filter(|p| !seen.contains(p["id"].as_str().unwrap())).collect();
                for p in found {
                    let d = |v: &Value| (v["rating"].as_i64().unwrap() - r0).abs();
                    if best.as_ref().is_none_or(|b| d(&p) < d(b)) { best = Some(p); }
                }
            }
            if let Some(b) = best { if (b["rating"].as_i64().unwrap() - rating).abs() <= w * 2 || k == 40 { return Ok(b); } }
        }
        Err("You have solved every puzzle in this category. Try another theme or level.".into())
    }
    /// A puzzle from one opening. `side` limits it to puzzles solved with that colour.
    pub fn next_opening_puzzle(&self, opening: &str, side: Option<&str>, rating: i64) -> R<Value> {
        let c = self.puzzles.lock().unwrap();
        let seen = self.recent.lock().unwrap();
        let spelled = self.spelled.get_or_init(|| {
            let all = || -> rusqlite::Result<Vec<String>> { c.prepare("SELECT DISTINCT opening FROM puzzle WHERE opening!=''")?.query_map([], |r| r.get(0))?.collect() };
            all().unwrap_or_default().into_iter().map(|o| (plain(&o), o)).collect()
        });
        let opening = spelled.get(&plain(opening)).ok_or("There are no puzzles from this opening.")?;
        // The stored position has the opponent to move first, so White solves when Black is to move.
        let turn = match side { Some("white") => "% b %", Some("black") => "% w %", _ => "%" };
        let mut s = c.prepare_cached("SELECT lid,fen,moves,rating,themes,opening FROM puzzle WHERE opening=?1 AND fen LIKE ?2 ORDER BY abs(rating-?3) LIMIT 400").map_err(e)?;
        let all: Vec<Value> = s.query_map(params![opening, turn, rating + rand::random_range(-60..=60)], puzzle_json).map_err(e)?.filter_map(Result::ok).filter(|p| !seen.contains(p["id"].as_str().unwrap())).take(30).collect();
        if all.is_empty() { return Err("You have solved every puzzle from this opening at your level.".into()); }
        let i = rand::random_range(0..all.len());
        Ok(all[i].clone())
    }
    /// Openings with enough puzzles, those you actually play first.
    pub fn puzzle_openings(&self, names: &std::collections::HashMap<String, String>) -> R<Value> {
        let mut mine: std::collections::HashMap<String, [i64; 4]> = Default::default();
        {
            let c = self.user.lock().unwrap();
            let mut s = c.prepare("SELECT opening,color,result FROM game WHERE opening IS NOT NULL AND result!='*'").map_err(e)?;
            for r in s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).map_err(e)? {
                let (o, col, res) = r.map_err(e)?;
                let m = mine.entry(plain(family(&o))).or_default();
                m[0] += 1; if col == "white" { m[1] += 1 }
                if (res == "1-0") == (col == "white") && res != "1/2-1/2" { m[2] += 1 }
                if res == "1/2-1/2" { m[3] += 1 }
            }
        }
        let c = self.puzzles.lock().unwrap();
        let mut s = c.prepare("SELECT opening,count(*) FROM puzzle WHERE opening IS NOT NULL AND opening!='' GROUP BY opening HAVING count(*)>=40 ORDER BY 2 DESC").map_err(e)?;
        let mut v: Vec<(i64, Value)> = s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))).map_err(e)?.filter_map(Result::ok).map(|(k, n)| {
            let m = mine.get(&plain(&k)).copied().unwrap_or_default();
            (m[0], json!({"key": k, "name": names.get(&plain(&k)).cloned().unwrap_or_else(|| k.replace('_', " ")), "n": n, "games": m[0], "white": m[1], "wins": m[2], "draws": m[3]}))
        }).collect();
        v.sort_by_key(|x| -x.0); // stable, so ties stay ordered by size
        Ok(json!(v.into_iter().map(|x| x.1).collect::<Vec<_>>()))
    }
    /// Every puzzle you attempted, latest first, one entry per puzzle.
    pub fn puzzle_history(&self, a: &Value) -> R<Value> {
        let having = match a["filter"].as_str() { Some("failed") => "HAVING last=0", Some("solved") => "HAVING last=1", _ => "" };
        let theme = a["theme"].as_str().filter(|t| *t != "all").map_or("%".to_string(), |t| format!("% {t} %"));
        let (limit, offset) = (a["limit"].as_i64().unwrap_or(48), a["offset"].as_i64().unwrap_or(0));
        let (rows, total) = {
            let c = self.user.lock().unwrap();
            // SQLite takes `solved` from the row that holds max(id), which is the latest attempt.
            let base = format!("SELECT puzzle, max(id) mid, solved last, ts, count(*) n, sum(solved) ok, ms FROM attempt WHERE ' '||themes||' ' LIKE ?1 GROUP BY puzzle {having}");
            let total: i64 = c.query_row(&format!("SELECT count(*) FROM ({base})"), [&theme], |r| r.get(0)).map_err(e)?;
            let mut s = c.prepare(&format!("{base} ORDER BY mid DESC LIMIT ?2 OFFSET ?3")).map_err(e)?;
            let v = s.query_map(params![theme, limit, offset], |r| Ok((r.get::<_, String>(0)?, json!({"solved": r.get::<_, bool>(2)?, "ts": r.get::<_, i64>(3)?, "tries": r.get::<_, i64>(4)?, "ok": r.get::<_, i64>(5)?, "ms": r.get::<_, i64>(6)?})))).map_err(e)?.collect::<Result<Vec<_>, _>>().map_err(e)?;
            (v, total)
        };
        let out: Vec<Value> = rows.into_iter().filter_map(|(id, mut h)| { h["puzzle"] = self.puzzle(&id).ok()?; Some(h) }).collect();
        Ok(json!({"total": total, "rows": out}))
    }
    pub fn attempt(&self, a: &Value) -> R<Value> {
        let (id, rating, solved) = (a["id"].as_str().ok_or("id")?, a["rating"].as_i64().unwrap_or(1500), a["solved"].as_bool().unwrap_or(false));
        self.recent.lock().unwrap().insert(id.into());
        let mode = a["mode"].as_str().unwrap_or("train");
        self.user.lock().unwrap().execute("INSERT INTO attempt(ts,puzzle,rating,themes,solved,ms,mode) VALUES(?,?,?,?,?,?,?)",
            params![now(), id, rating, a["themes"].as_str().unwrap_or(""), solved, a["ms"].as_i64().unwrap_or(0), mode]).map_err(e)?;
        if !solved && mode != "review" { self.add_card("puzzle", id, &json!({"id": id}), DAY)?; }
        if a["rated"].as_bool().unwrap_or(false) { return self.rate("puzzle", rating as f64, 80.0, if solved { 1.0 } else { 0.0 }); }
        Ok(Value::Null)
    }

    // ---- spaced repetition ----
    pub fn add_card(&self, kind: &str, key: &str, data: &Value, delay: i64) -> R<()> {
        self.user.lock().unwrap().execute("INSERT INTO card(kind,key,data,due) VALUES(?,?,?,?) ON CONFLICT(kind,key) DO NOTHING", params![kind, key, data.to_string(), now() + delay]).map_err(e)?;
        Ok(())
    }
    pub fn grade_card(&self, kind: &str, key: &str, ok: bool) -> R<Value> {
        let c = self.user.lock().unwrap();
        let Some((ease, ival, reps, lapses)): Option<(f64, f64, i64, i64)> = c.query_row("SELECT ease,ival,reps,lapses FROM card WHERE kind=? AND key=?", params![kind, key], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).optional().map_err(e)? else { return Ok(Value::Null) };
        let (ease, ival, reps, lapses) = if ok {
            ((ease + 0.05).min(3.0), match reps { 0 => 1.0, 1 => 3.0, _ => (ival * ease).min(365.0) }, reps + 1, lapses)
        } else { ((ease - 0.2).max(1.3), 0.0, 0, lapses + 1) };
        let due = now() + if ok { (ival * DAY as f64) as i64 } else { 600 };
        c.execute("UPDATE card SET ease=?,ival=?,due=?,reps=?,lapses=? WHERE kind=? AND key=?", params![ease, ival, due, reps, lapses, kind, key]).map_err(e)?;
        Ok(json!({"days": ival, "reps": reps}))
    }
    pub fn cards(&self, kind: &str, due_only: bool, limit: i64) -> R<Value> {
        let c = self.user.lock().unwrap();
        let mut s = c.prepare("SELECT key,data,due,reps,lapses,ival FROM card WHERE kind=?1 AND (?2=0 OR due<=?3) ORDER BY due LIMIT ?4").map_err(e)?;
        let v: Vec<Value> = s.query_map(params![kind, due_only, now(), limit], |r| {
            let d: String = r.get(1)?;
            Ok(json!({"key": r.get::<_, String>(0)?, "data": serde_json::from_str::<Value>(&d).unwrap_or_default(), "due": r.get::<_, i64>(2)?, "reps": r.get::<_, i64>(3)?, "lapses": r.get::<_, i64>(4)?, "ival": r.get::<_, f64>(5)?}))
        }).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        Ok(json!(v))
    }

    // ---- games ----
    pub fn save_game(&self, g: &Value) -> R<i64> {
        let c = self.user.lock().unwrap();
        let s = |k: &str| g[k].as_str().map(String::from);
        let p = params![g["id"].as_i64(), now(), s("white"), s("black"), s("color"), s("bot"), g["botElo"].as_i64(), s("style"), s("result"), s("termination"), s("startFen"), s("moves"), s("tc"), g["rated"].as_bool().unwrap_or(false), s("opening"), s("eco")];
        c.execute("INSERT INTO game(id,ts,updated,white,black,color,bot,bot_elo,style,result,termination,start_fen,moves,tc,rated,opening,eco)
            VALUES(?1,?2,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
            ON CONFLICT(id) DO UPDATE SET updated=?2,result=?9,termination=?10,moves=?12,tc=?13,rated=?14,opening=?15,eco=?16", p).map_err(e)?;
        Ok(g["id"].as_i64().unwrap_or_else(|| c.last_insert_rowid()))
    }
    pub fn games(&self, limit: i64) -> R<Value> { self.game_rows("ORDER BY ts DESC, id DESC LIMIT ?", limit, false).map(Value::Array) }
    pub fn game(&self, id: i64) -> R<Value> { self.game_rows("WHERE id=?", id, true)?.into_iter().next().ok_or("Game not found".into()) }
    fn game_rows(&self, tail: &str, arg: i64, full: bool) -> R<Vec<Value>> {
        let c = self.user.lock().unwrap();
        let mut s = c.prepare(&format!("SELECT id,ts,white,black,color,bot,bot_elo,style,result,termination,start_fen,moves,tc,rated,opening,eco,accuracy,opp_accuracy,review,source,my_elo,opp_elo,url FROM game {tail}")).map_err(e)?;
        let v = s.query_map([arg], |r| {
            let t = |i: usize| r.get::<_, Option<String>>(i);
            let review = t(18)?;
            Ok(json!({"id": r.get::<_, i64>(0)?, "ts": r.get::<_, i64>(1)?, "white": t(2)?, "black": t(3)?, "color": t(4)?, "bot": t(5)?, "botElo": r.get::<_, Option<i64>>(6)?, "style": t(7)?,
                "result": t(8)?, "termination": t(9)?, "startFen": t(10)?, "moves": t(11)?, "tc": t(12)?, "rated": r.get::<_, bool>(13)?, "opening": t(14)?, "eco": t(15)?,
                "accuracy": r.get::<_, Option<f64>>(16)?, "oppAccuracy": r.get::<_, Option<f64>>(17)?, "reviewed": review.is_some(), "source": t(19)?, "myElo": r.get::<_, Option<i64>>(20)?, "oppElo": r.get::<_, Option<i64>>(21)?, "url": t(22)?,
                "review": if full { review.and_then(|x| serde_json::from_str(&x).ok()).unwrap_or(Value::Null) } else { Value::Null }}))
        }).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        Ok(v)
    }
    /// Returns false when the game is already here.
    pub fn save_import(&self, site: &str, g: &crate::import::Game) -> R<bool> {
        let clocks = g.clocks.iter().map(|x| format!("{x:.0}")).collect::<Vec<_>>().join(",");
        let n = self.user.lock().unwrap().execute("INSERT OR IGNORE INTO game(ts,updated,white,black,color,result,termination,start_fen,moves,tc,rated,opening,eco,source,ext,my_elo,opp_elo,clocks,url)
            VALUES(?1,?1,?2,?3,?4,?5,?6,?7,?8,?9,0,?10,?11,?12,?13,?14,?15,?16,?17)", params![g.ts, g.white, g.black, if g.mine_white { "white" } else { "black" }, g.result, g.termination, crate::board::START, g.moves.join(" "),
            json!({"base": g.base, "inc": g.inc, "speed": g.speed}).to_string(), g.opening, g.eco, site, format!("{site}:{}", g.id), if g.mine_white { g.white_elo } else { g.black_elo }, if g.mine_white { g.black_elo } else { g.white_elo }, clocks, g.url]).map_err(e)?;
        Ok(n > 0)
    }
    pub fn pending_reviews(&self) -> R<Value> {
        let c = self.user.lock().unwrap();
        let mut s = c.prepare("SELECT id FROM game WHERE source IS NOT NULL AND review IS NULL AND length(moves)>20 ORDER BY ts DESC").map_err(e)?;
        let v: Vec<i64> = s.query_map([], |r| r.get(0)).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        Ok(json!(v))
    }
    /// Average rating over the latest online games, on the Lichess scale.
    pub fn online_elo(&self) -> R<Option<f64>> {
        let c = self.user.lock().unwrap();
        let mut s = c.prepare("SELECT source,my_elo,tc FROM game WHERE source IS NOT NULL AND my_elo>0 ORDER BY ts DESC LIMIT 60").map_err(e)?;
        let v: Vec<f64> = s.query_map([], |r| {
            let tc: Value = r.get::<_, Option<String>>(2)?.and_then(|x| serde_json::from_str(&x).ok()).unwrap_or_default();
            Ok(to_lichess(&r.get::<_, String>(0)?, tc["base"].as_f64().unwrap_or(0.0), r.get(1)?))
        }).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        Ok(if v.is_empty() { None } else { Some(v.iter().sum::<f64>() / v.len() as f64) })
    }
    /// Finished games from the normal start, for your own opening explorer.
    pub fn my_games(&self, color: Option<&str>) -> R<Vec<(String, u8)>> {
        let c = self.user.lock().unwrap();
        let mut s = c.prepare("SELECT moves,result FROM game WHERE start_fen=?1 AND result IN('1-0','0-1','1/2-1/2') AND moves!='' AND (?2 IS NULL OR color=?2)").map_err(e)?;
        let v = s.query_map(params![crate::board::START, color], |r| Ok((r.get(0)?, match r.get::<_, String>(1)?.as_str() { "1-0" => 0, "0-1" => 2, _ => 1 }))).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        Ok(v)
    }
    /// Reviewed games the tutor may use: online ones, plus rated games here (no help was available).
    pub fn tutor_games(&self) -> R<Vec<crate::tutor::Game>> {
        let c = self.user.lock().unwrap();
        let mut s = c.prepare("SELECT source,color,result,my_elo,clocks,tc,review,opening FROM game WHERE review IS NOT NULL AND start_fen=?1 AND result IN('1-0','0-1','1/2-1/2') AND (source IS NOT NULL OR rated=1) ORDER BY ts DESC LIMIT 300").map_err(e)?;
        let v = s.query_map([crate::board::START], |r| {
            let t = |i: usize| r.get::<_, Option<String>>(i);
            let tc: Value = t(5)?.and_then(|x| serde_json::from_str(&x).ok()).unwrap_or_default();
            Ok(crate::tutor::Game { online: t(0)?.is_some(), source: t(0)?.unwrap_or_default(), white: t(1)?.as_deref() == Some("white"), result: t(2)?.unwrap_or_default(), elo: r.get::<_, Option<f64>>(3)?,
                clocks: t(4)?.unwrap_or_default().split(',').filter_map(|x| x.parse().ok()).collect(), base: tc["base"].as_f64().unwrap_or(0.0), review: t(6)?.and_then(|x| serde_json::from_str(&x).ok()).unwrap_or_default(), opening: t(7)? })
        }).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
        Ok(v)
    }
    pub fn delete_game(&self, id: i64) -> R<()> { self.user.lock().unwrap().execute("DELETE FROM game WHERE id=?", [id]).map(|_| ()).map_err(e) }
    pub fn save_review(&self, id: i64, review: &Value, mine: f64, theirs: f64, errors: &[(usize, String, String, String)]) -> R<()> {
        let mut c = self.user.lock().unwrap();
        let t = c.transaction().map_err(e)?;
        t.execute("UPDATE game SET review=?,accuracy=?,opp_accuracy=? WHERE id=?", params![review.to_string(), mine, theirs, id]).map_err(e)?;
        t.execute("DELETE FROM error WHERE game=?", [id]).map_err(e)?;
        for (ply, motif, class, phase) in errors { t.execute("INSERT INTO error VALUES(?,?,?,?,?)", params![id, *ply as i64, motif, class, phase]).map_err(e)?; }
        t.commit().map_err(e)
    }
    pub fn add_score(&self, mode: &str, value: i64) -> R<Value> {
        let c = self.user.lock().unwrap();
        let best: Option<i64> = c.query_row("SELECT max(value) FROM score WHERE mode=?", [mode], |r| r.get(0)).map_err(e)?;
        c.execute("INSERT INTO score VALUES(?,?,?)", params![now(), mode, value]).map_err(e)?;
        Ok(json!({"best": best.unwrap_or(0).max(value), "record": value > best.unwrap_or(0)}))
    }

    /// Everything the dashboard and progress pages show. `tz` is the local UTC offset in seconds.
    pub fn stats(&self, tz: i64) -> R<Value> {
        let (pr, prd, pn) = self.rating("puzzle")?;
        let (gr, grd, gn) = self.rating("play")?;
        let c = self.user.lock().unwrap();
        let rows = |sql: &str, f: &dyn Fn(&Row) -> rusqlite::Result<Value>| -> R<Vec<Value>> {
            let mut s = c.prepare(sql).map_err(e)?;
            let v = s.query_map([], |r| f(r)).map_err(e)?.collect::<Result<_, _>>().map_err(e)?;
            Ok(v)
        };
        let today = (now() + tz) / DAY;
        let days = rows(&format!("SELECT d, sum(p), sum(s), sum(g) FROM (
            SELECT (ts+{tz})/86400 d, 1 p, solved s, 0 g FROM attempt UNION ALL SELECT (ts+{tz})/86400, 0, 0, 1 FROM game WHERE source IS NULL AND result IS NOT NULL AND result!='*')
            GROUP BY d ORDER BY d"), &|r| Ok(json!({"day": r.get::<_, i64>(0)?, "puzzles": r.get::<_, i64>(1)?, "solved": r.get::<_, i64>(2)?, "games": r.get::<_, i64>(3)?})))?;
        let set: HashSet<i64> = days.iter().map(|d| d["day"].as_i64().unwrap()).collect();
        let mut streak = 0;
        let mut d = if set.contains(&today) { today } else { today - 1 };
        while set.contains(&d) { streak += 1; d -= 1; }
        let history = rows("SELECT ts,kind,value FROM rating ORDER BY ts", &|r| Ok(json!({"ts": r.get::<_, i64>(0)?, "kind": r.get::<_, String>(1)?, "value": r.get::<_, f64>(2)?})))?;
        let mut th: std::collections::HashMap<String, (i64, i64, f64)> = Default::default();
        {
            let mut s = c.prepare("SELECT themes,solved,rating FROM attempt ORDER BY ts DESC LIMIT 1500").map_err(e)?;
            let it = s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?, r.get::<_, f64>(2)?))).map_err(e)?;
            for x in it {
                let (t, ok, rt) = x.map_err(e)?;
                // Compare with the expected score so hard puzzles do not make a theme look weak.
                let expect = 1.0 / (1.0 + 10f64.powf((rt - pr) / 400.0));
                for k in t.split(' ').filter(|k| !k.is_empty()) { let v = th.entry(k.into()).or_default(); v.0 += 1; v.1 += ok as i64; v.2 += ok as i64 as f64 - expect; }
            }
        }
        let themes: Vec<Value> = th.into_iter().map(|(k, v)| json!({"theme": k, "n": v.0, "solved": v.1, "edge": v.2 / (v.0 as f64 + 4.0)})).collect();
        let errors = rows("SELECT motif,count(*) FROM error WHERE class IN('mistake','blunder','miss') GROUP BY motif ORDER BY 2 DESC LIMIT 12", &|r| Ok(json!({"motif": r.get::<_, Option<String>>(0)?, "n": r.get::<_, i64>(1)?})))?;
        let phases = rows("SELECT phase,count(*) FROM error WHERE class IN('mistake','blunder','miss') GROUP BY phase", &|r| Ok(json!({"phase": r.get::<_, String>(0)?, "n": r.get::<_, i64>(1)?})))?;
        let results = rows("SELECT color,result,count(*) FROM game WHERE bot IS NOT NULL AND result IN('1-0','0-1','1/2-1/2') GROUP BY color,result", &|r| Ok(json!({"color": r.get::<_, String>(0)?, "result": r.get::<_, String>(1)?, "n": r.get::<_, i64>(2)?})))?;
        let openings = rows("SELECT opening,count(*),sum((color='white' AND result='1-0') OR (color='black' AND result='0-1')),avg(accuracy) FROM game WHERE opening IS NOT NULL AND result!='*' GROUP BY opening ORDER BY 2 DESC LIMIT 8", &|r| Ok(json!({"name": r.get::<_, String>(0)?, "n": r.get::<_, i64>(1)?, "wins": r.get::<_, i64>(2)?, "accuracy": r.get::<_, Option<f64>>(3)?})))?;
        let accuracy = rows("SELECT ts,accuracy FROM game WHERE accuracy IS NOT NULL AND source IS NULL ORDER BY ts", &|r| Ok(json!({"ts": r.get::<_, i64>(0)?, "value": r.get::<_, f64>(1)?})))?;
        let beaten = rows("SELECT bot, sum((color='white' AND result='1-0') OR (color='black' AND result='0-1')), sum(result='1/2-1/2'), sum((color='white' AND result='0-1') OR (color='black' AND result='1-0')) FROM game WHERE bot IS NOT NULL GROUP BY bot", &|r| Ok(json!({"bot": r.get::<_, String>(0)?, "w": r.get::<_, i64>(1)?, "d": r.get::<_, i64>(2)?, "l": r.get::<_, i64>(3)?})))?;
        let scores = rows("SELECT mode,max(value),count(*) FROM score GROUP BY mode", &|r| Ok(json!({"mode": r.get::<_, String>(0)?, "best": r.get::<_, i64>(1)?, "n": r.get::<_, i64>(2)?})))?;
        let due = rows(&format!("SELECT kind,sum(due<={}),count(*) FROM card GROUP BY kind", now()), &|r| Ok(json!({"kind": r.get::<_, String>(0)?, "due": r.get::<_, i64>(1)?, "total": r.get::<_, i64>(2)?})))?;
        Ok(json!({"today": today, "streak": streak, "days": days, "history": history, "themes": themes, "errors": errors, "phases": phases, "results": results, "openings": openings,
            "accuracy": accuracy, "bots": beaten, "scores": scores, "due": due,
            "online": c.query_row("SELECT count(*),sum(review IS NOT NULL) FROM game WHERE source IS NOT NULL", [], |r| Ok(json!({"n": r.get::<_, i64>(0)?, "reviewed": r.get::<_, Option<i64>>(1)?.unwrap_or(0)}))).map_err(e)?,
            "puzzle": {"r": pr.round(), "rd": prd.round(), "n": pn}, "play": {"r": gr.round(), "rd": grd.round(), "n": gn}}))
    }

    pub fn reset(&self) -> R<()> {
        self.recent.lock().unwrap().clear();
        self.user.lock().unwrap().execute_batch("DELETE FROM error; DELETE FROM game; DELETE FROM attempt; DELETE FROM card; DELETE FROM rating; DELETE FROM score; DELETE FROM kv WHERE key!='settings';").map_err(e)
    }
}

#[cfg(test)]
mod tests {
    use super::to_lichess;
    #[test]
    fn converts_ratings_between_sites() {
        assert_eq!(to_lichess("lichess", 300.0, 1500.0), 1500.0);
        assert_eq!(to_lichess("chesscom", 300.0, 1000.0), 1425.0);
        assert_eq!(to_lichess("chesscom", 600.0, 1420.0), 1740.0);
        assert_eq!(to_lichess("tabiya", 0.0, 1420.0), 1740.0);
        let v: Vec<f64> = (1..32).map(|i| to_lichess("tabiya", 0.0, i as f64 * 100.0)).collect();
        assert!(v.windows(2).all(|w| w[1] >= w[0]), "{v:?}");
    }
}
