import json, subprocess, sys, os, re

BASE = os.environ.get("AUDIT_BASE", "http://127.0.0.1:3101")
CWD = "/Users/<user>/Desktop/生产力/deepseek/fotmob-clone"
PAGES = [
    ("home", "/", 30),
    ("league-overview", "/leagues/47/overview", 30),
    ("league-fixtures", "/leagues/47/fixtures", 25),
    ("league-table", "/leagues/47/table", 30),
    ("league-stats", "/leagues/47/stats", 25),
    ("league-transfers", "/leagues/47/transfers", 25),
    ("match-summary", "/match/5795517/summary", 25),
    ("match-lineups", "/match/5795517/lineups", 25),
    ("match-stats", "/match/5795517/stats", 25),
    ("match-table", "/match/5795517/table", 25),
    ("match-h2h", "/match/5795517/h2h", 25),
    ("match-playbyplay", "/match/5795517/playbyplay", 25),
    ("team-overview", "/teams/9825/overview", 25),
    ("team-fixtures", "/teams/9825/fixtures", 25),
    ("team-squad", "/teams/9825/squad", 25),
    ("team-stats", "/teams/9825/stats", 25),
    ("team-transfers", "/teams/9825/transfers", 25),
    ("player-overview", "/players/1071179/overview", 25),
    ("player-stats", "/players/1071179/stats", 25),
    ("player-matches", "/players/1071179/matches", 25),
    ("player-career", "/players/1071179/career", 25),
    ("news", "/news", 25),
    ("transfers", "/transfers", 25),
    ("tv-guide", "/tv-guide", 25),
    ("fifaranking", "/fifaranking", 25),
    ("lineup-builder", "/lineup-builder", 20),
    ("favourites", "/favourites", 15),
    ("settings", "/settings", 20),
    ("search", "/search?q=arsenal", 25),
    ("best-rated", "/best-rated", 25),
    ("all-leagues", "/all-leagues", 25),
    ("faq", "/faq", 15),
    ("rumours", "/rumours", 20),
    ("topnews", "/topnews", 20),
]
EXTRA = [
    ("datestrip-arrows", "/", 'button[aria-label="previous day"],button[aria-label="next day"]', 4),
    ("lineup-nodes", "/match/5795517/lineups", '.lp-node', 12),
    ("tabs-league", "/leagues/47/overview", '[role="tab"], nav a[href*="/leagues/47/"]', 10),
    ("tabs-match", "/match/5795517/summary", '[role="tab"], nav a[href*="/match/5795517/"]', 10),
]
LIMIT_OVERRIDE = int(os.environ.get("AUDIT_PER_PAGE", "0") or 0)

def run(name, path, selector, limit):
    out = f"/tmp/hba/all/{name}.png"
    cmd = ["node", "scripts/shot.mjs", BASE + path, out, "1440", "900", "--viewport", "--dsf=1",
           "--hover-audit", f"--audit-limit={limit}"]
    if selector:
        cmd.append(f"--audit-selector={selector}")
    env = dict(os.environ); env.pop("NODE_OPTIONS", None)
    p = subprocess.run(cmd, capture_output=True, text=True, env=env, cwd=CWD, timeout=180)
    m = re.search(r"HOVER_AUDIT (\{.*\})", p.stdout)
    if not m:
        print(f"!! {name}: no audit output; stderr tail={p.stderr[-200:]}", flush=True)
        return None
    data = json.loads(m.group(1))
    json.dump(data, open(f"/tmp/hba/all/{name}.json", "w"), ensure_ascii=False, indent=1)
    return data

os.makedirs("/tmp/hba/all", exist_ok=True)
rows = []
for name, path, lim in PAGES:
    if LIMIT_OVERRIDE: lim = LIMIT_OVERRIDE
    d = run(name, path, None, lim)
    rows.append((name, d))
for name, path, sel, lim in EXTRA:
    d = run(name, path, sel, lim)
    rows.append((name, d))

print("| 页面 | 抽测可悬停元素 | 中心偏移>1px | 父/兄弟位移 | 页面滚动变化 |", flush=True)
print("|---|---|---|---|---|", flush=True)
total_el = total_bad = 0
for name, d in rows:
    if not d:
        print(f"| {name} | — | — | — | — |"); continue
    bad = [r for r in d["results"] if abs(r["out"]["dx"]) > 1 or abs(r["out"]["dy"]) > 1 or abs(r["parent"]["dx"]) > 1 or abs(r["parent"]["dy"]) > 1 or abs(r["next"]["dx"]) > 1 or abs(r["next"]["dy"]) > 1 or abs(r["scroll"]["dx"]) > 1 or abs(r["scroll"]["dy"]) > 1 or not r["hovered"]]
    total_el += len(d["results"]); total_bad += len(bad)
    print(f"| {name} | {len(d['results'])} | {len(bad)} | {'0' if not bad else '有'} | {'0' if not any(abs(r['scroll']['dx'])>0 or abs(r['scroll']['dy'])>0 for r in d['results']) else '有'} |", flush=True)
    for r in bad[:5]:
        print(f"   - {r['label']} {r['text'][:24]!r} out={r['out']} parent={r['parent']} next={r['next']} scroll={r['scroll']} hovered={r['hovered']}", flush=True)
print(f"TOTAL elements={total_el} bad={total_bad}", flush=True)
