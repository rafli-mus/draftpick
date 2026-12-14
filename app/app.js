/* DraftPick ML — semua angka berasal dari data/*.json (statistik resmi MLBB Academy). */
"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const ROLE = { tank: "Tank", fighter: "Fighter", assassin: "Assassin", mage: "Mage", marksman: "Marksman", support: "Support" };
const LANE = { gold: "Gold Lane", exp: "EXP Lane", mid: "Mid Lane", jungle: "Jungle", roam: "Roam" };
const RANKNAME = { all: "Semua Rank", epic: "Epic", legend: "Legend", mythic: "Mythic", honor: "Mythical Honor", glory: "Mythical Glory" };
const ABIL = ["Ketahanan", "Serangan", "Efek Skill", "Kesulitan"];
// ID talent resmi (tidak bergantung bahasa)
const T = { IMPURE_RAGE: 131, RUPTURE: 511, FIRMNESS: 711, TENACITY: 321, WEAKNESS_FINDER: 1231 };

let BASE = null, DETAIL = null;
const STATS = {};
let IDX = {}, HERO = {};
let st = load();

function load() {
  const d = { rank: "glory", ally: [0, 0, 0, 0, 0], enemy: [0, 0, 0, 0, 0], banA: [0, 0, 0, 0, 0], banB: [0, 0, 0, 0, 0], mode: "mpl", first: "ally", lane: "", dtab: "reco", tsort: "tier", trole: "", hrole: "" };
  try {
    const s = JSON.parse(localStorage.getItem("dph-state"));
    if (s && s.ally) {
      if (s.bans) { s.banA = s.banA || s.bans.slice(0, 5); s.banB = s.banB || s.bans.slice(5, 10); delete s.bans; } // data versi lama (10 ban digabung)
      return { ...d, ...s };
    }
  } catch (e) {}
  // ?demo (portfolio): mulai dengan contoh draft supaya langsung terlihat cara kerjanya
  if (/[?&]demo\b/.test(location.search)) return { ...d, ally: [18, 6, 0, 0, 0], enemy: [17, 56, 25, 0, 0] };
  return d;
}
function save() { localStorage.setItem("dph-state", JSON.stringify(st)); }

const pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
const sgn = (x, d = 1) => (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(d) + "%";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const img = (h, cls = "") => `<img loading="lazy" class="${cls}" src="${esc(h.img)}" alt="${esc(h.name)}">`;
const roles = (h) => h.roles.map((x) => ROLE[x] || x).join(" / ");

/* ================= data ================= */
/** data: versi hasil update (IndexedDB) bila ada, kalau tidak bawaan aplikasi */
const getJSON = (u) => DataStore.get(u.replace(/^data\//, ""));
async function stats(rank) { if (!STATS[rank]) STATS[rank] = await getJSON(`data/stats_${rank}.json`); return STATS[rank]; }
const S = () => STATS[st.rank];
const wr = (id) => (S().wr[id] ? S().wr[id][0] : 0.5);
const prate = (id) => (S().wr[id] ? S().wr[id][1] : 0);
const brate = (id) => (S().wr[id] ? S().wr[id][2] : 0);
/** angka asli: perubahan win rate a saat musuhnya b */
const Craw = (a, b) => (S().C[IDX[a]][IDX[b]] ?? 0) / 10000;
/** angka asli: perubahan win rate a saat satu tim dengan b */
const Syraw = (a, b) => (S().S[IDX[a]][IDX[b]] ?? 0) / 10000;
// Koreksi sampel kecil: bobot = pickrate / (pickrate + 0,4%)
const K = 0.004;
const w = (id) => prate(id) / (prate(id) + K);
const wPair = (a, b) => Math.min(w(a), w(b));
const wrAdj = (id) => 0.5 + (wr(id) - 0.5) * w(id);
const C = (a, b) => Craw(a, b) * wPair(a, b);
const Sy = (a, b) => Syraw(a, b) * wPair(a, b);
const few = (id) => w(id) < 0.4;
const fewTag = (id) => (few(id) ? '<span class="tag w" data-help="sampel">sampel kecil</span>' : "");

/* ================= model ================= */
function teamParts(A, B) {
  if (!A.length) return null;
  let base = 0, ctr = 0, syn = 0;
  for (const a of A) {
    base += wrAdj(a);
    for (const b of B) ctr += C(a, b);
    for (const a2 of A) if (a2 !== a) syn += Sy(a, a2);
  }
  const n = A.length;
  return { base: base / n, ctr: ctr / n, syn: syn / n, p: Math.min(0.97, Math.max(0.03, (base + ctr + syn) / n)) };
}
function winProb(A, B) {
  const pa = A.length ? teamParts(A, B).p : 0.5, pb = B.length ? teamParts(B, A).p : 0.5;
  return (pa * (1 - pb)) / (pa * (1 - pb) + pb * (1 - pa));
}
const picked = (a) => a.filter(Boolean);
const SIDES = ["ally", "enemy", "banA", "banB"];
const used = () => new Set(SIDES.flatMap((k) => picked(st[k])));
const SIDENAME = { ally: "Tim Kita", enemy: "Musuh", banA: "Ban Tim Kita", banB: "Ban Musuh" };

/* ================= urutan draft (giliran) ================= */
// F = tim first pick (sisi biru), S = second pick. Urutan MPL: format turnamen MPL/MSC/M-Series.
const SEQS = {
  mpl: { name: "MPL / Turnamen", phases: [
    ["Ban 1", "ban", "FSFSFS"], ["Pick 1", "pick", "FSSFFS"], ["Ban 2", "ban", "SFSF"], ["Pick 2", "pick", "SFFS"]] },
  ranked: { name: "Ranked (Mythic)", phases: [
    ["Ban", "ban", "FSFSFSFSFS"], ["Pick", "pick", "FSSFFSSFFS"]] },
};
function draftSteps() {
  const S = SEQS[st.mode]; if (!S) return [];
  const sec = st.first === "ally" ? "enemy" : "ally", out = [];
  for (const [ph, kind, s] of S.phases) for (const c of s) {
    const team = c === "F" ? st.first : sec;
    out.push({ ph, kind, team, slot: kind === "pick" ? team : team === "ally" ? "banA" : "banB" });
  }
  const seen = {};
  for (const x of out) { seen[x.slot] = (seen[x.slot] || 0) + 1; x.n = seen[x.slot]; x.done = picked(st[x.slot]).length >= x.n; }
  return out;
}

/* ================= penjelasan ================= */
const HELP = {
  peluang: `<h3>Peluang Menang</h3>
    <p>Perkiraan peluang tim kita menang berdasarkan hero yang sudah dipilih kedua tim. Angka ini dihitung ulang setiap kali ada pick.</p>
    <p>Dihitung dari tiga hal, semuanya dari data resmi:</p>
    <ul><li><b>Win rate hero</b>: seberapa sering hero itu menang di rank yang dipilih (7 hari terakhir).</li>
    <li><b>Efek counter</b>: apakah hero kita biasanya menang atau kalah saat melawan hero musuh.</li>
    <li><b>Efek sinergi</b>: apakah hero kita lebih sering menang saat satu tim.</li></ul>
    <div class="ex">Contoh: 55% artinya dari 100 pertandingan dengan draft ini, tim kita diperkirakan menang sekitar 55 kali.</div>
    <p>Ini <b>estimasi statistik</b>. Skill pemain, komunikasi, dan jalannya game tetap paling menentukan.</p>`,
  reko: `<h3>Pick Terbaik</h3>
    <p>Aplikasi mencoba setiap hero yang belum di-pick atau di-ban, lalu menghitung peluang menang kalau hero itu masuk tim kita. Urutannya dari yang paling menaikkan peluang.</p>
    <ul><li><b>Angka besar</b>: peluang menang tim kita setelah hero itu di-pick.</li>
    <li><b>Angka kecil (+/−)</b>: perubahan dibanding sekarang.</li>
    <li><span class="tag g">kuat lawan X +2.1%</span>: hero ini biasanya menang 2,1 poin persen lebih sering saat melawan X.</li>
    <li><span class="tag g">sinergi Y</span>: lebih sering menang saat satu tim dengan Y.</li>
    <li><span class="tag r">lemah lawan Z</span>: hati-hati, hero ini sering kalah dari Z.</li></ul>
    <p>Gunakan filter lane supaya rekomendasinya sesuai posisi yang masih kosong.</p>`,
  ancaman: `<h3>Rekomendasi Ban</h3>
    <p>Setiap tim punya <b>5 ban sendiri</b>. Daftar atas adalah kandidat ban <b>tim kita</b>: hero yang paling menaikkan peluang menang musuh kalau mereka ambil, dihitung melawan hero yang sudah kita pick.</p>
    <p>Contoh: kalau tim kita sudah pick Layla, hero yang biasanya menang lawan Layla akan naik ke atas dengan tanda <b>counter Layla</b>. Ban hero itu supaya Layla aman.</p>
    <p>Kalau belum ada pick, urutannya murni dari win rate di rank yang dipilih (hero meta terkuat).</p>
    <p>Daftar bawah adalah <b>prediksi ban musuh</b>: hero yang paling bagus untuk tim kita, jadi wajar kalau musuh mem-ban-nya. Siapkan hero cadangan.</p>`,
  giliran: `<h3>Panduan Giliran Draft</h3>
    <p>Pilih format draft dan siapa yang <b>first pick</b> (sisi biru). Aplikasi menunjukkan giliran sekarang dan memberi 3 saran: pick atau ban untuk tim kita, atau prediksi langkah musuh.</p>
    <p><b>MPL / Turnamen</b> (dipakai MPL, MSC, dan M-Series):</p>
    <ul><li>Ban 1: 3 ban per tim, bergantian (F-S-F-S-F-S)</li><li>Pick 1: F, S-S, F-F, S</li>
    <li>Ban 2: 2 ban per tim, mulai dari tim second pick (S-F-S-F)</li><li>Pick 2: S, F-F, S</li></ul>
    <p><b>Ranked (Mythic)</b>: 5 ban per tim, lalu pick 1-2-2-2-2-1. Di game, sebagian ban berjalan bersamaan dan aturannya bisa berubah antar-patch, jadi tetap ikuti giliran yang tampil di layar.</p>
    <p>Kotak kecil di bar giliran = ban, bulat = pick. Biru tim kita, merah musuh.</p>`,
  emblem: `<h3>Emblem &amp; Build</h3>
    <p><span class="badge-data">DATA</span> Emblem, talent, spell, dan item inti diambil dari <b>build yang benar-benar dipakai pemain</b>, lengkap dengan win rate dan seberapa banyak pemain memakainya. Build yang dipakai kurang dari 1% pemain tidak dijadikan saran utama.</p>
    <p><span class="badge-logic">SARAN LOGIKA</span> Penyesuaian terhadap komposisi musuh, misalnya musuh banyak tank atau banyak burst. Moonton tidak menerbitkan data "emblem X melawan hero Y", jadi saran ini diturunkan dari <b>teks efek talent resmi</b> dan ditandai jelas.</p>`,
  counter: `<h3>Counter</h3>
    <p>Daftar hero yang win rate-nya <b>naik</b> saat melawan hero ini.</p>
    <div class="ex">Contoh: "Bruno +2.4% melawan Layla" artinya Bruno menang 2,4 poin persen lebih sering saat musuhnya Layla dibanding pertandingan Bruno biasanya.</div>`,
  kuat: `<h3>Kuat Melawan</h3><p>Hero yang win rate-nya turun saat bertemu hero ini. Pick hero ini kalau musuh memakai hero-hero tersebut.</p>`,
  sinergi: `<h3>Teman Setim</h3><p>Hero yang membuat win rate hero ini naik saat berada di tim yang sama.</p>`,
  tier: `<h3>Tier List</h3>
    <p>Diurutkan dari <b>win rate terkoreksi</b> di rank yang kamu pilih (7 hari terakhir). Hero yang jarang dipakai digeser ke arah 50% karena datanya sedikit, supaya hero langka yang kebetulan menang tidak langsung jadi tier S.</p>
    <ul><li><b>S</b>: 10% teratas · <b>A</b>: 20% berikutnya · <b>B</b>: 40% tengah · <b>C</b>: 20% berikutnya · <b>D</b>: 10% terbawah.</li></ul>
    <p>Pembagian tier ini dihitung aplikasi dari data, bukan tier resmi Moonton.</p>`,
  sampel: `<h3>Sampel Kecil</h3><p>Hero ini jarang dipakai di rank yang dipilih, jadi angkanya berasal dari sedikit pertandingan dan kurang bisa dipegang. Dalam perhitungan peluang, angkanya diberi bobot lebih kecil.</p>`,
};
function openHelp(k) { $("#helpBody").innerHTML = HELP[k] || ""; $("#helpSheet").hidden = false; }

/* ================= dialog & toast =================
 * Dialog bawaan browser tidak tampil di WebView Android, jadi aplikasi memakai dialognya sendiri. */
function ask(title, text, yes = "Ya", danger = false) {
  return new Promise((done) => {
    $("#askTitle").textContent = title; $("#askText").textContent = text;
    const y = $("#askYes"), n = $("#askNo");
    y.textContent = yes; y.className = danger ? "danger" : "btn-gold";
    const close = (v) => { $("#askSheet").hidden = true; y.onclick = n.onclick = null; done(v); };
    y.onclick = () => close(true); n.onclick = () => close(false);
    $("#askSheet").hidden = false;
  });
}
let toastT = 0;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2200);
}

/* ================= DRAFT ================= */
function slotHTML(id, side, i) {
  const h = HERO[id];
  if (!h) return `<button class="slot" data-side="${side}" data-i="${i}"><span class="ph">+</span><span>Pick ${i + 1}</span></button>`;
  return `<button class="slot filled" data-side="${side}" data-i="${i}">${img(h)}<div><div class="nm">${esc(h.name)}</div><small>WR ${pct(wr(id))}</small></div></button>`;
}
function renderBoard() {
  $("#allySlots").innerHTML = st.ally.map((id, i) => slotHTML(id, "ally", i)).join("");
  $("#enemySlots").innerHTML = st.enemy.map((id, i) => slotHTML(id, "enemy", i)).join("");
  for (const k of ["banA", "banB"]) $("#" + k).innerHTML = st[k].map((id, i) => `<button class="ban ${id ? "filled" : ""}" data-side="${k}" data-i="${i}" aria-label="${SIDENAME[k]} ${i + 1}">${id ? img(HERO[id]) : ""}</button>`).join("");
  renderTurn();
}
function verdict(p) {
  if (p >= 0.6) return ["Tim kita unggul jauh", "a"];
  if (p >= 0.54) return ["Tim kita unggul", "a"];
  if (p > 0.515) return ["Tim kita unggul tipis", "a"];
  if (p >= 0.485) return ["Seimbang", "n"];
  if (p > 0.46) return ["Musuh unggul tipis", "e"];
  if (p > 0.4) return ["Musuh unggul", "e"];
  return ["Musuh unggul jauh", "e"];
}
function renderMeter() {
  const A = picked(st.ally), B = picked(st.enemy), p = winProb(A, B);
  $("#barAlly").style.width = pct(p); $("#barEnemy").style.width = pct(1 - p);
  $("#pAlly").textContent = pct(p); $("#pEnemy").textContent = pct(1 - p);
  const v = $("#verdict");
  if (!A.length && !B.length) { v.textContent = "Pilih hero untuk mulai"; v.className = "verdict"; $("#whyBox").innerHTML = ""; return; }
  const [t, c] = verdict(p); v.textContent = t; v.className = "verdict " + c;
  const ta = teamParts(A, B), tb = teamParts(B, A), f = (o, k, fn) => (o ? fn(o[k]) : "–");
  $("#whyBox").innerHTML = `
    <div class="bd"><span>Rata-rata win rate hero</span><b class="a">${f(ta, "base", pct)}</b><b class="e">${f(tb, "base", pct)}</b></div>
    <div class="bd"><span>Efek counter</span><b class="a">${f(ta, "ctr", (x) => sgn(x, 2))}</b><b class="e">${f(tb, "ctr", (x) => sgn(x, 2))}</b></div>
    <div class="bd"><span>Efek sinergi tim</span><b class="a">${f(ta, "syn", (x) => sgn(x, 2))}</b><b class="e">${f(tb, "syn", (x) => sgn(x, 2))}</b></div>
    <div class="bd-note">Biru = tim kita, merah = musuh. Data rank ${RANKNAME[st.rank]}.</div>`;
}
function reasons(x, mates, foes, ban = false) {
  const out = [];
  const cs = foes.map((b) => [b, C(x, b), Craw(x, b)]).sort((a, b) => b[1] - a[1]);
  cs.filter((c) => c[1] >= 0.004).slice(0, 3).forEach(([b, , v]) => out.push(`<span class="tag ${ban ? "r" : "g"}">${ban ? "counter" : "kuat lawan"} ${esc(HERO[b].name)} ${sgn(v)}</span>`));
  cs.filter((c) => c[1] <= -0.008).slice(-2).forEach(([b, , v]) => out.push(`<span class="tag r">lemah lawan ${esc(HERO[b].name)} ${sgn(v)}</span>`));
  mates.map((a) => [a, Sy(x, a), Syraw(x, a)]).sort((a, b) => b[1] - a[1]).filter((c) => c[1] >= 0.004).slice(0, 2)
    .forEach(([a, , v]) => out.push(`<span class="tag g">sinergi ${esc(HERO[a].name)} ${sgn(v)}</span>`));
  return out.join("");
}
function suggest(mates, foes, lane, n) {
  const u = used(), before = winProb(mates, foes);
  return BASE.ids.filter((id) => !u.has(id) && (!lane || HERO[id].lanes.includes(lane)) && S().wr[id])
    .map((id) => ({ id, p: winProb([...mates, id], foes) }))
    .sort((a, b) => b.p - a.p).slice(0, n).map((r) => ({ ...r, gain: r.p - before }));
}
function renderReco() {
  const A = picked(st.ally), B = picked(st.enemy);
  $("#laneChips").innerHTML = [["", "Semua"], ...Object.entries(LANE)].map(([k, v]) => `<button class="chip ${st.lane === k ? "on" : ""}" data-lane="${k}">${v}</button>`).join("");
  $("#recoList").innerHTML = A.length >= 5 ? `<div class="empty">Tim kita sudah lengkap 5 hero. Lihat tab <b>Emblem</b> untuk build.<br><button class="btn-gold" style="margin-top:12px" onclick="document.getElementById('resetBtn').click()">↺ Mulai Draft Baru</button></div>` :
    suggest(A, B, st.lane, 12).map((r, i) => {
      const h = HERO[r.id], why = reasons(r.id, A, B);
      return `<div class="rc"><div class="av">${img(h)}<span class="rk">${i + 1}</span></div>
        <div><div class="nm">${esc(h.name)}${fewTag(r.id)}</div><div class="meta">${roles(h)} · WR ${pct(wr(r.id))}</div>
        <div class="tags">${why || '<span class="tag">unggul dari win rate dasarnya</span>'}</div>
        <div class="btns"><button class="act a" data-add="ally" data-id="${r.id}">Pick</button><button class="act o" data-hero="${r.id}">Detail</button></div></div>
        <div class="pct"><b>${pct(r.p)}</b><small class="${r.gain >= 0 ? "pos" : "neg"}">${sgn(r.gain)}</small></div></div>`;
    }).join("");
  const full = picked(st.banA).length >= 5;
  $("#threatList").innerHTML = B.length >= 5 ? `<div class="empty">Musuh sudah lengkap 5 hero, tidak ada lagi yang perlu di-ban.</div>` :
    banRecs(10).map((r, i) => {
      const h = HERO[r.id];
      return `<div class="rc"><div class="av">${img(h)}<span class="rk">${i + 1}</span></div>
        <div><div class="nm">${esc(h.name)}${fewTag(r.id)}</div><div class="meta">${roles(h)} · ban rate ${pct(brate(r.id))}</div>
        <div class="tags">${reasons(r.id, B, A, true) || '<span class="tag">win rate tinggi di rank ini</span>'}</div>
        <div class="btns"><button class="act e" data-add="banA" data-id="${r.id}" ${full ? "disabled" : ""}>Ban</button><button class="act o" data-add="enemy" data-id="${r.id}">Musuh pick</button><button class="act o" data-hero="${r.id}">Detail</button></div></div>
        <div class="pct"><b style="color:var(--enemy)">${pct(r.p)}</b><small style="color:var(--mut)">peluang musuh</small></div></div>`;
    }).join("");
  $("#foeBanList").innerHTML = A.length >= 5 ? `<div class="empty">Tim kita sudah lengkap.</div>` :
    suggest(A, B, "", 5).map((r) => {
      const h = HERO[r.id];
      return `<div class="rc mini"><div class="av">${img(h)}</div>
        <div><div class="nm">${esc(h.name)}</div><div class="meta">${roles(h)} · bagus untuk tim kita (${pct(r.p)})</div></div>
        <div class="btns"><button class="act e" data-add="banB" data-id="${r.id}">Musuh ban</button></div></div>`;
    }).join("");
}

/* ---------- emblem ---------- */
function bestBuilds(id, lane) {
  const b = BASE.builds[id] || {}, all = [];
  (lane ? [lane] : Object.keys(b)).forEach((l) => (b[l] || []).forEach((x) => all.push({ ...x, lane: l })));
  const solid = all.filter((x) => x.pr >= 0.01);
  return (solid.length ? solid : all).sort((a, b) => b.wr - a.wr);
}
function buildHTML(x, label) {
  const tals = x.talents.map((t) => BASE.talents[t]).filter(Boolean);
  const items = x.items.map((e) => BASE.equips[e]).filter(Boolean);
  const sp = BASE.spells[x.spellid];
  return `<div class="build">
    <div class="build-top">${x.eimg ? `<img class="em" src="${esc(x.eimg)}" alt="">` : ""}
      <div class="t">${label ? `<span class="badge-data">${label}</span> ` : ""}<b>Emblem ${esc(x.emblem)}</b><small>${LANE[x.lane] || x.lane} · dipakai ${pct(x.pr)} pemain</small></div>
      <div class="wrbadge"><b>${pct(x.wr)}</b><small>win rate</small></div></div>
    <div class="attrs">${x.attr.map((a) => `<span class="tag">${esc(a)}</span>`).join("")}</div>
    <div class="row-l">Talent</div>
    <div class="talrow">${tals.map((t) => `<div class="tal"><img src="${esc(t.img)}" alt="">${esc(t.n)}<small>T${t.tier}</small></div>`).join("")}</div>
    <div class="row-l">Spell &amp; item inti</div>
    <div class="items">${sp ? `<div><img src="${esc(sp.img)}" alt="">${esc(sp.n)}</div>` : ""}${items.map((e) => `<div><img src="${esc(e.img)}" alt="">${esc(e.n)}</div>`).join("")}</div>
  </div>`;
}
function enemyAdvice(id, foes, cur) {
  const r = HERO[id].roles, is = (...x) => x.some((y) => r.includes(y));
  const cnt = (role) => foes.filter((f) => HERO[f].roles.includes(role)).length;
  const tanky = cnt("tank") + cnt("fighter"), burst = cnt("assassin") + cnt("mage"), mm = cnt("marksman");
  const out = [];
  const add = (tid, why) => {
    const t = BASE.talents[tid]; if (!t) return;
    const has = cur && cur.talents.includes(tid);
    out.push(`<div class="adv"><img src="${esc(t.img)}" alt=""><div><span class="badge-logic">SARAN LOGIKA</span><br>
      ${has ? "Build data sudah memakai" : "Pertimbangkan"} <b>${esc(t.n)}</b> (Tier ${t.tier}). ${why}<small>Efek resmi: ${esc(t.desc)}</small></div></div>`);
  };
  if (tanky >= 3 && is("mage", "fighter", "assassin")) add(T.IMPURE_RAGE, `Musuh punya ${tanky} tank/fighter ber-HP tinggi; damage skill kamu ikut memotong persen Max HP mereka.`);
  if (tanky >= 3 && is("marksman")) add(T.RUPTURE, `Musuh punya ${tanky} tank/fighter; penetrasi tambahan membantu menembus defense mereka.`);
  if (burst >= 3 && is("marksman", "mage", "assassin")) add(T.FIRMNESS, `Musuh punya ${burst} assassin/mage dengan burst damage; defense tambahan memperbesar peluang selamat.`);
  if (burst >= 3 && is("marksman", "mage")) add(T.TENACITY, `Pilihan tier 2 untuk bertahan saat HP di bawah 50% menghadapi burst.`);
  if (mm >= 2 && is("fighter")) add(T.WEAKNESS_FINDER, `Musuh punya ${mm} marksman; basic attack kamu memperlambat dan memotong attack speed mereka.`);
  return out.length ? out.join("") : `<p class="note">Komposisi musuh saat ini tidak memicu penyesuaian khusus. Pakai build data di atas.</p>`;
}
function renderEmblem() {
  const A = picked(st.ally), B = picked(st.enemy);
  if (!A.length) { $("#emblemBox").innerHTML = `<div class="empty">Pick hero tim kita dulu, lalu emblem terbaiknya muncul di sini.</div>`; return; }
  $("#emblemBox").innerHTML = A.map((id) => {
    const h = HERO[id], bb = bestBuilds(id);
    return `<div class="ehero"><div class="ehero-h">${img(h)}<div><b>${esc(h.name)}</b><div style="color:var(--mut);font-size:12px">${roles(h)}</div></div></div>
      ${bb.length ? buildHTML(bb[0], "DATA TERBAIK") : `<p class="note">Belum ada data build untuk hero ini.</p>`}
      ${B.length ? enemyAdvice(id, B, bb[0]) : `<p class="note">Isi pick musuh untuk melihat saran penyesuaian emblem.</p>`}</div>`;
  }).join("");
}
function setDtab(t) {
  st.dtab = t;
  $$("#draftSeg button").forEach((b) => b.classList.toggle("on", b.dataset.dtab === t));
  $$("[data-dpanel]").forEach((p) => (p.hidden = p.dataset.dpanel !== t));
}
// Kandidat ban tim kita = hero yang paling menaikkan peluang MUSUH kalau mereka ambil (melawan pick kita sekarang).
function banRecs(n) { return suggest(picked(st.enemy), picked(st.ally), "", n); }

function renderTurn() {
  const box = $("#turnBox"); if (!box) return;
  const modes = [["mpl", "MPL"], ["ranked", "Ranked"], ["free", "Bebas"]];
  let h = `<div class="turn-h"><div class="seg mini">${modes.map(([k, v]) => `<button data-mode="${k}" class="${st.mode === k ? "on" : ""}">${v}</button>`).join("")}</div>
    ${st.mode !== "free" ? `<button class="fp ${st.first}" data-first="1">${st.first === "ally" ? "Kita first pick" : "Musuh first pick"} ⇄</button>` : ""}
    <button class="help" data-help="giliran">?</button></div>`;
  if (st.mode === "free") { box.innerHTML = h + `<div class="turn-note">Mode bebas: isi slot pick dan ban sesukamu. Pilih <b>MPL</b> atau <b>Ranked</b> untuk panduan giliran langkah demi langkah.</div>`; return; }
  const steps = draftSteps(), cur = steps.find((s) => !s.done);
  h += `<div class="steps">${steps.map((s) => `<i class="${s.team === "ally" ? "a" : "e"} ${s.kind} ${s.done ? "done" : ""} ${s === cur ? "cur" : ""}" title="${s.ph}"></i>`).join("")}</div>`;
  if (!cur) { box.innerHTML = h + `<div class="turn-now done">✓ Draft selesai. Cek tab <b>Emblem</b> untuk build tim kita.</div>`; return; }
  const A = picked(st.ally), B = picked(st.enemy), ours = cur.team === "ally";
  const what = cur.kind === "ban" ? "BAN" : "PICK", who = ours ? "Tim Kita" : "Musuh";
  let recs, btn, note;
  if (cur.kind === "pick" && ours) { recs = suggest(A, B, st.lane, 3); btn = ["a", "ally", "Pick"]; note = "Pick terbaik untuk tim kita sekarang"; }
  else if (cur.kind === "ban" && ours) { recs = banRecs(3); btn = ["e", "banA", "Ban"]; note = "Ban hero yang paling berbahaya di tangan musuh"; }
  else if (cur.kind === "pick") { recs = suggest(B, A, "", 3); btn = ["e", "enemy", "Musuh pick"]; note = "Prediksi: pick terkuat musuh melawan kita. Masukkan pilihan musuh yang sebenarnya"; }
  else { recs = suggest(A, B, "", 3); btn = ["e", "banB", "Musuh ban"]; note = "Prediksi: musuh kemungkinan mem-ban hero terbaik untuk kita. Siapkan cadangan"; }
  h += `<div class="turn-now ${ours ? "a" : "e"}"><div><small>${esc(cur.ph)} · ${cur.kind === "ban" ? "Ban" : "Pick"} ke-${cur.n} ${who}</small><b>Giliran ${what} ${who}</b></div>
    <button class="act o" data-side="${cur.slot}" data-i="${st[cur.slot].indexOf(0)}">Pilih manual</button></div>
    <div class="turn-note">${note}:</div>
    <div class="turn-recs">${recs.map((r) => `<button class="tr-hero" data-add="${btn[1]}" data-id="${r.id}">${img(HERO[r.id])}<span>${esc(HERO[r.id].name)}</span><small>${btn[2]}</small></button>`).join("")}</div>`;
  if (st.mode === "ranked") h += `<div class="turn-note dim">Urutan ranked bisa berubah antar-patch. Selalu ikuti giliran yang tampil di game.</div>`;
  box.innerHTML = h;
}

function renderDraft() { renderBoard(); renderMeter(); renderReco(); renderEmblem(); setDtab(st.dtab); save(); }

/* ================= picker ================= */
let pick = null, roleF = "";
function openPicker(side, i) {
  pick = { side, i };
  $("#pickerTitle").textContent = side.startsWith("ban") ? `${SIDENAME[side]} ${i + 1}` : `${SIDENAME[side]} · Pick ${i + 1}`;
  $("#pickerSearch").value = ""; $("#picker").hidden = false; renderPicker();
}
function roleChips(cur, attr) {
  return [["", "Semua"], ...Object.entries(ROLE)].map(([k, v]) => `<button class="chip ${cur === k ? "on" : ""}" data-${attr}="${k}">${v}</button>`).join("");
}
function renderPicker() {
  const q = $("#pickerSearch").value.trim().toLowerCase(), u = used(), cur = st[pick.side][pick.i];
  $("#roleChips").innerHTML = roleChips(roleF, "role");
  $("#pickerGrid").innerHTML = BASE.heroes.filter((h) => (!q || h.name.toLowerCase().includes(q)) && (!roleF || h.roles.includes(roleF)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((h) => `<button class="hc ${u.has(h.id) && h.id !== cur ? "taken" : ""}" data-pick="${h.id}">${img(h)}<span>${esc(h.name)}</span></button>`).join("");
}
function place(side, id) {
  for (const k of SIDES) st[k] = st[k].map((x) => (x === id ? 0 : x));
  const i = st[side].indexOf(0);
  if (i < 0) { toast(side.startsWith("ban") ? `${SIDENAME[side]} sudah 5 hero.` : side === "ally" ? "Tim kita sudah 5 hero." : "Musuh sudah 5 hero."); return; }
  st[side][i] = id; $("#heroSheet").hidden = true; renderDraft();
}

/* ================= HERO ================= */
function renderHeroGrid() {
  const q = $("#heroSearch").value.trim().toLowerCase();
  $("#heroRoleChips").innerHTML = roleChips(st.hrole, "hrole");
  $("#heroGrid").innerHTML = BASE.heroes.filter((h) => (!q || h.name.toLowerCase().includes(q)) && (!st.hrole || h.roles.includes(st.hrole)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((h) => `<button class="hc" data-hero="${h.id}">${img(h)}<span>${esc(h.name)}</span></button>`).join("");
}
function heroRows(rows, fmt) {
  return `<div class="list">${rows.map(([o, v]) => { const h = HERO[o];
    return `<div class="rc" data-hero="${o}"><div class="av">${img(h)}</div><div><div class="nm">${esc(h.name)}${fewTag(o)}</div><div class="meta">${fmt(o, v)}</div></div>
      <div class="pct"><b class="${v >= 0 ? "pos" : "neg"}" style="font-size:16px">${sgn(v)}</b></div></div>`; }).join("")}</div>`;
}
let htab = "counter";
const SORTNOTE = `<p class="note">Angka = data asli. Urutan memperhitungkan jumlah pemakai, jadi hero yang sering dipakai (angkanya lebih bisa dipercaya) bisa berada di atas angka yang lebih besar tapi bersampel kecil.</p>`;
async function showHero(id) {
  if (!DETAIL) DETAIL = await getJSON("data/detail.json");
  const h = HERO[id], d = DETAIL[id] || {}, others = BASE.ids.filter((o) => o !== id && S().wr[o]);
  const top = (f, n) => others.map((o) => [o, f(o, 1), f(o, 0)]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([o, , v]) => [o, v]);
  const tabs = { counter: "Counter", kuat: "Kuat Lawan", sinergi: "Teman", build: "Build", skill: "Skill" };
  let body = "";
  if (htab === "counter") body = `<div class="panel-h"><h2>Counter ${esc(h.name)}</h2><button class="help" data-help="counter">?</button></div>` +
    heroRows(top((o, k) => (k ? C(o, id) : Craw(o, id)), 12), (o, v) => `menang ~${pct(wr(o) + v)} saat melawan ${esc(h.name)} (biasanya ${pct(wr(o))})`) + SORTNOTE;
  if (htab === "kuat") body = `<div class="panel-h"><h2>${esc(h.name)} kuat melawan</h2><button class="help" data-help="kuat">?</button></div>` +
    heroRows(top((o, k) => (k ? C(id, o) : Craw(id, o)), 12), (o, v) => `${esc(h.name)} menang ~${pct(wr(id) + v)} melawan ${esc(HERO[o].name)}`) + SORTNOTE;
  if (htab === "sinergi") body = `<div class="panel-h"><h2>Teman setim terbaik</h2><button class="help" data-help="sinergi">?</button></div>` +
    heroRows(top((o, k) => (k ? Sy(id, o) : Syraw(id, o)), 10), (o, v) => `${esc(h.name)} menang ~${pct(wr(id) + v)} bersama ${esc(HERO[o].name)}`) + SORTNOTE;
  if (htab === "build") { const bb = bestBuilds(id); body = `<div class="panel-h"><h2>Build dari statistik pemain</h2><button class="help" data-help="emblem">?</button></div>` +
    (bb.length ? bb.map((x, i) => buildHTML(x, i === 0 ? "TERBAIK" : "")).join("") : `<div class="empty">Belum ada data build.</div>`) + `<p class="note">Build dari semua rank, diurutkan menurut win rate (minimal dipakai 1% pemain).</p>`; }
  if (htab === "skill") body = (d.skills || []).map((s) => `<div class="skill"><img src="${esc(s.img)}" alt=""><div><b>${esc(s.n)}</b> ${s.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(" ")}
    ${s.cd ? `<div class="cd">${esc(s.cd)}</div>` : ""}<p>${esc(s.desc)}</p></div></div>`).join("") + `<p class="note">Teks skill resmi dari MLBB Academy.</p>`;

  $("#heroDetail").innerHTML = `
    <div class="hd-top">${img(h)}<div><h2>${esc(h.name)}</h2><div class="meta">${roles(h)} · ${h.lanes.map((x) => LANE[x]).join(", ")}</div>
      <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">${(d.spec || []).map((s) => `<span class="tag">${esc(s)}</span>`).join("")}${fewTag(id)}</div></div>
      <button class="btn-ghost sm hd-close" data-close>✕</button></div>
    <div class="kpis"><div class="kpi"><b>${pct(wr(id))}</b><small>Win rate</small></div><div class="kpi"><b>${pct(prate(id), 2)}</b><small>Pick rate</small></div><div class="kpi"><b>${pct(brate(id))}</b><small>Ban rate</small></div></div>
    ${d.ability && d.ability.length === 4 ? `<div class="abil">${d.ability.map((v, i) => `<div>${ABIL[i]}<i><u style="width:${Math.min(100, v)}%"></u></i></div>`).join("")}</div>` : ""}
    ${d.story ? `<div class="story">“${esc(d.story)}”</div>` : ""}
    <div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap"><button class="act a" data-add="ally" data-id="${id}">Pick ke Tim Kita</button><button class="act e" data-add="enemy" data-id="${id}">Musuh Pick</button><button class="act o" data-add="banA" data-id="${id}">Ban (Tim Kita)</button></div>
    <div class="seg mini" style="margin-top:14px">${Object.entries(tabs).map(([k, v]) => `<button data-htab="${k}" data-hid="${id}" class="${htab === k ? "on" : ""}">${v}</button>`).join("")}</div>
    <div>${body}</div>
    <p class="note">Statistik rank ${RANKNAME[st.rank]}.</p>`;
  $("#heroSheet").hidden = false;
}

/* ================= TIER ================= */
function renderTier() {
  if (!BASE) return;
  $("#tierRoleChips").innerHTML = roleChips(st.trole, "trole");
  $$("#tierSort button").forEach((b) => b.classList.toggle("on", b.dataset.tsort === st.tsort));
  const all = BASE.ids.filter((id) => S().wr[id]).sort((a, b) => wrAdj(b) - wrAdj(a)), n = all.length, tier = {};
  all.forEach((id, i) => { const q = i / n; tier[id] = q < 0.1 ? "S" : q < 0.3 ? "A" : q < 0.7 ? "B" : q < 0.9 ? "C" : "D"; });
  const key = { tier: wrAdj, wr, pick: prate, ban: brate }[st.tsort];
  const rows = all.filter((id) => !st.trole || HERO[id].roles.includes(st.trole)).sort((a, b) => key(b) - key(a));
  const vals = rows.map(key), lo = st.tsort === "tier" || st.tsort === "wr" ? Math.min(...vals) - 0.01 : 0, hi = Math.max(...vals, 0.0001);
  const note = st.tsort === "tier" ? `<p class="note" style="margin:0 0 4px">Skor = win rate yang dikoreksi menurut jumlah pemakai. Ketuk ? untuk penjelasan.</p>` : "";
  $("#tierList").innerHTML = note + rows.map((id) => { const h = HERO[id];
    const main = st.tsort === "pick" ? pct(prate(id), 2) : st.tsort === "ban" ? pct(brate(id)) : st.tsort === "tier" ? (wrAdj(id) * 100).toFixed(1) : pct(wr(id));
    const lbl = st.tsort === "pick" ? "pick rate" : st.tsort === "ban" ? "ban rate" : st.tsort === "tier" ? `skor · WR ${pct(wr(id))}` : "win rate";
    return `<button class="tr" data-hero="${id}"><span class="t t-${tier[id]}">${tier[id]}</span>${img(h)}
      <div><div class="nm">${esc(h.name)}</div><div class="meta">${roles(h)}${few(id) ? " · sampel kecil" : ""}</div><div class="minibar"><u style="width:${((key(id) - lo) / (hi - lo)) * 100}%"></u></div></div>
      <div class="nums"><b>${main}</b>${lbl}</div></button>`; }).join("");
}

/* ================= INFO ================= */
function renderInfo() {
  const m = BASE.meta, checks = m.checks || [], ok = checks.filter((c) => c.ok).length;
  $("#infoBox").innerHTML = `
  <div class="panel prose">
    <h3>Tentang data</h3>
    <p>Semua statistik berasal dari <b>MLBB Academy (data resmi Moonton)</b>, diambil lewat API komunitas arena.rone.dev. Aplikasi ini tidak berafiliasi dengan Moonton.</p>
    <ul><li>Diambil: <b>${esc(m.fetched)}</b></li>${m.game_version ? `<li>Versi game tercatat: <b>${esc(m.game_version)}</b></li>` : ""}
    <li>${BASE.ids.length} hero · 6 tingkat rank · teks talent, spell, skill, dan item resmi berbahasa Indonesia</li></ul>
  </div>
  <div class="panel prose">
    <h3>Pemeriksaan validitas data</h3>
    <p><b>${ok}/${checks.length}</b> pemeriksaan otomatis lulus saat data diambil.</p>
    <div class="checks">${checks.map((c) => `<div class="ck ${c.ok ? "" : "bad"}"><span>${esc(c.name)}</span><small>${esc(c.info)}</small></div>`).join("")}</div>
  </div>
  <div class="panel prose">
    <h3>Cara aplikasi menghitung</h3>
    <p><b>1. Win rate tiap hero</b> di rank yang dipilih (7 hari terakhir).</p>
    <p><b>2. Efek counter</b>: data resmi mencatat perubahan win rate hero A saat melawan hero B, untuk semua pasangan hero.</p>
    <p><b>3. Efek sinergi</b>: perubahan win rate saat dua hero satu tim.</p>
    <p><b>4. Gabungan</b>: untuk tiap hero, win rate + efek counter terhadap semua musuh + efek sinergi dengan semua kawan, lalu dirata-rata per tim. Kedua tim dibandingkan dengan rumus <b>log5</b>, rumus statistik standar untuk peluang A mengalahkan B.</p>
    <p><b>5. Koreksi sampel kecil</b>: angka dari hero yang jarang dipakai diberi bobot lebih kecil (bobot = pick rate ÷ (pick rate + 0,4%)). Label di layar tetap menampilkan angka asli.</p>
  </div>
  <div class="panel prose">
    <h3>Batasan (penting)</h3>
    <ul><li>Statistiknya asli, tapi <b>peluang menang tetap estimasi</b>. Tidak ada aplikasi yang bisa memastikan hasil pertandingan.</li>
    <li>Data berubah setiap patch. Perbarui data setelah ada patch baru.</li>
    <li>Saran emblem terhadap komposisi musuh ditandai <span class="badge-logic">SARAN LOGIKA</span> karena tidak ada data resminya.</li></ul>
  </div>`;
}

/* ================= UPDATE ================= */
const UPD = { busy: false, ctrl: null, prog: null, msg: "", err: "", app: null };
const APK_SERVER = "http://localhost:8096";
function ageDays(str) { const t = Date.parse(String(str).replace(" UTC", "Z").replace(" ", "T")); return isNaN(t) ? null : Math.floor((Date.now() - t) / 864e5); }
function renderUpdate() {
  if (!BASE) return;
  const m = BASE.meta, rf = m.rankFetched || {}, age = ageDays(rf[st.rank] || m.fetched);
  const p = UPD.prog, ver = AppBridge.available ? AppBridge.version() : null;
  const fmtEta = (s) => (s == null ? "" : s >= 60 ? `±${Math.ceil(s / 60)} menit lagi` : `±${s} detik lagi`);
  $("#updDot").hidden = !(age !== null && age >= 7);
  $("#updateBox").innerHTML = `
  <div class="panel">
    <div class="panel-h"><h2>Update Data Statistik</h2><span class="badge-data">RESMI</span></div>
    <div class="upd-stat">
      <div><small>Data rank ${RANKNAME[st.rank]}</small><b>${esc((rf[st.rank] || m.fetched).slice(0, 16))}</b>
        <span class="${age >= 7 ? "neg" : "pos"}">${age === null ? "" : age === 0 ? "hari ini" : age + " hari lalu"}</span></div>
      <div><small>Versi game tercatat</small><b>${esc(m.game_version || "–")}</b><span class="mut">${m.lastUpdate ? "diperbarui di aplikasi" : "data bawaan"}</span></div>
    </div>
    ${age >= 7 ? `<div class="adv" style="margin-top:10px"><div>Data rank ini sudah <b>${age} hari</b>. Meta bisa berubah setelah patch, jadi sebaiknya diperbarui.</div></div>` : ""}
    ${UPD.busy ? `
      <div class="progress"><div style="width:${p ? Math.min(100, (p.done / p.total) * 100) : 2}%"></div></div>
      <div class="prog-txt"><span>${esc(p ? p.label : "Menyiapkan…")}</span><span>${p ? Math.min(100, Math.round((p.done / p.total) * 100)) + "%" : ""}</span></div>
      <p class="note">${p ? `${p.done}/${p.total} permintaan · ${fmtEta(p.eta)}` : ""}. Biarkan aplikasi tetap terbuka.</p>
      <button class="btn-ghost wide" id="updCancel">Batalkan</button>` : `
      <button class="btn-gold wide" data-upd="quick">Update Cepat · rank ${RANKNAME[st.rank]} (±1–2 menit)</button>
      <button class="btn-ghost wide" data-upd="full" style="margin-top:8px">Update Lengkap · semua rank, build, skill (±8–10 menit)</button>`}
    ${UPD.msg ? `<div class="okbox">${UPD.msg}</div>` : ""}
    ${UPD.err ? `<div class="errbox">${esc(UPD.err)}</div>` : ""}
    <div class="row-l">Cara kerja</div>
    <ul class="upd-list">
      <li><b>Update Cepat</b>: win rate, counter, dan sinergi untuk rank yang sedang dipilih.</li>
      <li><b>Update Lengkap</b>: semua rank, plus hero baru, build/emblem, skill, item, dan talent. Pakai ini setelah ada patch atau hero baru.</li>
      <li>Data baru <b>hanya disimpan kalau semua pemeriksaan validitas lulus</b>. Kalau ada yang gagal, data lama tetap dipakai.</li>
      <li>Butuh internet. Kecepatan dibatasi supaya server data tidak terbebani.</li>
    </ul>
    ${m.lastUpdate ? `<button class="btn-ghost sm" id="updReset" style="margin-top:6px">Kembalikan ke data bawaan aplikasi</button>` : ""}
  </div>
  <div class="panel">
    <div class="panel-h"><h2>Update Aplikasi</h2></div>
    ${AppBridge.available ? `
      <div class="upd-stat"><div><small>Versi terpasang</small><b>${esc(ver ? ver.name : "?")}</b><span class="mut">build ${esc(ver ? ver.code : "?")}</span></div>
        <div><small>Versi terbaru</small><b>${UPD.app && UPD.app.latest ? esc(UPD.app.latest.versionName) : "–"}</b><span class="${UPD.app && UPD.app.newer ? "pos" : "mut"}">${UPD.app ? (UPD.app.error ? "tidak terhubung" : UPD.app.newer ? "tersedia!" : "sudah terbaru") : "belum dicek"}</span></div></div>
      ${UPD.app && UPD.app.newer ? `<button class="btn-gold wide" id="appInstall">Unduh &amp; Pasang ${esc(UPD.app.latest.versionName)}</button>` : `<button class="btn-ghost wide" id="appCheck">Cek Update Aplikasi</button>`}
      ${UPD.app && UPD.app.error ? `<div class="errbox">Tidak bisa terhubung ke server update (${esc(APK_SERVER)}). Pastikan server APK di Termux sedang berjalan: <code>node serve-apk.mjs</code></div>` : ""}
      <p class="note">Update aplikasi diambil dari server APK di Termux (${esc(APK_SERVER)}). Android akan meminta konfirmasi sebelum memasang.</p>`
    : `<p class="note">Update aplikasi hanya tersedia di versi APK.</p>`}
  </div>`;
}
async function startUpdate(mode) {
  if (UPD.busy) return;
  UPD.busy = true; UPD.err = ""; UPD.msg = ""; UPD.prog = null; UPD.ctrl = new AbortController();
  renderUpdate();
  let last = 0;
  try {
    const res = await Updater.run(mode, st.rank, (p) => { UPD.prog = p; if (Date.now() - last > 250) { last = Date.now(); renderUpdate(); } }, UPD.ctrl.signal);
    const ok = res.checks.filter((c) => c.ok).length;
    UPD.msg = `✓ Update ${mode === "full" ? "lengkap" : "cepat"} selesai dalam ${Math.round(res.seconds / 60) || "<1"} menit. ${ok}/${res.checks.length} pemeriksaan validitas lulus. Memuat ulang data…`;
    UPD.busy = false; renderUpdate();
    setTimeout(() => location.reload(), 1500);
  } catch (e) {
    UPD.busy = false; UPD.err = e.message || String(e); renderUpdate();
  }
}
async function appCheck() {
  UPD.app = { checking: true }; renderUpdate();
  const r = await AppBridge.check(APK_SERVER);
  UPD.app = r && !r.error ? r : { error: (r && r.error) || "gagal" }; renderUpdate();
}
async function appInstall() {
  const b = $("#appInstall"); if (b) { b.disabled = true; b.textContent = "Mengunduh…"; }
  const r = await AppBridge.install(APK_SERVER);
  if (!r || r.error) { UPD.app = { error: (r && r.error) || "gagal" }; }
  renderUpdate();
}

/* ================= navigasi & events ================= */
function go(scr) {
  $$(".bottomnav button").forEach((b) => b.classList.toggle("on", b.dataset.scr === scr));
  $$(".screen").forEach((s) => s.classList.toggle("on", s.id === "scr-" + scr));
  window.scrollTo(0, 0);
}
function closeTop() {
  if (!$("#askSheet").hidden) { $("#askNo").click(); return true; }
  for (const id of ["#helpSheet", "#picker", "#heroSheet"]) if (!$(id).hidden) { $(id).hidden = true; return true; }
  return false;
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("button, .rc[data-hero], .tag[data-help]");
  if (!t) { if (e.target.classList.contains("sheet-wrap")) e.target.hidden = true; return; }
  const d = t.dataset;
  if (d.close !== undefined) t.closest(".sheet-wrap").hidden = true;
  else if (d.help) openHelp(d.help);
  else if (d.scr) { go(d.scr); if (d.scr === "update") renderUpdate(); }
  else if (d.upd) startUpdate(d.upd);
  else if (t.id === "updCancel") { if (UPD.ctrl) UPD.ctrl.abort(); }
  else if (t.id === "updReset") ask("Kembalikan data bawaan?", "Data hasil update akan dihapus dan aplikasi memakai data bawaan lagi.", "Kembalikan", true)
    .then((ok) => ok && DataStore.reset().then(() => location.reload()));
  else if (t.id === "appCheck") appCheck();
  else if (t.id === "appInstall") appInstall();
  else if (d.dtab) { setDtab(d.dtab); save(); }
  else if (d.mode) { st.mode = d.mode; renderTurn(); save(); }
  else if (d.first) { st.first = st.first === "ally" ? "enemy" : "ally"; renderTurn(); save(); }
  else if (d.side) openPicker(d.side, +d.i);
  else if (d.pick) { const id = +d.pick; for (const k of SIDES) st[k] = st[k].map((x) => (x === id ? 0 : x)); st[pick.side][pick.i] = id; $("#picker").hidden = true; renderDraft(); }
  else if (d.role !== undefined) { roleF = d.role; renderPicker(); }
  else if (d.hrole !== undefined) { st.hrole = d.hrole; renderHeroGrid(); save(); }
  else if (d.trole !== undefined) { st.trole = d.trole; renderTier(); save(); }
  else if (d.tsort) { st.tsort = d.tsort; renderTier(); save(); }
  else if (d.lane !== undefined) { st.lane = d.lane; renderReco(); save(); }
  else if (d.add) place(d.add, +d.id);
  else if (d.htab) { htab = d.htab; showHero(+d.hid); }
  else if (d.hero) { htab = "counter"; showHero(+d.hero); }
});
$("#pickerClear").onclick = () => { st[pick.side][pick.i] = 0; $("#picker").hidden = true; renderDraft(); };
$("#pickerSearch").oninput = renderPicker;
$("#heroSearch").oninput = renderHeroGrid;
$("#resetBtn").onclick = async () => {
  if (!used().size) { toast("Draft sudah kosong."); return; }
  if (!(await ask("Mulai draft baru?", "Semua pick dan ban kedua tim akan dikosongkan.", "Kosongkan", true))) return;
  st.ally = [0, 0, 0, 0, 0]; st.enemy = [0, 0, 0, 0, 0]; st.banA = [0, 0, 0, 0, 0]; st.banB = [0, 0, 0, 0, 0]; st.lane = "";
  renderDraft(); window.scrollTo({ top: 0, behavior: "smooth" }); toast("Draft dikosongkan. Siap draft baru!");
};
$("#rankSel").onchange = async (e) => { st.rank = e.target.value; await stats(st.rank); renderDraft(); renderTier(); renderUpdate(); };

// Tombol kembali Android: tutup sheet → kembali ke Draft → keluar
window.onAndroidBack = function () {
  if (closeTop()) return true;
  if (UPD.busy) return true; // jangan keluar saat update berjalan
  if (!$("#scr-draft").classList.contains("on")) { go("draft"); return true; }
  return false;
};

// Animasi pembuka: tampil minimal ±2,6 dtk (bisa dilewati dengan ketuk setelah data siap).
const Intro = (() => {
  const el = $("#intro"), t0 = performance.now();
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let ready = false, closed = false;
  const close = () => {
    if (closed || !el) return; closed = true;
    el.classList.add("out"); setTimeout(() => el.remove(), 650);
  };
  el && el.addEventListener("click", () => ready && close());
  return {
    done() { ready = true; if (el) { el.classList.add("ready"); $("#introMsg").textContent = "Data siap"; } setTimeout(close, Math.max(0, (calm ? 300 : 2600) - (performance.now() - t0))); },
    fail(msg) { el && el.classList.add("ready", "err"); $("#introMsg").textContent = msg; },
  };
})();

(async function init() {
  try {
    BASE = await getJSON("data/base.json");
    BASE.ids.forEach((id, i) => (IDX[id] = i));
    BASE.heroes.forEach((h) => (HERO[h.id] = h));
    for (const k of SIDES) st[k] = (st[k] || [0, 0, 0, 0, 0]).map((x) => (HERO[x] ? x : 0));
    $("#rankSel").value = st.rank;
    const rfd = (BASE.meta.rankFetched || {})[st.rank] || BASE.meta.fetched;
    $("#dataStamp").textContent = `Data resmi · ${rfd.slice(0, 10)}`;
    await stats(st.rank);
    renderDraft(); renderHeroGrid(); renderTier(); renderInfo(); renderUpdate();
    Intro.done();
    const m = location.hash.match(/^#(hero=(\d+)(?:&tab=(\w+))?|scr=(\w+)(?:&dtab=(\w+))?)/);
    if (m && m[2] && HERO[+m[2]]) { if (m[3]) htab = m[3]; await showHero(+m[2]); }
    if (m && m[4]) go(m[4]);
    if (m && m[5]) setDtab(m[5]);
  } catch (err) { Intro.fail("Gagal memuat data: " + err.message); }
  if ("serviceWorker" in navigator && !/DraftPickApp/.test(navigator.userAgent)) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
