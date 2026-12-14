#!/usr/bin/env python3
"""Ambil data MLBB resmi (via Rone Arena API, proxy data Moonton) -> app/data/*.json

Jalankan:  python3 tools/fetch_data.py
Hasil mentah di-cache di tools/.cache supaya bisa dilanjutkan kalau terputus.
"""
import json, os, sys, time, urllib.request, urllib.error, re

BASE = "https://arena.rone.dev/api"
UA = "DraftPickHelper/1.0 (personal non-commercial draft helper)"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".cache")
OUT = os.path.join(ROOT, "app", "data")
RANKS = ["all", "epic", "legend", "mythic", "honor", "glory"]
LANES = {"1": "exp", "2": "mid", "3": "roam", "4": "jungle", "5": "gold"}
os.makedirs(CACHE, exist_ok=True)
os.makedirs(OUT, exist_ok=True)

_last = [0.0]


def get(path):
    key = re.sub(r"[^A-Za-z0-9]+", "_", path)
    fp = os.path.join(CACHE, key + ".json")
    if os.path.exists(fp):
        with open(fp) as f:
            return json.load(f)
    for attempt in range(8):
        wait = 0.25 - (time.time() - _last[0])  # <= 4 req/detik (batas API 50/10 detik)
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        try:
            req = urllib.request.Request(BASE + path, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.load(r)
            if data.get("code") not in (0, None) or "data" not in data:
                raise RuntimeError("bad payload: " + str(data)[:200])
            with open(fp, "w") as f:
                json.dump(data, f)
            return data
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, RuntimeError, json.JSONDecodeError) as e:
            code = getattr(e, "code", None)
            delay = 15 if code == 429 else min(60, 3 * (attempt + 1))
            print(f"  ! {path} -> {e} ; retry {delay}s", file=sys.stderr)
            time.sleep(delay)
    raise SystemExit("Gagal mengambil " + path)


def recs(d):
    return d["data"]["records"]


def clean(s):
    return re.sub(r"<[^>]+>", "", s or "").strip()


def main():
    # ---------- Hero, role, lane ----------
    heroes = {}
    for r in recs(get("/heroes/positions?size=200")):
        d = r["data"]; hd = d["hero"]["data"]
        roles = [x["data"]["sort_title"].lower() for x in hd.get("sortid", []) if isinstance(x, dict)]
        lanes = [LANES.get(x["data"]["road_sort_id"]) for x in hd.get("roadsort", []) if isinstance(x, dict)]
        heroes[d["hero_id"]] = {"id": d["hero_id"], "name": hd["name"], "roles": roles, "lanes": [l for l in lanes if l]}
    for r in recs(get("/academy/heroes/catalog?size=200")):
        d = r["data"]
        if d["hero_id"] in heroes:
            heroes[d["hero_id"]]["img"] = d.get("head")
    for r in recs(get("/heroes?size=200")):
        d = r["data"]
        h = heroes.get(d["hero_id"])
        if h and not h.get("img"):
            h["img"] = d["hero"]["data"].get("head")
    ids = sorted(heroes)
    idx = {h: i for i, h in enumerate(ids)}
    print(len(ids), "hero")

    # ---------- Item, spell, talent (teks resmi bahasa Indonesia) ----------
    equips = {r["data"]["equipid"]: {"n": r["data"]["equipname"], "img": r["data"].get("equipicon")} for r in recs(get("/academy/equipment?size=300&lang=id"))}
    talents = {}
    for r in recs(get("/academy/emblems?size=200&lang=id")):
        d = r["data"]; s = d["emblemskill"]
        talents[d["giftid"]] = {"n": s["skillname"], "tier": d["gifttiers"], "desc": clean(s["skilldesc"]), "img": s.get("skillicon")}
    spells = {}
    for r in recs(get("/academy/spells?size=50&lang=id")):
        d = r["data"]; s = d.get("__data", {})
        spells[d["battleskillid"]] = {"n": s.get("skillname"), "desc": clean(s.get("skilldesc")), "img": s.get("skillicon")}

    # ---------- Detail hero: skill, spesialisasi, atribut (bahasa Indonesia resmi) ----------
    detail = {}
    for h in ids:
        rr = recs(get(f"/heroes/{h}?lang=id"))
        if not rr:
            continue
        hd = rr[0]["data"]["hero"]["data"]
        skills = []
        for g in hd.get("heroskilllist", []):
            for sk in g.get("skilllist", []):
                skills.append({"n": sk.get("skillname"), "cd": (sk.get("skillcd&cost") or "").strip(),
                               "tags": [t.get("tagname") for t in sk.get("skilltag", []) if isinstance(t, dict)],
                               "desc": clean(sk.get("skilldesc")), "img": sk.get("skillicon")})
        ab = [int(x) for x in hd.get("abilityshow", []) if str(x).isdigit()]
        detail[str(h)] = {"skills": skills, "spec": hd.get("speciality", []), "ability": ab,
                          "diff": hd.get("difficulty"), "story": clean(hd.get("story"))}
        if rr[0]["data"].get("head_big"):
            heroes[h]["big"] = rr[0]["data"]["head_big"]

    # ---------- Statistik per rank ----------
    meta = {"source": "Data resmi Moonton (MLBB Academy) via arena.rone.dev", "fetched": time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime()), "ranks": RANKS}
    try:
        meta["game_version"] = recs(get("/academy/meta/version"))[0]["data"]["game_version"]
    except Exception:
        pass

    for rank in RANKS:
        print("rank", rank)
        stats = {}
        for r in recs(get(f"/heroes/rank?size=200&days=7&rank={rank}")):
            d = r["data"]
            stats[d["main_heroid"]] = [round(d["main_hero_win_rate"], 5), round(d["main_hero_appearance_rate"], 5), round(d["main_hero_ban_rate"], 5)]
        n = len(ids)
        C = [[None] * n for _ in range(n)]  # C[a][b] = perubahan win rate a saat MELAWAN b
        S = [[None] * n for _ in range(n)]  # S[a][b] = perubahan win rate saat SATU TIM
        for k, h in enumerate(ids):
            if k % 20 == 0:
                print(f"  {rank}: {k}/{n}")
            for kind, M in (("counters", C), ("teammates", S)):
                rr = recs(get(f"/academy/heroes/{h}/{kind}?rank={rank}"))
                if not rr:
                    continue
                for s in rr[0]["data"].get("sub_hero", []):
                    o = s["heroid"]
                    if o not in idx:
                        continue
                    v = int(round(s["increase_win_rate"] * 10000))
                    if kind == "counters":
                        # sub hero o menaikkan win rate-nya sebesar v saat melawan h
                        M[idx[o]][idx[h]] = v
                    else:
                        M[idx[h]][idx[o]] = v
        with open(os.path.join(OUT, f"stats_{rank}.json"), "w") as f:
            json.dump({"wr": {str(k): v for k, v in stats.items()}, "C": C, "S": S}, f, separators=(",", ":"))

    # ---------- Build & emblem dari statistik ----------
    builds = {}
    for h in ids:
        for lane in heroes[h]["lanes"]:
            rr = recs(get(f"/academy/heroes/{h}/builds?lane={lane}&rank=all"))
            out = []
            for rec in rr:
                for b in rec["data"].get("build", []):
                    em = b.get("emblem", {}).get("data", {})
                    sp = b.get("battleskill", {}).get("data", {}).get("__data", {})
                    out.append({
                        "emblem": em.get("emblemname"),
                        "eimg": em.get("attriicon"),
                        "spellid": b.get("skillid"),
                        "attr": (em.get("emblemattr") or {}).get("emblemattr", "").strip().split("\n"),
                        "talents": b.get("new_rune_skill", []),
                        "spell": sp.get("skillname"),
                        "items": b.get("equipid", []),
                        "wr": round(b.get("build_win_rate", 0), 4),
                        "pr": round(b.get("build_pick_rate", 0), 4),
                    })
            if out:
                builds.setdefault(str(h), {})[lane] = out

    # ---------- Pemeriksaan validitas ----------
    checks = []
    def check(name, ok, info=""):
        checks.append({"name": name, "ok": bool(ok), "info": info})
        print(("  OK  " if ok else "  GAGAL ") + name, info)
    check("Jumlah hero", len(ids) >= 120, f"{len(ids)} hero")
    check("Semua hero punya role & lane", all(heroes[i]["roles"] and heroes[i]["lanes"] for i in ids))
    for rank in RANKS:
        with open(os.path.join(OUT, f"stats_{rank}.json")) as f:
            sd = json.load(f)
        n = len(ids)
        filled = sum(v is not None for r in sd["C"] for v in r)
        bad = sum(1 for i in range(n) for j in range(n) if sd["C"][i][j] is not None and sd["C"][j][i] is not None and abs(sd["C"][i][j] + sd["C"][j][i]) > 2)
        bads = sum(1 for i in range(n) for j in range(n) if sd["S"][i][j] is not None and sd["S"][j][i] is not None and abs(sd["S"][i][j] - sd["S"][j][i]) > 2)
        check(f"Rank {rank}: matriks lengkap", filled >= n * (n - 1) * 0.98, f"{filled}/{n*(n-1)} pasangan")
        check(f"Rank {rank}: counter konsisten (A vs B = −B vs A)", bad == 0, f"{bad} selisih")
        check(f"Rank {rank}: sinergi konsisten (A+B = B+A)", bads == 0, f"{bads} selisih")
        check(f"Rank {rank}: win rate semua hero", len(sd["wr"]) >= n - 1, f"{len(sd['wr'])} hero")
    unk_t = {t for hb in builds.values() for bl in hb.values() for x in bl for t in x["talents"] if t not in talents}
    unk_e = {e for hb in builds.values() for bl in hb.values() for x in bl for e in x["items"] if e not in equips}
    check("Semua talent di build dikenali", not unk_t, str(sorted(unk_t)) if unk_t else "")
    check("Semua item di build dikenali", not unk_e, str(sorted(unk_e)) if unk_e else "")
    check("Semua hero punya data build", len(builds) >= len(ids) - 2, f"{len(builds)} hero")
    check("Semua hero punya data skill", len(detail) >= len(ids) - 2, f"{len(detail)} hero")
    meta["checks"] = checks
    if not all(c["ok"] for c in checks):
        print("PERINGATAN: ada pemeriksaan yang gagal, cek sebelum build APK", file=sys.stderr)

    with open(os.path.join(OUT, "base.json"), "w") as f:
        json.dump({"meta": meta, "ids": ids, "heroes": [heroes[i] for i in ids], "talents": talents,
                   "spells": spells, "equips": equips, "builds": builds}, f, separators=(",", ":"))
    with open(os.path.join(OUT, "detail.json"), "w") as f:
        json.dump(detail, f, separators=(",", ":"), ensure_ascii=False)
    print("selesai ->", OUT)


if __name__ == "__main__":
    main()
