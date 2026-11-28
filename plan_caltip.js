/* ===== plan_caltip.js · Annual Planning Calendar — Date-click Smart Tooltip =====
   ADDITIVE ONLY. এই ফাইল planning.html / plan_calendar.js / erp.js-এর কিছুই বদলায় না।
   Load AFTER plan_calendar.js:   <script src="plan_caltip.js"></script>

   Data (সব READ-ONLY, ERP.spath দিয়ে → Office / Audit আলাদা, কোনো mix হয় না):
   • Production : Production-Shopfloor pack  → ERP.packed(<shopfloor sub id>, "shopfloor")
                  Bay × (Hanger | Sizer | Clip | Acc) = Good Production,  TGT = Planned Production (page-এর নিয়মেই)
   • Holiday    : Planning pack "plan_cal"   → Holiday Setup-এর Upload Sheet (Holiday Name / Type)
   • Day status : window.CAL_DAYS (existing, শুধু রং/স্ট্যাটাস লেবেলের জন্য পড়া হয়)

   Date বের করা: calendar-এর ঘরে date attribute নেই, তাই click delegation — year = #cy, month = .yc-mo-এর ক্রম, day = ঘরের সংখ্যা।
   কোনো localStorage / sessionStorage ব্যবহার করা হয় না। Excel Upload হলে প্রতিটি click-এ pack-এর meta.v মিলিয়ে নতুন ডেটা নামানো হয়। */
(function () {
  "use strict";
  if (window.CalTip) return;

  /* Table header (ছোট নাম) — এখানেই বদলানো যায় */
  const CATS = [["Hanger", /hanger/i], ["Sizer", /sizer/i], ["Clip", /clip/i], ["Accessories", /access/i]];
  const HEAD = { bay: "Bay", tgt: "TGT", tot: "Total", pct: "Ach.%" };
  const BAYC = ["#3b82f6", "#22c55e", "#a855f7", "#f97316", "#14b8a6", "#facc15"];   // Bay-01…06 dot colours (repeat after 6)
  const STATUS = {
    prod: ["Production", "#16a34a"], chg: ["Changeover", "#ea7a0c"], mnt: ["Maintenance", "#e11d2e"],
    hol: ["Holiday", "#0ea5e9"], unp: ["Unplanned", "#9333ea"]
  };
  const DN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MN3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const nat = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
  const fx = v => { const a = Math.abs(v); return a >= 1e9 ? (v / 1e9).toFixed(2) + "B" : a >= 1e6 ? (v / 1e6).toFixed(2) + "M" : a >= 1e3 ? Math.round(v / 1e3) + "K" : String(Math.round(v)) };
  const bayN = s => { const m = String(s).match(/^bay\s*-?\s*0*(\d+)$/i); return m ? "Bay-" + pad(m[1]) : (String(s) || "-") };
  const tmo = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
  const dow = k => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay() };

  /* ---------- context: কে, কোন mode, কোন sub-module (Office/Audit বদলালে নতুন করে) ---------- */
  let CTX = null;
  async function getCtx() {
    await ERP.modeReady();
    if (!CTX || CTX.mode !== ERP.mode) {
      const mode = ERP.mode;
      CTX = {
        mode, p: (async () => {
          const ME = await ERP.require(); if (!ME) return {};
          const mods = await ERP.tree(), M = mods.find(x => /production/i.test(String(x.name)));
          if (!M) return { ME };
          const shop = M.subs.find(s => ERP.packKey(s.name) === "shopfloor") || null;
          const plan = M.subs.find(ERP.isPlanSub) || null;
          return { ME, M, shop: shop && ERP.can(ME, shop.id, "v", M.id) ? shop : null, plan };
        })().catch(e => { console.error(e); CTX = null; return {} })
      };
    }
    return CTX.p;
  }

  /* ---------- pack loader: cache + meta.v মিলিয়ে দেখে; Excel Upload-এর পর নতুন ডেটাই আসে ---------- */
  const FLY = new Map();
  function getPack(id, name) {
    const base = id + "/" + name, ck = "packed:" + ERP.spath(base);
    if (FLY.has(ck)) return FLY.get(ck);
    const p = (async () => {
      const hit = await ERP._get(ck);
      let meta = null;
      try { meta = await tmo(ERP._fetchStorage(base + "_meta.json").then(r => r.json()), 2500) } catch (e) { }
      if (hit && (!meta || meta.v === hit.v)) return hit;
      if (!meta) return hit || null;
      const r = await ERP._fetchStorage(base + ".json.gz");
      const obj = await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).json();
      await ERP._put(ck, obj); return obj;
    })().finally(() => FLY.delete(ck));
    FLY.set(ck, p); return p;
  }

  /* ---------- Holiday (Holiday Setup upload sheet) ---------- */
  const HOLC = new WeakMap();
  function holOf(pk, key) {
    if (!pk || !Array.isArray(pk.rows)) return null;
    let m = HOLC.get(pk);
    if (!m) { m = new Map(); pk.rows.forEach(r => { if (r && r.date) m.set(String(r.date).slice(0, 10), r) }); HOLC.set(pk, m) }
    const r = m.get(key); if (!r) return null;
    if (r.name) return { name: String(r.name), type: String(r.type || "") };
    if (r.off) return { name: "Weekly Off", type: "" };
    return null;
  }

  /* ---------- Production (Production-Shopfloor upload sheet) ---------- */
  const IDX = new WeakMap();
  function index(pk) {                                     // date → rows (একবার বানানো, pack-প্রতি)
    let ix = IDX.get(pk); if (ix) return ix;
    const D = pk.dict, C = pk.c, n = C.date.length, nd = D.date.length;
    const off = new Int32Array(nd + 1), rows = new Int32Array(n), map = new Map();
    for (let i = 0; i < n; i++) off[C.date[i] + 1]++;
    for (let d = 0; d < nd; d++) off[d + 1] += off[d];
    const cur = off.slice(0, nd);
    for (let i = 0; i < n; i++) rows[cur[C.date[i]]++] = i;
    D.date.forEach((s, i) => map.set(String(s).slice(0, 10), i));
    ix = { off, rows, map, tg: Object.keys(pk.m || {}).find(k => /plan|target|tgt/i.test(k)) || null };
    IDX.set(pk, ix); return ix;
  }
  function buildProd(pk, key) {                            // → { rows:[{n,cs[4],tot,tg}], cs[4], tot, tg } | null
    if (!pk || !pk.c || !pk.dict || !pk.m || !pk.c.date || !pk.dict.date) return null;
    const ix = index(pk), di = ix.map.get(key); if (di === undefined) return null;
    const D = pk.dict, C = pk.c, G = pk.m.goodproduction, TG = ix.tg ? pk.m[ix.tg] : null;
    if (!G) return null;
    const catName = D.productcategory || [], catCol = catName.map(n => CATS.findIndex(c => c[1].test(String(n))));
    const bays = new Map();
    for (let q = ix.off[di]; q < ix.off[di + 1]; q++) {
      const i = ix.rows[q], bi = C.bayname ? C.bayname[i] : 0, ci = C.productcategory ? C.productcategory[i] : -1;
      let b = bays.get(bi); if (!b) bays.set(bi, b = { n: D.bayname ? D.bayname[bi] : "", cs: CATS.map(() => 0), tot: 0, tg: 0 });
      const g = +G[i] || 0; b.tot += g; b.tg += TG ? (+TG[i] || 0) : 0;
      if (ci >= 0 && catCol[ci] >= 0) b.cs[catCol[ci]] += g;
    }
    const rows = [...bays.values()].filter(b => b.tot > 0 || b.tg > 0).sort((a, b) => nat(a.n, b.n));
    if (!rows.length) return null;                         // ডেটা নেই → কিছুই দেখাবে না
    const T = { rows, cs: CATS.map(() => 0), tot: 0, tg: 0 };
    rows.forEach(b => { b.cs.forEach((v, k) => T.cs[k] += v); T.tot += b.tot; T.tg += b.tg });
    return T;
  }

  /* ---------- UI ---------- */
  function css() {
    if (document.getElementById("ctp-css")) return;
    const s = document.createElement("style"); s.id = "ctp-css";
    s.textContent = `.ctp{position:fixed;z-index:9990;display:none;width:max-content;min-width:270px;max-width:min(680px,calc(100vw - 16px));color:#eaf1ff;border:1px solid #2a5bc4;border-radius:16px;background:linear-gradient(160deg,#0b2a66,#06173f 60%,#051234);box-shadow:0 0 0 1px rgba(80,140,255,.18),0 16px 44px rgba(2,8,28,.6),0 0 26px rgba(40,110,255,.25);font-family:Inter,system-ui,sans-serif;font-size:12.5px}
.ctp-ar{position:absolute;width:12px;height:12px;background:#0b2a66;transform:rotate(45deg);left:20px;top:-7px;border-radius:2px;border-left:1px solid #2a5bc4;border-top:1px solid #2a5bc4;z-index:0}
.ctp.up .ctp-ar{top:auto;bottom:-7px;background:#051234;border:0;border-right:1px solid #2a5bc4;border-bottom:1px solid #2a5bc4}
.ctp-in{position:relative;z-index:1;border-radius:16px;overflow:hidden}
.ctp-h{display:flex;align-items:center;gap:10px;padding:10px 10px 10px 14px;border-bottom:1px solid rgba(80,140,255,.28)}
.ctp-d{display:flex;align-items:center;gap:9px;flex:1;min-width:0}.ctp-d b{font-size:26px;font-weight:800;line-height:1;color:#fff}
.ctp-d span{display:block;font-weight:700;font-size:12.5px;line-height:1.2;color:#dbe7ff}.ctp-d small{display:block;font-weight:600;color:#8fb0ee;font-size:11px}
.ctp-st{font-style:normal;font-weight:700;font-size:10.5px;padding:3px 10px;border-radius:99px;background:var(--c);color:#fff;white-space:nowrap}
.ctp-x{all:unset;cursor:pointer;width:22px;height:22px;border-radius:7px;background:rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:800;line-height:1;color:#cfe0ff}
.ctp-x:hover{background:rgba(255,255,255,.24)}
.ctp-hol{display:flex;align-items:center;gap:10px;padding:8px 14px;background:rgba(14,165,233,.14);border-bottom:1px solid rgba(80,140,255,.28)}
.ctp-hol i{width:9px;height:9px;border-radius:50%;background:#38bdf8;box-shadow:0 0 8px #38bdf8;flex:none}.ctp-hol b{font-size:13px;font-weight:800;color:#e0f2ff}
.ctp-hol small{display:block;font-size:10.5px;font-weight:600;color:#8fc8ee}
.ctp-sc{overflow-x:auto}
.ctp table{width:100%;border-collapse:collapse}
.ctp th{font-weight:700;font-size:12px;padding:9px 10px;text-align:center;white-space:nowrap;color:#f2f6ff;border-right:1px solid rgba(80,140,255,.22);border-bottom:1px solid rgba(80,140,255,.3)}
.ctp td{padding:7px 10px;text-align:center;white-space:nowrap;font-weight:600;color:#f2f6ff;border-right:1px solid rgba(80,140,255,.16);border-bottom:1px solid rgba(80,140,255,.16)}
.ctp th:last-child,.ctp td:last-child{border-right:0}
.ctp th:first-child,.ctp td:first-child{text-align:left}
.ctp td.bn{font-weight:800;letter-spacing:.02em}.ctp td.bn div{display:flex;align-items:center;gap:9px}
.ctp td.bn i{width:14px;height:14px;border-radius:50%;flex:none;background:var(--c);box-shadow:0 0 8px var(--c)}
.ctp td.z{color:#9fb4dc;font-weight:500}
.ctp td.ac{font-weight:800;color:#7dff4f;text-shadow:0 0 9px rgba(110,255,70,.55)}
.ctp tbody tr:hover td{background:rgba(80,140,255,.1)}
.ctp tr.tt td{background:linear-gradient(90deg,#0f4fb8,#1566d8);color:#fff;font-weight:800;border-bottom:0;border-top:1px solid rgba(160,200,255,.4)}
.ctp tr.tt td.bn{font-size:13px}.ctp tr.tt td.bn div{gap:8px}.ctp tr.tt td.ac{color:#caffb2}
.ctp-ms{padding:12px 14px;color:#9fb4dc;font-weight:600;font-size:12px}
.yc-dg>.ctp-on{outline:2px solid #fff;outline-offset:-2px;position:relative;z-index:1}`;
    document.head.appendChild(s);
  }
  let TIP = null, ANC = null, TOK = 0, OBS = null; const diag = { pk: null };
  function tip() {
    if (TIP) return TIP; css();
    TIP = document.createElement("div"); TIP.className = "ctp"; document.body.appendChild(TIP);
    return TIP;
  }
  function close() {
    TOK++; if (TIP) TIP.style.display = "none";
    if (ANC) ANC.classList.remove("ctp-on"); ANC = null;
    if (OBS) { OBS.disconnect(); OBS = null }
  }
  function place() {
    if (!TIP || !ANC || !document.contains(ANC)) return close();
    const r = ANC.getBoundingClientRect(), w = TIP.offsetWidth, h = TIP.offsetHeight, vw = innerWidth, vh = innerHeight;
    let x = r.left + r.width / 2 - 26; x = Math.max(8, Math.min(x, vw - w - 8));
    const below = vh - r.bottom - 10, above = r.top - 10, up = below < h && above > below;
    let y = up ? r.top - h - 10 : r.bottom + 10; y = Math.max(8, Math.min(y, vh - h - 8));
    TIP.style.left = x + "px"; TIP.style.top = y + "px"; TIP.classList.toggle("up", up);
    const ar = TIP.querySelector(".ctp-ar"); if (ar) ar.style.left = Math.max(12, Math.min(r.left + r.width / 2 - x - 6, w - 24)) + "px";
  }
  function html(key, st, hol, prod, msg) {
    const [y, m, d] = key.split("-").map(Number), S = STATUS[st];
    const head = `<div class="ctp-h"><div class="ctp-d"><b>${d}</b><span>${MN3[m - 1]} ${y}<small>${DN[dow(key)]}</small></span></div>${S ? `<i class="ctp-st" style="--c:${S[1]}">${S[0]}</i>` : ""}<button class="ctp-x" type="button" aria-label="Close">\u00d7</button></div>`;
    const hl = hol ? `<div class="ctp-hol"><i></i><div><b>${esc(hol.name)}</b>${hol.type ? `<small>${esc(hol.type)}</small>` : ""}</div></div>` : "";
    let body = "";
    if (prod) {
      const cell = v => v > 0 ? `<td>${fx(v)}</td>` : `<td class="z">-</td>`;
      const pc = (a, t) => t > 0 ? `<td class="ac">${(a / t * 100).toFixed(1)}%</td>` : `<td class="z">-</td>`;
      const col = (n, i) => { const m = String(n).match(/(\d+)\s*$/); return BAYC[((m ? +m[1] : i + 1) - 1 + 600) % BAYC.length] };
      body = `<div class="ctp-sc"><table><thead><tr><th>${HEAD.bay}</th><th>${HEAD.tgt}</th>${CATS.map(c => `<th>${c[0]}</th>`).join("")}<th>${HEAD.tot}</th><th>${HEAD.pct}</th></tr></thead><tbody>`
        + prod.rows.map((r, i) => `<tr><td class="bn" style="--c:${col(r.n, i)}"><div><i></i>${esc(bayN(r.n).toUpperCase())}</div></td>${cell(r.tg)}${r.cs.map(cell).join("")}<td>${fx(r.tot)}</td>${pc(r.tot, r.tg)}</tr>`).join("")
        + `<tr class="tt"><td class="bn"><div><b style="font-size:17px;line-height:1">\u03a3</b>Total</div></td>${cell(prod.tg)}${prod.cs.map(cell).join("")}<td>${fx(prod.tot)}</td>${pc(prod.tot, prod.tg)}</tr></tbody></table></div>`;
    } else if (msg) body = `<div class="ctp-ms">${esc(msg)}</div>`;
    return `<div class="ctp-ar"></div><div class="ctp-in">${head}${hl}${body}</div>`;
  }

  async function show(cell, key) {
    const t = tip(), tok = ++TOK;
    if (ANC) ANC.classList.remove("ctp-on");
    ANC = cell; cell.classList.add("ctp-on");
    const st = (window.CAL_DAYS || {})[key] || "";
    t.innerHTML = html(key, st, null, null, "Loading" + String.fromCharCode(8230)); t.style.display = "block"; place();
    if (!OBS) { const host = document.getElementById("pgc") || document.body; OBS = new MutationObserver(() => { if (ANC && !document.contains(ANC)) close() }); OBS.observe(host, { childList: true, subtree: true }) }
    let hol = null, prod = null, fail = false;
    try {
      const c = await getCtx(), mode = ERP.mode;
      const [hp, sp] = await Promise.all([
        c.plan ? getPack(c.plan.id, "plan_cal").catch(e => { console.error(e); return null }) : null,
        c.shop ? getPack(c.shop.id, "shopfloor").catch(e => { console.error(e); fail = true; return null }) : null]);
      if (mode !== ERP.mode) return close();               // mode বদলে গেলে পুরোনো mode-এর ডেটা দেখাবে না
      diag.pk = sp; hol = holOf(hp, key); prod = buildProd(sp, key);
    } catch (e) { console.error(e); fail = true }
    if (!prod) {                                           // কেন দেখাল না — Browser Console (F12) এ দেখা যাবে
      try {
        const c = CTX && CTX.mode === ERP.mode ? await CTX.p : {}, ds = diag.pk && diag.pk.dict && diag.pk.dict.date;
        console.info("[CalTip] no production for " + key + " → " + (!c.shop ? "Production-Shopfloor sub-module not found / no permission in " + ERP.mode + " mode"
          : fail ? "Shopfloor pack failed to load" : !diag.pk ? "Shopfloor pack is empty (no upload in " + ERP.mode + " mode)"
            : "date not in sheet (sheet has " + (ds ? ds.length : 0) + " dates: " + (ds && ds.length ? [...ds].map(x => String(x).slice(0, 10)).sort()[0] + " → " + [...ds].map(x => String(x).slice(0, 10)).sort().pop() : "-") + ")"));
      } catch (e) { }
    }
    if (tok !== TOK) return;                               // আর কোনো date click হয়ে গেছে
    const st2 = (window.CAL_DAYS || {})[key] || "";
    t.innerHTML = html(key, st2, hol, prod, fail ? "Production data unavailable" : (!hol && !prod ? "No production data for this date" : ""));
    place();
  }

  document.addEventListener("click", e => { try { onClick(e) } catch (x) { console.error("[CalTip]", x) } });
  function onClick(e) {
    const tg = e.target && e.target.closest ? e.target : null; if (!tg) return;
    if (tg.closest(".ctp-x")) return close();
    if (tg.closest(".ctp")) return;                        // tooltip-এর ভেতরে click → থাকবে
    const cell = tg.closest("#pgc .yc-dg > span");
    if (!cell || cell.classList.contains("w") || !/^\d{1,2}$/.test(cell.textContent.trim())) return close();
    if (cell === ANC) return close();                      // একই date-এ আবার click → বন্ধ
    const mo = cell.closest(".yc-mo"), sel = document.getElementById("cy");
    if (!mo || !sel) return close();
    const mi = [...mo.parentNode.children].indexOf(mo), y = +sel.value, d = +cell.textContent.trim();
    if (!(mi >= 0 && mi < 12 && y > 1900)) return close();
    show(cell, y + "-" + pad(mi + 1) + "-" + pad(d)).catch(x => console.error("[CalTip]", x));
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape") close() });
  addEventListener("resize", () => { if (ANC) place() });
  addEventListener("scroll", () => { if (ANC) place() }, true);

  console.info("[CalTip] loaded");
  window.CalTip = { close, _t: { buildProd, holOf, html } };
})();