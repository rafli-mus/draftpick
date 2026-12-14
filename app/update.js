/* DraftPick ML — penyimpanan data & update data langsung dari server data.
 * Data hasil update disimpan di IndexedDB dan HANYA disimpan bila semua pemeriksaan validitas lulus.
 * Logika sama dengan tools/fetch_data.py. */
"use strict";

const DataStore = (() => {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open("draftpick-data", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((ok, no) => {
    const t = d.transaction("files", mode), s = t.objectStore("files"); const res = fn(s);
    t.oncomplete = () => ok(res && res.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
  }); };
  return {
    /** Ambil file data: versi hasil update (jika ada), kalau tidak pakai bawaan APK. */
    async get(name) {
      try { const v = await tx("readonly", (s) => s.get(name)); if (v) return v; } catch (e) {}
      const r = await fetch("data/" + name); if (!r.ok) throw new Error(name + " " + r.status); return r.json();
    },
    async hasUpdated() { try { return !!(await tx("readonly", (s) => s.get("base.json"))); } catch (e) { return false; } },
    /** Simpan banyak file sekaligus (satu transaksi: semua atau tidak sama sekali). */
    async putAll(files) { await tx("readwrite", (s) => { for (const [k, v] of Object.entries(files)) s.put(v, k); }); },
    async reset() { await tx("readwrite", (s) => s.clear()); },
  };
})();

const Updater = (() => {
  const API = "https://arena.rone.dev/api";
  const RANKS = ["all", "epic", "legend", "mythic", "honor", "glory"];
  const LANES = { 1: "exp", 2: "mid", 3: "roam", 4: "jungle", 5: "gold" };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => String(s || "").replace(/<[^>]+>/g, "").trim();
  const recs = (d) => d.data.records;
  // Pembulatan "ke genap" untuk angka tepat x,5 — sama persis dengan round() di Python (fetch_data.py)
  const rhe = (x) => { const f = Math.floor(x), d = x - f; return Math.abs(d - 0.5) < 1e-9 ? (f % 2 === 0 ? f : f + 1) : Math.round(x); };

  // Pembatas: maks 4 request/detik (batas server 50 per 10 detik), 4 berjalan bersamaan.
  function limiter(rate = 4, conc = 4) {
    let last = 0, active = 0; const q = [];
    const pump = () => {
      while (active < conc && q.length) {
        const wait = Math.max(0, last + 1000 / rate - Date.now());
        if (wait > 0) { setTimeout(pump, wait); return; }
        last = Date.now(); active++;
        const [fn, ok, no] = q.shift();
        fn().then(ok, no).finally(() => { active--; pump(); });
      }
    };
    return (fn) => new Promise((ok, no) => { q.push([fn, ok, no]); pump(); });
  }

  async function run(mode, rankNow, onProgress, signal) {
    const lim = limiter();
    let done = 0, total = 1;
    const t0 = Date.now();
    const tick = (label) => {
      done++;
      const rate = done / Math.max(1, (Date.now() - t0) / 1000);
      onProgress({ done, total, label, eta: Math.max(0, Math.round((total - done) / Math.max(rate, 0.5))) });
    };
    const get = (path, label) => lim(async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        if (signal.aborted) throw new Error("Dibatalkan");
        try {
          const r = await fetch(API + path, { signal, headers: { Accept: "application/json" } });
          if (r.status === 429) { await sleep(12000); continue; }
          if (!r.ok) throw new Error("HTTP " + r.status);
          const d = await r.json();
          if ((d.code !== 0 && d.code !== undefined) || !d.data) throw new Error("format tidak dikenal");
          tick(label); return d;
        } catch (e) {
          if (signal.aborted) throw new Error("Dibatalkan");
          if (attempt === 7) throw new Error(`Gagal mengambil ${path}: ${e.message}`);
          await sleep(Math.min(20000, 2000 * (attempt + 1)));
        }
      }
    });

    // ----- daftar hero -----
    onProgress({ done: 0, total: 1, label: "Mengambil daftar hero…", eta: null });
    const heroes = {};
    for (const r of recs(await get("/heroes/positions?size=200", "daftar hero"))) {
      const d = r.data, hd = d.hero.data;
      heroes[d.hero_id] = {
        id: d.hero_id, name: hd.name,
        roles: (hd.sortid || []).filter((x) => x && x.data).map((x) => x.data.sort_title.toLowerCase()),
        lanes: (hd.roadsort || []).filter((x) => x && x.data).map((x) => LANES[x.data.road_sort_id]).filter(Boolean),
      };
    }
    const ids = Object.keys(heroes).map(Number).sort((a, b) => a - b);
    const idx = Object.fromEntries(ids.map((h, i) => [h, i]));
    const oldBase = await DataStore.get("base.json");
    const sameHeroes = ids.length === oldBase.ids.length && ids.every((h, i) => h === oldBase.ids[i]);
    if (mode === "quick" && !sameHeroes)
      throw new Error(`Ada perubahan daftar hero (${oldBase.ids.length} → ${ids.length}). Gunakan Update Lengkap.`);

    const ranks = mode === "quick" ? [rankNow] : RANKS;
    const n = ids.length;
    // perkiraan jumlah request untuk progress
    total = 1 + ranks.length * (1 + 2 * n) + (mode === "full" ? 6 + n + ids.reduce((s, h) => s + heroes[h].lanes.length, 0) : 0);

    // ----- statistik per rank -----
    const stats = {};
    for (const rank of ranks) {
      const wr = {};
      for (const r of recs(await get(`/heroes/rank?size=200&days=7&rank=${rank}`, `win rate ${rank}`))) {
        const d = r.data; wr[d.main_heroid] = [+d.main_hero_win_rate.toFixed(5), +d.main_hero_appearance_rate.toFixed(5), +d.main_hero_ban_rate.toFixed(5)];
      }
      const C = ids.map(() => Array(n).fill(null)), S = ids.map(() => Array(n).fill(null));
      await Promise.all(ids.flatMap((h) => ["counters", "teammates"].map(async (kind) => {
        const rr = recs(await get(`/academy/heroes/${h}/${kind}?rank=${rank}`, `${kind === "counters" ? "counter" : "sinergi"} ${heroes[h].name} (${rank})`));
        if (!rr.length) return;
        for (const s of rr[0].data.sub_hero || []) {
          if (!(s.heroid in idx)) continue;
          const v = rhe(s.increase_win_rate * 10000);
          if (kind === "counters") C[idx[s.heroid]][idx[h]] = v; else S[idx[h]][idx[s.heroid]] = v;
        }
      })));
      stats[rank] = { wr, C, S };
    }

    // ----- data lengkap: gambar, item, talent, spell, skill, build -----
    let base = oldBase, detail = null;
    const fetched = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
    if (mode === "full") {
      const [cat, list, eq, em, sp, ver] = await Promise.all([
        get("/academy/heroes/catalog?size=200", "gambar hero"), get("/heroes?size=200", "gambar hero"),
        get("/academy/equipment?size=300&lang=id", "item"), get("/academy/emblems?size=200&lang=id", "talent"),
        get("/academy/spells?size=50&lang=id", "spell"), get("/academy/meta/version", "versi game")]);
      for (const r of recs(cat)) if (heroes[r.data.hero_id]) heroes[r.data.hero_id].img = r.data.head;
      for (const r of recs(list)) { const h = heroes[r.data.hero_id]; if (h && !h.img) h.img = r.data.hero.data.head; }
      const equips = {}, talents = {}, spells = {};
      for (const r of recs(eq)) equips[r.data.equipid] = { n: r.data.equipname, img: r.data.equipicon };
      for (const r of recs(em)) { const d = r.data, s = d.emblemskill; talents[d.giftid] = { n: s.skillname, tier: d.gifttiers, desc: clean(s.skilldesc), img: s.skillicon }; }
      for (const r of recs(sp)) { const d = r.data, s = d.__data || {}; spells[d.battleskillid] = { n: s.skillname, desc: clean(s.skilldesc), img: s.skillicon }; }
      detail = {};
      const builds = {};
      await Promise.all(ids.map(async (h) => {
        const rr = recs(await get(`/heroes/${h}?lang=id`, `skill ${heroes[h].name}`));
        if (rr.length) {
          const hd = rr[0].data.hero.data;
          detail[h] = {
            skills: (hd.heroskilllist || []).flatMap((g) => (g.skilllist || []).map((sk) => ({
              n: sk.skillname, cd: String(sk["skillcd&cost"] || "").trim(),
              tags: (sk.skilltag || []).filter((t) => t && t.tagname).map((t) => t.tagname), desc: clean(sk.skilldesc), img: sk.skillicon }))),
            spec: hd.speciality || [], ability: (hd.abilityshow || []).filter((x) => /^\d+$/.test(x)).map(Number),
            diff: hd.difficulty, story: clean(hd.story),
          };
          if (rr[0].data.head_big) heroes[h].big = rr[0].data.head_big;
        }
        for (const lane of heroes[h].lanes) {
          const out = [];
          for (const rec of recs(await get(`/academy/heroes/${h}/builds?lane=${lane}&rank=all`, `build ${heroes[h].name}`)))
            for (const b of rec.data.build || []) {
              const e = (b.emblem || {}).data || {}, s = (((b.battleskill || {}).data || {}).__data) || {};
              out.push({ emblem: e.emblemname, eimg: e.attriicon, spellid: b.skillid,
                attr: String((e.emblemattr || {}).emblemattr || "").trim().split("\n"), talents: b.new_rune_skill || [],
                spell: s.skillname, items: b.equipid || [], wr: +(b.build_win_rate || 0).toFixed(4), pr: +(b.build_pick_rate || 0).toFixed(4) });
            }
          if (out.length) (builds[h] = builds[h] || {})[lane] = out;
        }
      }));
      let gv = oldBase.meta.game_version; try { gv = recs(ver)[0].data.game_version; } catch (e) {}
      base = { meta: { source: oldBase.meta.source, fetched, ranks: RANKS, game_version: gv }, ids, heroes: ids.map((h) => heroes[h]), talents, spells, equips, builds };
    } else {
      base = JSON.parse(JSON.stringify(oldBase));
    }

    // ----- pemeriksaan validitas (sama dengan fetch_data.py) -----
    onProgress({ done: total, total, label: "Memeriksa validitas data…", eta: 0 });
    const checks = [], check = (name, ok, info = "") => checks.push({ name, ok: !!ok, info });
    check("Jumlah hero", n >= 120, `${n} hero`);
    check("Semua hero punya role & lane", ids.every((h) => heroes[h].roles.length && heroes[h].lanes.length));
    for (const rank of ranks) {
      const { wr, C, S } = stats[rank];
      let filled = 0, bad = 0, bads = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (C[i][j] !== null) filled++;
        if (C[i][j] !== null && C[j][i] !== null && Math.abs(C[i][j] + C[j][i]) > 2) bad++;
        if (S[i][j] !== null && S[j][i] !== null && Math.abs(S[i][j] - S[j][i]) > 2) bads++;
      }
      check(`Rank ${rank}: matriks lengkap`, filled >= n * (n - 1) * 0.98, `${filled}/${n * (n - 1)} pasangan`);
      check(`Rank ${rank}: counter konsisten (A vs B = −B vs A)`, bad === 0, `${bad} selisih`);
      check(`Rank ${rank}: sinergi konsisten (A+B = B+A)`, bads === 0, `${bads} selisih`);
      check(`Rank ${rank}: win rate semua hero`, Object.keys(wr).length >= n - 1, `${Object.keys(wr).length} hero`);
    }
    if (mode === "full") {
      const unkT = new Set(), unkE = new Set();
      Object.values(base.builds).forEach((hb) => Object.values(hb).forEach((bl) => bl.forEach((x) => {
        x.talents.forEach((t) => base.talents[t] || unkT.add(t)); x.items.forEach((e) => base.equips[e] || unkE.add(e)); })));
      check("Semua talent di build dikenali", !unkT.size, [...unkT].join(","));
      check("Semua item di build dikenali", !unkE.size, [...unkE].join(","));
      check("Semua hero punya data build", Object.keys(base.builds).length >= n - 2, `${Object.keys(base.builds).length} hero`);
      check("Semua hero punya data skill", Object.keys(detail).length >= n - 2, `${Object.keys(detail).length} hero`);
    }
    const failed = checks.filter((c) => !c.ok);
    if (failed.length) {
      const e = new Error("Pemeriksaan validitas gagal: " + failed.map((c) => `${c.name} (${c.info})`).join("; ") + ". Data lama tetap dipakai.");
      e.checks = checks; throw e;
    }

    // ----- simpan (atomik) -----
    const rf = { ...(oldBase.meta.rankFetched || {}) };
    for (const r of RANKS) if (!rf[r]) rf[r] = oldBase.meta.fetched;
    for (const r of ranks) rf[r] = fetched;
    base.meta.rankFetched = rf;
    if (mode === "full") base.meta.checks = checks;
    else {
      // perbarui hasil pemeriksaan untuk rank ini, sisanya tetap
      const keep = (base.meta.checks || []).filter((c) => !c.name.startsWith(`Rank ${rankNow}:`));
      base.meta.checks = [...keep, ...checks.filter((c) => c.name.startsWith(`Rank ${rankNow}:`))];
    }
    base.meta.lastUpdate = { mode, at: fetched, ranks };
    const files = { "base.json": base };
    for (const r of ranks) files[`stats_${r}.json`] = stats[r];
    if (detail) files["detail.json"] = detail;
    if (!(await DataStore.hasUpdated())) {
      // pertama kali: salin juga file bawaan yang tidak diperbarui supaya semuanya konsisten di satu tempat
      for (const r of RANKS) if (!files[`stats_${r}.json`]) files[`stats_${r}.json`] = await DataStore.get(`stats_${r}.json`);
      if (!files["detail.json"]) files["detail.json"] = await DataStore.get("detail.json");
    }
    await DataStore.putAll(files);
    return { checks, ranks, fetched, mode, seconds: Math.round((Date.now() - t0) / 1000) };
  }

  return { run, RANKS };
})();

/* ---------- jembatan ke aplikasi Android (update APK) ---------- */
const AppBridge = (() => {
  const native = window.DPNative;
  const pending = {};
  window.__dpResolve = (id, res) => { const p = pending[id]; if (p) { delete pending[id]; p(res); } };
  const call = (method, args) => new Promise((ok) => {
    const id = Math.random().toString(36).slice(2); pending[id] = ok; native.call(method, JSON.stringify({ ...args, id }));
  });
  return {
    available: !!native,
    version() { try { return JSON.parse(native.version()); } catch (e) { return null; } },
    check: (url) => call("checkUpdate", { url }),
    install: (url) => call("update", { url }),
  };
})();
