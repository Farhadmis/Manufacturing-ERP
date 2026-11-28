/* ===== plan_calendar.js · Phase 1 — Annual Planning Calendar & Holiday Setup =====
   Load AFTER erp.js and the XLSX library.  Usage (planning page):
     await PlanCal.init({ PS, ME, DAYS: CAL_DAYS, onChange: renderCal });   PlanCal.openSetup();

   DUAL-MODE RULE (Office ⇄ Audit = two completely independent environments)
   • Every read goes through ERP.packed()  → path = ERP.spath(...)  (Audit = "a_" prefix, own IndexedDB key).
   • Every write goes through ERP.spath()  → Office upload can never touch "a_" files and vice-versa.
   • Nothing is kept in localStorage / sessionStorage by this module; in-memory state is reset on mode change.
   • Before EVERY write the active mode is re-read from the DB; if it differs from the mode this page loaded
     with (admin switched in another tab) the write is refused and the page reloads. */
(function () {
  const F = { cal: "plan_cal", mnt: "plan_mnt", chg: "plan_chg", shf: "plan_shift" };   // separate stores (never mixed)
  const HT = ["Weekly Off", "Government Holiday", "Festival Holiday", "Factory Holiday"];
  const H = {
    cal: ["Date", "Day", "Week No.", "Month", "Weekly Off?", "Holiday Name", "Holiday Type", "Remarks", "Work Status"],
    mnt: ["Machine No", "Date From", "Date To", "Maintenance Type ", "Shift", "Shift Hrs", "Remarks"],
    chg: ["Date", "Shift", "Shift Hrs", "Machine No", "Tool No", "ART", "From Model", "To Model", " Duration(min)", "Remarks"]
  };
  const SHEET = { cal: "Calendar Master", mnt: "Maintenance", chg: "Changeover" };
  /* Shift definition — Morning 06:00–18:00, Night 18:00–06:00 (next day). Admin can change times & hrs (stored in "plan_shift"). */
  const SHIFT_DEF = [{ name: "Morning", start: "06:00", end: "18:00", hrs: 12 }, { name: "Night", start: "18:00", end: "06:00", hrs: 12 }];
  const DN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const nk = s => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const pad = n => String(n).padStart(2, "0");
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const iso = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);
  const parts = k => k.split("-").map(Number);
  const dow = k => { const [y, m, d] = parts(k); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  function isoWeek(k) {
    const [y, m, d] = parts(k), t = new Date(Date.UTC(y, m - 1, d)), n = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - n); const y0 = Date.UTC(t.getUTCFullYear(), 0, 1);
    return Math.ceil(((t - y0) / 864e5 + 1) / 7);
  }
  function validIso(y, m, d) { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; }
  const MON3 = MN.map(x => x.slice(0, 3).toLowerCase());
  function parseDate(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date) return isNaN(v) ? null : iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
    if (typeof v === "number") { if (v < 20000 || v > 80000) return null; const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
    const s = String(v).trim(); let m;
    if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) return validIso(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null;
    if ((m = s.match(/^(\d{1,2})[-\/. ]([A-Za-z]{3,9}|\d{1,2})[-\/. ,]+(\d{4})(?:[\sT,]+\d{1,2}:\d{2}.*)?$/))) {
      const mo = /\d/.test(m[2]) ? +m[2] : MON3.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
      return mo && validIso(+m[3], mo, +m[1]) ? iso(+m[3], mo, +m[1]) : null;
    }
    return null;
  }
  function parseTime(v) {                                 // time part of a "Date & Time" cell → "HH:MM" ("" = no time given)
    if (v == null || v === "") return "";
    if (v instanceof Date) { if (isNaN(v)) return ""; const h = v.getHours(), mi = v.getMinutes(); return h === 0 && mi === 0 ? "" : pad(h) + ":" + pad(mi); }
    if (typeof v === "number") { const f = v - Math.floor(v); if (f < 1e-6 || f > 1 - 1e-6) return ""; const m = Math.round(f * 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
    const m = String(v).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/); if (!m) return "";
    let h = +m[1]; const mi = +m[2]; if (m[3]) { const pm = /p/i.test(m[3]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    return h > 23 || mi > 59 ? "" : pad(h) + ":" + pad(mi);
  }
  const dtAdd = (str, min) => { const t = new Date(str); t.setMinutes(t.getMinutes() + Math.round(min || 0)); return t.getFullYear() + "-" + pad(t.getMonth() + 1) + "-" + pad(t.getDate()) + "T" + pad(t.getHours()) + ":" + pad(t.getMinutes()); };
  const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  /* one changeover row → its real window. from = Date & Time (blank time = shift start); lost = Duration(min), blank = full Shift Hrs; to = from + lost */
  function chgWin(r) {
    const w = shiftWindow(r.date, r.shift); if (!w) return null;
    const from = r.time ? r.date + "T" + r.time : w.from, lost = +r.dur > 0 ? +r.dur : (+r.hrs > 0 ? +r.hrs * 60 : 0);
    return { from, to: dtAdd(from, lost), lost };
  }
  const serial = k => { const [y, m, d] = parts(k); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5; };
  const status = r => r.name ? "Holiday" : r.off ? "Weekly Off" : "Working Day";

  /* ---------- state ---------- */
  let X = null, PS = null, ME = null, CAN_EDIT = false, DAYS = null, onChange = () => { }, LOADED_MODE = null;
  let D = { cal: [], mnt: [], chg: [], shf: JSON.parse(JSON.stringify(SHIFT_DEF)), meta: {} };
  const shifts = () => (D.shf && D.shf.length ? D.shf : SHIFT_DEF);
  const shiftBy = v => { const k = nk(v); return shifts().find(x => nk(x.name) === k || nk(x.name) + "shift" === k) || null; };
  const addDays = (k, n) => { const [y, m, d] = parts(k), t = new Date(Date.UTC(y, m - 1, d + n)); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
  const overnight = x => x.end <= x.start;
  const BOTH = ["both", "all", "bothshifts", "allshifts", "fullday", "allday"];
  const isBoth = v => { const k = nk(v); return !k || BOTH.includes(k) };      // blank / Both / All = whole day (both shifts)
  /* Night shift belongs to the date it STARTS on (Night of 10-Mar = 10-Mar 18:00 → 11-Mar 06:00) */
  function shiftWindow(date, name) {
    const x = shiftBy(name); if (!x) return null;
    return { from: date + "T" + x.start, to: (overnight(x) ? addDays(date, 1) : date) + "T" + x.end, hrs: +x.hrs };
  }
  const isAdmin = () => !!ME && ME.role === "admin";
  const canSee = () => isAdmin() || CAN_EDIT;   /* ব্যাখ্যার box: শুধু Admin + edit permission পাওয়া user */
  const modeName = () => (LOADED_MODE || ERP.mode) === "audit" ? "AUDIT" : "OFFICE";

  function rebuild() {                                     // sheet → calendar colours (holiday/weekly-off = hol, else prod)
    Object.keys(DAYS).forEach(k => delete DAYS[k]);
    D.cal.forEach(r => { DAYS[r.date] = (r.name || r.off) ? "hol" : "prod"; });
    D.chg.forEach(r => { if (DAYS[r.date] === "prod") DAYS[r.date] = "chg"; });
    /* Scheduler feed: window.CAL_CHG = { <machine key>: [ {date, shift, from, to, hrs, machine, tool, art, fromModel, toModel, dur, remarks} ] }
       machine key = lower-case letters/digits only ("B1-01" → "b101"); from/to = shift window (Night ends next day) */
    const C = {};
    D.chg.forEach(r => { const w = chgWin(r); if (!w) return; const k = nk(r.machine);
      (C[k] || (C[k] = [])).push({ date: r.date, time: r.time || "", shift: r.shift, from: w.from, to: w.to, lost: w.lost, hrs: r.hrs, machine: r.machine, tool: r.tool, art: r.art, fromModel: r.from, toModel: r.to, dur: r.dur, remarks: r.remarks }); });
    Object.keys(C).forEach(k => C[k].sort((x, y) => x.from < y.from ? -1 : x.from > y.from ? 1 : 0));   // oldest → newest (scheduler builds the 2.1 / 2.2 / 2.3 ladder from this)
    window.CAL_CHG = C;
    /* Maintenance feeds for the scheduler:
       window.CAL_MAINT   = { <machine key>: { "yyyy-mm-dd": type } }   whole-day stops (Shift = Both / blank)
       window.CAL_MNT_WIN = { <machine key>: [ {date, shift, from, to, hrs, type, remarks, machine, m:true} ] }   single-shift stops (hrs from shift start) */
    const MF = {}, MW = {}, md = new Set();
    D.mnt.forEach(r => {
      const k = nk(r.machine), sh = isBoth(r.shift) ? null : shiftBy(r.shift);
      for (let d = r.from, n = 0; d <= r.to && n < 3700; d = addDays(d, 1), n++) {
        md.add(d);
        if (!sh) (MF[k] || (MF[k] = {}))[d] = r.type || "Maintenance";
        else { const w = shiftWindow(d, sh.name); if (w) (MW[k] || (MW[k] = [])).push({ date: d, shift: sh.name, from: w.from, to: w.to, hrs: +r.hrs > 0 ? +r.hrs : +sh.hrs, type: r.type, remarks: r.remarks, machine: r.machine, m: true }); }
      }
    });
    md.forEach(d => { if (DAYS[d] === "prod" || DAYS[d] === "chg") DAYS[d] = "mnt"; });   // maintenance day (red); Holiday keeps its blue
    window.CAL_MAINT = MF; window.CAL_MNT_WIN = MW;   // changeover day (orange) — only on working days
    const yrs = new Set(D.cal.map(r => r.date.slice(0, 4)));
    yrs.forEach(y => { for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) if (validIso(+y, m, d)) { const k = iso(+y, m, d); if (!DAYS[k]) DAYS[k] = "unp"; } });
  }
  async function freshMode() {
    const { data } = await ERP.sb.from("app_settings").select("value").eq("key", "mode").maybeSingle();
    return data && data.value && data.value.active === "audit" ? "audit" : "office";
  }
  async function loadAll() {
    const g = async f => { try { return (await ERP.packed(PS.id, f)) || null } catch (e) { console.error(e); return null } };
    const [c, m, h, sf] = await Promise.all([g(F.cal), g(F.mnt), g(F.chg), g(F.shf)]);
    D = { cal: (c && c.rows) || [], mnt: (m && m.rows) || [], chg: (h && h.rows) || [], shf: sf && sf.rows && sf.rows.length === 2 ? sf.rows : JSON.parse(JSON.stringify(SHIFT_DEF)), meta: { cal: c, mnt: m, chg: h, shf: sf } };
    D.cal.sort((a, b) => a.date < b.date ? -1 : 1);
    rebuild();
  }
  const gz = async o => await new Response(new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
  async function save(kinds, file) {                       // kinds ⊂ cal|mnt|chg ; writes ONLY under the active mode's path
    if (!isAdmin()) throw new Error("Admin only");
    const now = await freshMode();
    if (now !== LOADED_MODE) { setTimeout(() => location.reload(), 1200); throw new Error("Mode was switched in another tab — page will reload. Nothing was saved."); }
    const st = ERP.sb.storage.from("erp-data");
    for (const k of kinds) {
      const v = Date.now(), obj = { v, at: new Date().toISOString(), file: file || "holiday-setup", rows: D[k] };
      const base = PS.id + "/" + F[k];
      let r = await st.upload(ERP.spath(base + ".json.gz"), await gz(obj), { upsert: true, contentType: "application/gzip", cacheControl: "0" }); if (r.error) throw r.error;
      r = await st.upload(ERP.spath(base + "_meta.json"), new Blob([JSON.stringify({ v, n: obj.rows.length, at: obj.at, file: obj.file })], { type: "application/json" }), { upsert: true, contentType: "application/json", cacheControl: "0" }); if (r.error) throw r.error;
      await ERP._put("packed:" + ERP.spath(base), obj);    // refresh this mode's own cache only
    }
  }

  /* ---------- Excel: parse + validate ---------- */
  function readSheet(wb, key, E) {
    const name = wb.SheetNames.find(n => nk(n) === nk(SHEET[key]));
    if (!name) { E.push({ s: SHEET[key], r: "-", m: "Sheet not found (expected name: “" + SHEET[key] + "”)" }); return null; }
    const a = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" });
    const hd = (a[0] || []).map(nk), idx = {};
    H[key].forEach((h, i) => { const p = hd.indexOf(nk(h)); if (p < 0) E.push({ s: SHEET[key], r: 1, m: "Missing column “" + h.trim() + "”" }); idx[i] = p; });
    if (E.some(e => e.s === SHEET[key] && e.r === 1)) return null;
    return a.slice(1).map((row, i) => ({ n: i + 2, v: H[key].map((_, c) => row[idx[c]]) })).filter(x => x.v.some(c => String(c).trim() !== ""));
  }
  function parseWorkbook(wb) {
    const E = [], W = [], out = { cal: [], mnt: [], chg: [] };
    const cs = readSheet(wb, "cal", E), ms = readSheet(wb, "mnt", E), hs = readSheet(wb, "chg", E);
    if (cs) {
      const seen = new Map();
      cs.forEach(({ n, v }) => {
        const date = parseDate(v[0]); if (!date) return E.push({ s: SHEET.cal, r: n, m: "Invalid Date “" + v[0] + "” (use yyyy-mm-dd or dd-Mon-yyyy)" });
        if (seen.has(date)) return E.push({ s: SHEET.cal, r: n, m: "Duplicate date " + date + " (first at row " + seen.get(date) + ")" });
        seen.set(date, n);
        const wo = nk(v[4]); if (wo !== "yes" && wo !== "no") return E.push({ s: SHEET.cal, r: n, m: "Weekly Off? must be Yes or No" });
        const name = String(v[5]).trim(), type = String(v[6]).trim(), rem = String(v[7]).trim();
        if (name && !type) return E.push({ s: SHEET.cal, r: n, m: "Holiday Type required when Holiday Name is given" });
        if (type && !name) return E.push({ s: SHEET.cal, r: n, m: "Conflict: Holiday Type “" + type + "” without Holiday Name" });
        if (type && !HT.some(t => nk(t) === nk(type))) return E.push({ s: SHEET.cal, r: n, m: "Unknown Holiday Type “" + type + "” (allowed: " + HT.join(", ") + ")" });
        if (String(v[1]).trim() && nk(v[1]) !== nk(DN[dow(date)])) W.push({ s: SHEET.cal, r: n, m: "Day “" + v[1] + "” does not match " + date + " (" + DN[dow(date)] + ") — recalculated" });
        out.cal.push({ date, off: wo === "yes", name, type: type ? HT.find(t => nk(t) === nk(type)) : "", remarks: rem });
      });
      const yrs = [...new Set(out.cal.map(r => r.date.slice(0, 4)))];
      yrs.forEach(y => {
        const need = []; for (let m = 1; m <= 12; m++) for (let d = 1; d <= 31; d++) if (validIso(+y, m, d) && !seen.has(iso(+y, m, d))) need.push(iso(+y, m, d));
        if (need.length) E.push({ s: SHEET.cal, r: "-", m: y + ": " + need.length + " day(s) missing — full 01 Jan – 31 Dec required (first: " + need.slice(0, 3).join(", ") + ")" });
      });
      if (!out.cal.length && !E.some(e => e.s === SHEET.cal)) E.push({ s: SHEET.cal, r: "-", m: "No data rows" });
    }
    if (ms) ms.forEach(({ n, v }) => {
      const a = parseDate(v[1]), b = parseDate(v[2]);
      if (!String(v[0]).trim()) return E.push({ s: SHEET.mnt, r: n, m: "Machine No required" });
      if (!a || !b) return E.push({ s: SHEET.mnt, r: n, m: "Invalid Date From / Date To" });
      if (b < a) return E.push({ s: SHEET.mnt, r: n, m: "Date To is before Date From" });
      const both = isBoth(v[4]), sh = both ? null : shiftBy(v[4]);
      if (!both && !sh) return E.push({ s: SHEET.mnt, r: n, m: "Unknown Shift “" + v[4] + "” (allowed: " + shifts().map(x => x.name).join(", ") + ", Both)" });
      let hrs = v[5];
      if (hrs === "" || hrs == null) hrs = sh ? +sh.hrs : ""; else { hrs = Number(hrs); if (!(hrs > 0 && hrs <= 24)) return E.push({ s: SHEET.mnt, r: n, m: "Shift Hrs must be a number between 0 and 24" }); }
      out.mnt.push({ machine: String(v[0]).trim(), from: a, to: b, type: String(v[3]).trim(), shift: sh ? sh.name : "Both", hrs, remarks: String(v[6]).trim() });
    });
    if (hs) hs.forEach(({ n, v }) => {
      const d = parseDate(v[0]);
      if (!d) return E.push({ s: SHEET.chg, r: n, m: "Invalid Date “" + v[0] + "” (use yyyy-mm-dd hh:mm or dd-Mon-yyyy hh:mm)" });
      const sh = shiftBy(v[1]);
      if (!sh) return E.push({ s: SHEET.chg, r: n, m: "Unknown Shift “" + v[1] + "” (allowed: " + shifts().map(x => x.name).join(", ") + ")" });
      if (!String(v[3]).trim()) return E.push({ s: SHEET.chg, r: n, m: "Machine No required" });
      let hrs = v[2];
      if (hrs === "" || hrs == null) hrs = +sh.hrs;                                  // blank → shift's standard hrs
      else { hrs = Number(hrs); if (!(hrs > 0 && hrs <= 24)) return E.push({ s: SHEET.chg, r: n, m: "Shift Hrs must be a number between 0 and 24" }); }
      const tm = parseTime(v[0]);
      if (tm) { const t = toMin(tm), a = toMin(sh.start), b = toMin(sh.end), inside = a < b ? t >= a && t < b : t >= a || t < b;
        if (!inside) W.push({ s: SHEET.chg, r: n, m: "Time " + tm + " is outside " + sh.name + " shift (" + sh.start + "–" + sh.end + ")" }); }
      out.chg.push({ date: d, time: tm, shift: sh.name, hrs, machine: String(v[3]).trim(), tool: v[4], art: v[5], from: String(v[6]).trim(), to: String(v[7]).trim(), dur: v[8], remarks: String(v[9]).trim() });
    });
    return { E, W, out };
  }

  /* ---------- Excel: export (same 3 sheets / headers / formats as the template) ---------- */
  function download() {
    const wb = X.utils.book_new(), dfmt = "dd-mmm-yyyy";
    const mk = (hdr, rows, dateCols, wid) => {
      const ws = X.utils.aoa_to_sheet([hdr, ...rows]);
      rows.forEach((r, i) => dateCols.forEach(c => { const cell = ws[X.utils.encode_cell({ r: i + 1, c })]; if (cell && typeof cell.v === "number") { cell.t = "n"; cell.z = dfmt; } }));
      ws["!cols"] = wid.map(w => ({ wch: w })); return ws;
    };
    const cal = D.cal.map(r => [serial(r.date), DN[dow(r.date)], isoWeek(r.date), MN[+r.date.slice(5, 7) - 1], r.off ? "Yes" : "No", r.name, r.type, r.remarks, status(r)]);
    const mnt = D.mnt.map(r => [r.machine, serial(r.from), serial(r.to), r.type, r.shift, r.hrs, r.remarks]);
    const chg = D.chg.map(r => [serial(r.date) + (r.time ? toMin(r.time) / 1440 : 0), r.shift, r.hrs, r.machine, r.tool, r.art, r.from, r.to, r.dur, r.remarks]);
    X.utils.book_append_sheet(wb, mk(H.cal, cal, [0], [13, 12, 10, 12, 12, 26, 20, 28, 14]), SHEET.cal);
    X.utils.book_append_sheet(wb, mk(H.mnt, mnt, [1, 2], [12, 13, 13, 18, 10, 10, 28]), SHEET.mnt);
    const wsC = mk(H.chg, chg, [0], [18, 10, 10, 12, 10, 8, 14, 14, 14, 28]);
    D.chg.forEach((r, i) => { const c = wsC[X.utils.encode_cell({ r: i + 1, c: 0 })]; if (c && r.time) c.z = "dd-mmm-yyyy hh:mm"; });
    X.utils.book_append_sheet(wb, wsC, SHEET.chg);
    X.writeFile(wb, "Calendar_Changeover_Maintenance_Master_" + modeName() + ".xlsx");
  }

  /* ---------- UI ---------- */
  function css() {
    if (document.getElementById("pcm-css")) return;
    const s = document.createElement("style"); s.id = "pcm-css";
    s.textContent = `.pcm-bd{position:fixed;inset:0;background:rgba(3,10,28,.72);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,system-ui,sans-serif}
.pcm{background:#0b1b44;color:#e8efff;border:1px solid #2a4a9a;border-radius:16px;width:min(1100px,100%);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.5)}
.pcm.sm{width:min(560px,100%)}.pcm-h{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid #1f3a7a}.pcm-h b{font-size:17px;flex:1}
.pcm-mode{font-size:11px;font-weight:800;letter-spacing:.08em;padding:3px 10px;border-radius:99px;background:#1f9d55;color:#fff}.pcm-mode.audit{background:#d97706}
.pcm-b{padding:14px 18px;overflow:auto}.pcm-f{display:flex;gap:8px;justify-content:flex-end;padding:12px 18px;border-top:1px solid #1f3a7a}
.pcm input,.pcm select{background:#10285f;color:#fff;border:1px solid #2d4e9e;border-radius:8px;padding:7px 10px;font-size:13px}
.pcm button{background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:8px 14px;font-weight:600;font-size:13px;cursor:pointer}
.pcm button.g{background:#334e8f}.pcm button.r{background:#b91c1c}.pcm button.o{background:#16a34a}.pcm button.s{padding:4px 9px;font-size:12px}.pcm button[disabled]{opacity:.4;cursor:not-allowed}
.pcm-tb{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;align-items:center}.pcm-tb .sp{flex:1}
.pcm table{width:100%;border-collapse:collapse;font-size:13px}.pcm th,.pcm td{padding:7px 9px;border-bottom:1px solid #1a336f;text-align:left;white-space:nowrap}
.pcm th{position:sticky;top:0;background:#12307a;font-size:12px}.pcm td.w{white-space:normal}
.pcm .st{padding:2px 9px;border-radius:99px;font-size:11px;font-weight:700}.st.H{background:#2563eb}.st.W{background:#6d28d9}.st.K{background:#166534}
.pcm label{display:block;font-size:12px;margin:10px 0 4px;color:#a9bde8}.pcm .fl input,.pcm .fl select{width:100%;box-sizing:border-box}
.pcm .er{color:#fecaca}.pcm .wn{color:#fde68a}.pcm .box{background:#10285f;border-radius:10px;padding:10px 12px;margin:8px 0;font-size:13px}`;
    document.head.appendChild(s);
  }
  function modal(html, sm) {
    css(); const bd = document.createElement("div"); bd.className = "pcm-bd";
    bd.innerHTML = `<div class="pcm${sm ? " sm" : ""}">${html}</div>`; document.body.appendChild(bd);
    bd.close = () => bd.remove(); return bd;
  }
  const badge = () => (css(), "");
  const toast = t => { const e = document.createElement("div"); e.className = "yc-toast"; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 2200); };

  function form(title, r, lockDate, onOk) {
    const bd = modal(`<div class="pcm-h"><b>${title}</b>${badge()}</div><div class="pcm-b fl">
      <label>Date</label><input type="date" id="f-d" value="${r.date || ""}" ${lockDate ? "disabled" : ""}>
      <label>Holiday Name</label><input id="f-n" value="${esc(r.name || "")}">
      <label>Holiday Type</label><select id="f-t">${HT.map(t => `<option${t === r.type ? " selected" : ""}>${t}</option>`).join("")}</select>
      <label>Remarks</label><input id="f-r" value="${esc(r.remarks || "")}"><div id="f-e" class="er" style="margin-top:10px"></div></div>
      <div class="pcm-f"><button class="g" id="f-x">Cancel</button><button id="f-ok">Save</button></div>`, true);
    bd.querySelector("#f-x").onclick = bd.close;
    bd.querySelector("#f-ok").onclick = async () => {
      const v = { date: bd.querySelector("#f-d").value, name: bd.querySelector("#f-n").value.trim(), type: bd.querySelector("#f-t").value, remarks: bd.querySelector("#f-r").value.trim() };
      if (!v.date || !v.name) { bd.querySelector("#f-e").textContent = "Date and Holiday Name are required"; return }
      try { await onOk(v); bd.close() } catch (e) { bd.querySelector("#f-e").textContent = e.message || e }
    };
  }
  async function commit(mut, msg) {                        // mutate a COPY → save → swap (memory never diverges from storage)
    const keep = D.cal; D.cal = JSON.parse(JSON.stringify(keep));
    try { mut(); await save(["cal"]); } catch (e) { D.cal = keep; throw e }
    rebuild(); onChange(); if (msg) toast(msg);
  }
  const row = d => D.cal.find(r => r.date === d);

  function openSetup() {
    const yrs = [...new Set(D.cal.map(r => r.date.slice(0, 4)))].sort(), adm = isAdmin();
    const bd = modal(`<div class="pcm-h"><b>Holiday Setup</b>${badge()}<button class="g" id="x">✕</button></div><div class="pcm-b">
      <div class="pcm-tb">
        <select id="y">${yrs.map(y => `<option>${y}</option>`).join("") || "<option value=''>No calendar</option>"}</select>
        <input id="q" placeholder="Search name / date / remarks…" style="min-width:210px">
        <select id="m"><option value="">All months</option>${MN.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select>
        <select id="t"><option value="">All types</option>${HT.map(t => `<option>${t}</option>`).join("")}</select>
        <select id="s"><option value="H">Holidays</option><option value="W">Weekly Off</option><option value="K">Working Day</option><option value="">All days</option></select>
        <span class="sp"></span>
        ${adm ? `<button id="add" class="o">＋ Add Holiday</button><button id="up">⬆ Upload Excel</button>` : ""}
        <button id="dl" class="g">⬇ Download Excel</button><input type="file" id="fi" accept=".xlsx,.xls" hidden>
      </div><div id="tb"></div></div>`);
    const $q = s => bd.querySelector(s);
    function draw() {
      const y = $q("#y").value, q = $q("#q").value.toLowerCase(), m = $q("#m").value, t = $q("#t").value, s = $q("#s").value;
      const SM = { H: "Holiday", W: "Weekly Off", K: "Working Day" };
      const L = D.cal.filter(r => r.date.startsWith(y + "-") && (!m || +r.date.slice(5, 7) === +m) && (!t || r.type === t) && (!s || status(r) === SM[s]) &&
        (!q || (r.date + " " + r.name + " " + r.remarks + " " + r.type).toLowerCase().includes(q)));
      $q("#tb").innerHTML = D.cal.length ? `<div style="margin-bottom:6px;font-size:12px;color:#a9bde8">${L.length} record(s)</div><table><thead><tr><th>Date</th><th>Day</th><th>Holiday Name</th><th>Type</th><th>Status</th><th>Remarks</th>${adm ? "<th></th>" : ""}</tr></thead><tbody>${L.slice(0, 400).map(r => { const S = status(r); return `<tr><td>${r.date}</td><td>${DN[dow(r.date)]}</td><td class="w">${esc(r.name)}</td><td>${esc(r.type)}</td><td><span class="st ${S[0] === "H" ? "H" : S[0] === "W" && S !== "Working Day" ? "W" : "K"}">${S}</span></td><td class="w">${esc(r.remarks)}</td>${adm ? `<td>${r.name ? `<button class="s" data-a="e" data-d="${r.date}">Edit</button> <button class="s g" data-a="r" data-d="${r.date}">Reschedule</button> <button class="s r" data-a="x" data-d="${r.date}">Delete</button>` : `<button class="s o" data-a="n" data-d="${r.date}">Add</button>`}</td>` : ""}</tr>` }).join("")}</tbody></table>${L.length > 400 ? `<div class="wn" style="margin-top:6px">First 400 shown — refine the filter.</div>` : ""}` : `<div class="box">No calendar in ${modeName()} mode yet. ${adm ? "Click <b>Upload Excel</b> to create it from the Calendar Master sheet." : "Ask an Admin to upload the Calendar Master."}</div>`;
      $q("#tb").querySelectorAll("button[data-a]").forEach(b => b.onclick = () => act(b.dataset.a, b.dataset.d));
    }
    function act(a, d) {
      const r = row(d), refresh = () => { draw() };
      if (a === "n") return form("Add Holiday", { date: d }, true, async v => { await commit(() => { Object.assign(row(d), { name: v.name, type: v.type, remarks: v.remarks }) }, "Holiday added"); refresh() });
      if (a === "e") return form("Edit Holiday", r, true, async v => { await commit(() => { Object.assign(row(d), { name: v.name, type: v.type, remarks: v.remarks }) }, "Holiday updated"); refresh() });
      if (a === "x") { const c = modal(`<div class="pcm-h"><b>Delete holiday?</b></div><div class="pcm-b">${d} — <b>${esc(r.name)}</b><br><small>The date stays in the calendar as ${r.off ? "Weekly Off" : "a Working Day"}.</small></div><div class="pcm-f"><button class="g" id="n">Cancel</button><button class="r" id="y">Delete</button></div>`, true);
        c.querySelector("#n").onclick = c.close; c.querySelector("#y").onclick = async () => { try { await commit(() => { Object.assign(row(d), { name: "", type: "", remarks: "" }) }, "Holiday deleted"); c.close(); refresh() } catch (e) { toast(e.message) } }; return }
      if (a === "r") { const c = modal(`<div class="pcm-h"><b>Reschedule holiday</b></div><div class="pcm-b fl"><b>${esc(r.name)}</b> (${d})<label>New date</label><input type="date" id="nd" value="${d}"><div id="e" class="er" style="margin-top:8px"></div></div><div class="pcm-f"><button class="g" id="n">Cancel</button><button id="y">Move</button></div>`, true);
        c.querySelector("#n").onclick = c.close; c.querySelector("#y").onclick = async () => { const nd = c.querySelector("#nd").value, t = row(nd);
          if (!t) return c.querySelector("#e").textContent = "Target date is not in the loaded calendar";
          if (nd === d) return c.close(); if (t.name) return c.querySelector("#e").textContent = "Target date already has a holiday (" + t.name + ")";
          try { await commit(() => { const o = row(d), n = row(nd); Object.assign(n, { name: o.name, type: o.type, remarks: o.remarks }); Object.assign(o, { name: "", type: "", remarks: "" }) }, "Holiday rescheduled"); c.close(); refresh() } catch (e) { c.querySelector("#e").textContent = e.message } }; }
    }
    ["#y", "#m", "#t", "#s"].forEach(s => $q(s).onchange = draw); $q("#q").oninput = draw;
    $q("#x").onclick = bd.close; $q("#dl").onclick = () => D.cal.length || D.mnt.length || D.chg.length ? download() : toast("Nothing to download in " + modeName() + " mode");
    if (adm) {
      $q("#add").onclick = () => D.cal.length ? form("Add Holiday", {}, false, async v => { const r = row(v.date); if (!r) throw new Error("Date is outside the loaded calendar"); if (r.name) throw new Error("This date already has a holiday — use Edit"); await commit(() => { Object.assign(row(v.date), { name: v.name, type: v.type, remarks: v.remarks }) }, "Holiday added"); draw() }) : toast("Upload Calendar Master first");
      $q("#up").onclick = () => $q("#fi").click();
      $q("#fi").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (f) await upload(f, () => { bd.close(); openSetup() }) };
    }
    draw();
  }

  async function upload(file, done) {
    try {
      const wb = X.read(await file.arrayBuffer(), { type: "array" }), { E, W, out } = parseWorkbook(wb);
      const tbl = (L, c) => `<table><thead><tr><th>Sheet</th><th>Row</th><th>Message</th></tr></thead><tbody>${L.slice(0, 200).map(x => `<tr><td>${esc(x.s)}</td><td>${x.r}</td><td class="w ${c}">${esc(x.m)}</td></tr>`).join("")}</tbody></table>${L.length > 200 ? `<div class="wn">+${L.length - 200} more</div>` : ""}`;
      if (E.length) { const m = modal(`<div class="pcm-h"><b>Upload rejected — ${E.length} error(s)</b>${badge()}</div><div class="pcm-b">${tbl(E, "er")}${W.length ? "<h4>Warnings</h4>" + tbl(W, "wn") : ""}<div class="box">Nothing was changed. Fix the Excel file and upload again.</div></div><div class="pcm-f"><button id="c">Close</button></div>`); m.querySelector("#c").onclick = m.close; return }
      const ck = r => [r.date, r.time || "", nk(r.shift), nk(r.machine), nk(r.from), nk(r.to)].join("|"), have = new Set(D.chg.map(ck));
      const newChg = out.chg.filter(r => { const k = ck(r); if (have.has(k)) return false; have.add(k); return true; }), mergedChg = [...D.chg, ...newChg];
      const old = new Map(D.cal.map(r => [r.date, r])), nw = new Map(out.cal.map(r => [r.date, r]));
      let add = 0, chg = 0, del = 0;
      nw.forEach((r, k) => { const o = old.get(k); if (r.name && !(o && o.name)) add++; else if (o && o.name && r.name && (o.name !== r.name || o.type !== r.type)) chg++ });
      old.forEach((o, k) => { if (o.name && !(nw.get(k) && nw.get(k).name)) del++ });
      const m = modal(`<div class="pcm-h"><b>Confirm upload</b>${badge()}</div><div class="pcm-b">
        <div class="box">File: <b>${esc(file.name)}</b><br>Calendar Master: <b>${out.cal.length}</b> days · <b>${out.cal.filter(r => r.name).length}</b> holidays<br>Maintenance: <b>${out.mnt.length}</b> rows · Changeover: <b>${out.chg.length}</b> rows (<b>${newChg.length}</b> new)</div>
        <div class="box wn"><b>This will replace the existing ${modeName()} Calendar Master and Maintenance</b> (${D.cal.length} days, ${D.mnt.length} rows). <b>Changeover history is kept</b> — ${newChg.length} new row(s) are added to the existing ${D.chg.length}; old records are never dropped (only Admin can delete one from Changeover Setup).<br>Holidays vs current: +${add} new · ${chg} changed · −${del} removed.<br>${modeName() === "AUDIT" ? "Office mode data is not affected." : "Audit mode data is not affected."}</div>
        ${W.length ? "<h4>Warnings</h4>" + tbl(W, "wn") : ""}</div><div class="pcm-f"><button class="g" id="n">Cancel</button><button class="o" id="y">Replace &amp; Upload</button></div>`);
      m.querySelector("#n").onclick = m.close;
      m.querySelector("#y").onclick = async () => {
        const b = m.querySelector("#y"); b.disabled = true; b.textContent = "Uploading…";
        const keep = D; D = { ...D, cal: out.cal, mnt: out.mnt, chg: mergedChg };
        try { await save(["cal", "mnt", "chg"], file.name); rebuild(); onChange(); m.close(); toast("Calendar updated"); done && done() }
        catch (e) { D = keep; b.disabled = false; b.textContent = "Replace & Upload"; toast(e.message || e) }
      };
    } catch (e) { console.error(e); toast("Could not read Excel: " + (e.message || e)) }
  }


  /* ---------- Changeover module (Date + Shift only; no clock time) ---------- */
  const winTxt = x => x.start + " → " + x.end + (overnight(x) ? " (next day)" : "");

  function shiftForm(onDone) {                                // ADMIN ONLY — never even rendered for others
    if (!isAdmin()) return;
    const S = shifts();
    const bd = modal(`<div class="pcm-h"><b>Shift Time &amp; Hrs</b>${badge()}</div><div class="pcm-b fl">
      ${S.map((x, i) => `<div class="box"><b>${esc(x.name)} shift</b>
        <label>Start time</label><input type="time" id="s${i}a" value="${esc(x.start)}">
        <label>End time</label><input type="time" id="s${i}b" value="${esc(x.end)}">
        <label>Shift Hrs</label><input type="number" id="s${i}h" min="0.5" max="24" step="0.5" value="${+x.hrs}"></div>`).join("")}
      <div class="box">End time earlier than start time = shift ends next day (e.g. Night 18:00 → 06:00). Existing Changeover rows keep the hrs they were saved with.</div>
      <div id="f-e" class="er"></div></div>
      <div class="pcm-f"><button class="g" id="f-x">Cancel</button><button id="f-ok">Save</button></div>`, true);
    bd.querySelector("#f-x").onclick = bd.close;
    bd.querySelector("#f-ok").onclick = async () => {
      const q = i => bd.querySelector(i), er = t => (q("#f-e").textContent = t);
      const nx = S.map((x, i) => ({ name: x.name, start: q("#s" + i + "a").value, end: q("#s" + i + "b").value, hrs: Number(q("#s" + i + "h").value) }));
      for (const x of nx) {
        if (!/^\d{2}:\d{2}$/.test(x.start) || !/^\d{2}:\d{2}$/.test(x.end)) return er(x.name + ": Start and End time are required");
        if (x.start === x.end) return er(x.name + ": Start and End time cannot be the same");
        if (!(x.hrs > 0 && x.hrs <= 24)) return er(x.name + ": Shift Hrs must be between 0 and 24");
      }
      const keep = D.shf; D.shf = nx;
      try { await save(["shf"]); } catch (e) { D.shf = keep; return er(e.message || e) }
      rebuild(); onChange(); toast("Shift time updated"); bd.close(); onDone && onDone();
    };
  }

  async function commitK(k, mut, msg) {                    // mutate a COPY of one store → save → swap (admin only, enforced in save())
    const keep = D[k]; D[k] = JSON.parse(JSON.stringify(keep));
    try { mut(D[k]); await save([k]); } catch (e) { D[k] = keep; throw e }
    rebuild(); onChange(); if (msg) toast(msg);
  }
  function chgForm(onDone) {                               // ADMIN ONLY — append-only: adds one changeover, never edits old ones
    if (!isAdmin()) return;
    const bd = modal(`<div class="pcm-h"><b>Add Changeover</b>${badge()}</div><div class="pcm-b fl">
      <label>Machine No</label><input id="f-m">
      <label>Date</label><input type="date" id="f-d"><label>Time (blank = shift start)</label><input type="time" id="f-t">
      <label>Shift</label><select id="f-s">${shifts().map(x => `<option>${esc(x.name)}</option>`).join("")}</select>
      <label>From Model (running now)</label><input id="f-f"><label>To Model (new model)</label><input id="f-o">
      <label>Tool No</label><input id="f-tl"><label>ART</label><input id="f-a">
      <label>Duration (min) — blank = full shift hrs</label><input type="number" id="f-u" min="1" step="1">
      <label>Remarks</label><input id="f-r"><div id="f-e" class="er" style="margin-top:10px"></div></div>
      <div class="pcm-f"><button class="g" id="f-x">Cancel</button><button id="f-ok">Save</button></div>`, true);
    bd.querySelector("#f-x").onclick = bd.close;
    bd.querySelector("#f-ok").onclick = async () => {
      const q = i => bd.querySelector(i).value.trim(), er = t => (bd.querySelector("#f-e").textContent = t);
      const machine = q("#f-m"), date = q("#f-d"), time = q("#f-t"), sh = shiftBy(q("#f-s")), to = q("#f-o"), du = q("#f-u");
      if (!machine) return er("Machine No is required");
      if (!date) return er("Date is required");
      if (!to) return er("To Model is required");
      if (du !== "" && !(+du > 0)) return er("Duration must be a positive number of minutes");
      const row = { date, time, shift: sh.name, hrs: +sh.hrs, machine, tool: q("#f-tl"), art: q("#f-a"), from: q("#f-f"), to, dur: du === "" ? "" : +du, remarks: q("#f-r") };
      try { await commitK("chg", L => { L.push(row) }, "Changeover added"); bd.close(); onDone && onDone() } catch (e) { er(e.message || e) }
    };
  }

  function openChangeover() {
    const adm = isAdmin(), S = shifts();
    const yrs = [...new Set([...D.chg.map(r => r.date.slice(0, 4)), ...D.cal.map(r => r.date.slice(0, 4))])].sort();
    const cy = String(new Date().getFullYear()), y0 = yrs.includes(cy) ? cy : (yrs[0] || "");
    const bd = modal(`<div class="pcm-h"><b>Changeover Setup</b>${badge()}<button class="g" id="x">✕</button></div><div class="pcm-b">
      <div id="si"></div>
      <div class="pcm-tb">
        <select id="y">${yrs.map(y => `<option${y === y0 ? " selected" : ""}>${y}</option>`).join("") || "<option value=''>No data</option>"}</select>
        <select id="m"><option value="">All months</option>${MN.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select>
        <select id="sh"><option value="">All shifts</option>${S.map(x => `<option>${esc(x.name)}</option>`).join("")}</select>
        <input id="q" placeholder="Search machine / tool / ART / model…" style="min-width:230px">
        <span class="sp"></span>
        ${adm ? `<button id="sc" class="o">⏱ Shift Time &amp; Hrs</button><button id="add" class="o">＋ Add Changeover</button>` : ""}
        <button id="dl" class="g">⬇ Download Excel</button>
      </div><div id="tb"></div></div>`);
    const $q = s => bd.querySelector(s);
    function info() {
      $q("#si").innerHTML = `<div class="pcm-tb">${shifts().map(x => `<div class="box" style="flex:1;min-width:230px;margin:0"><b>${esc(x.name)} shift</b><br>${winTxt(x)} · <b>${+x.hrs} hrs</b></div>`).join("")}</div>
        ${canSee() ? `<div class="box" style="margin-top:0">প্রতিটি সারি = একটি মেশিনের একটি changeover: <b>Date &amp; Time</b>, <b>Shift</b>, From Model → To Model। Date ঘরে সময় না দিলে shift-এর শুরুর সময় ধরা হবে। Changeover-এর সময় শেষ না হওয়া পর্যন্ত মেশিন পুরনো মডেলে (2.1 সবুজ) চলে; নতুন মডেল তখন পর্যন্ত হলুদ (2.2) থাকে, তারপর সেটি 2.1 হয় আর পুরনোটি history-তে (2.2, 2.3 …) চলে যায়। পুরনো রেকর্ড রাখা হয় — শুধু Admin মুছতে পারে।</div>` : ""}`;
    }
    function draw() {
      const y = $q("#y").value, m = $q("#m").value, sh = $q("#sh").value, q = $q("#q").value.toLowerCase();
      const L = D.chg.map((r, i) => ({ r, i, w: chgWin(r) })).filter(({ r }) => r.date.startsWith(y + "-") && (!m || +r.date.slice(5, 7) === +m) && (!sh || nk(r.shift) === nk(sh)) &&
        (!q || [r.machine, r.tool, r.art, r.from, r.to, r.remarks].join(" ").toLowerCase().includes(q)))
        .sort((a, b) => (a.w ? a.w.from : a.r.date) < (b.w ? b.w.from : b.r.date) ? -1 : 1);
      const hm = (w, k) => w ? esc(w[k].slice(11)) + (k === "to" && w.to.slice(0, 10) !== w.from.slice(0, 10) ? " (+1d)" : "") : "";
      $q("#tb").innerHTML = D.chg.length ? `<div style="margin-bottom:6px;font-size:12px;color:#a9bde8">${L.length} record(s)</div>
        <table><thead><tr><th>Date</th><th>Day</th><th>Shift</th><th>Start</th><th>End</th><th>Hrs</th><th>Machine</th><th>Tool</th><th>ART</th><th>From Model</th><th>To Model</th><th>Dur (min)</th><th>Remarks</th>${adm ? "<th></th>" : ""}</tr></thead>
        <tbody>${L.slice(0, 400).map(({ r, i, w }) => `<tr><td>${r.date}</td><td>${DN[dow(r.date)]}</td><td>${esc(r.shift)}</td><td>${hm(w, "from")}${r.time ? "" : " <small>(shift)</small>"}</td><td>${hm(w, "to")}</td><td>${esc(r.hrs)}</td><td>${esc(r.machine)}</td><td>${esc(r.tool)}</td><td>${esc(r.art)}</td><td>${esc(r.from)}</td><td>${esc(r.to)}</td><td>${esc(r.dur)}</td><td class="w">${esc(r.remarks)}</td>${adm ? `<td><button class="r s" data-i="${i}">Delete</button></td>` : ""}</tr>`).join("")}</tbody></table>${L.length > 400 ? `<div class="wn">Showing first 400 of ${L.length} — use filters</div>` : ""}`
        : `<div class="box">No Changeover data in ${modeName()} mode yet.${adm ? " Add one or upload the Excel from Holiday Setup." : ""}</div>`;
      if (adm) $q("#tb").querySelectorAll("button[data-i]").forEach(b => b.onclick = () => {
        const i = +b.dataset.i, r = D.chg[i]; if (!r) return;
        const c = modal(`<div class="pcm-h"><b>Delete changeover record?</b></div><div class="pcm-b">${esc(r.machine)} · ${r.date}${r.time ? " " + r.time : ""} · ${esc(r.shift)} · ${esc(r.from)} → ${esc(r.to)}<br><br>This removes it from the model history.</div><div class="pcm-f"><button class="g" id="n">Cancel</button><button class="r" id="y">Delete</button></div>`, true);
        c.querySelector("#n").onclick = c.close;
        c.querySelector("#y").onclick = async () => { try { await commitK("chg", L2 => { L2.splice(i, 1) }, "Changeover deleted"); c.close(); draw() } catch (e) { toast(e.message || e) } };
      });
    }
    ["#y", "#m", "#sh"].forEach(k => $q(k).onchange = draw); $q("#q").oninput = draw;
    $q("#x").onclick = bd.close;
    $q("#dl").onclick = () => D.cal.length || D.mnt.length || D.chg.length ? download() : toast("Nothing to download in " + modeName() + " mode");
    if (adm) { $q("#sc").onclick = () => shiftForm(() => { info(); draw() }); $q("#add").onclick = () => chgForm(draw); }
    info(); draw();
  }

  /* ---------- Maintenance module ---------- */
  async function commitM(mut, msg) {                      // mutate a COPY → save → swap
    const keep = D.mnt; D.mnt = JSON.parse(JSON.stringify(keep));
    try { mut(); await save(["mnt"]); } catch (e) { D.mnt = keep; throw e }
    rebuild(); onChange(); if (msg) toast(msg);
  }
  function mntForm(onDone) {                              // ADMIN ONLY
    if (!isAdmin()) return;
    const types = [...new Set(D.mnt.map(r => r.type).filter(Boolean))].sort();
    const bd = modal(`<div class="pcm-h"><b>Add Maintenance</b>${badge()}</div><div class="pcm-b fl">
      <label>Machine No</label><input id="f-m">
      <label>Date From</label><input type="date" id="f-a"><label>Date To</label><input type="date" id="f-b">
      <label>Maintenance Type</label><input id="f-t" list="f-tl"><datalist id="f-tl">${types.map(t => `<option value="${esc(t)}">`).join("")}</datalist>
      <label>Shift</label><select id="f-s"><option>Both</option>${shifts().map(x => `<option>${esc(x.name)}</option>`).join("")}</select>
      <label>Shift Hrs (optional — hours lost; blank = full shift)</label><input type="number" id="f-h" min="0.5" max="24" step="0.5">
      <label>Remarks</label><input id="f-r"><div id="f-e" class="er" style="margin-top:10px"></div></div>
      <div class="pcm-f"><button class="g" id="f-x">Cancel</button><button id="f-ok">Save</button></div>`, true);
    bd.querySelector("#f-x").onclick = bd.close;
    bd.querySelector("#f-ok").onclick = async () => {
      const q = i => bd.querySelector(i).value.trim(), er = t => (bd.querySelector("#f-e").textContent = t);
      const machine = q("#f-m"), a = q("#f-a"), b = q("#f-b"), sh = q("#f-s"), hv = q("#f-h");
      if (!machine) return er("Machine No is required");
      if (!a || !b) return er("Date From and Date To are required");
      if (b < a) return er("Date To is before Date From");
      let hrs = sh === "Both" ? "" : (shiftBy(sh) || {}).hrs;
      if (hv !== "") { hrs = Number(hv); if (!(hrs > 0 && hrs <= 24)) return er("Shift Hrs must be between 0 and 24") }
      try { await commitM(() => { D.mnt.push({ machine, from: a, to: b, type: q("#f-t"), shift: sh, hrs, remarks: q("#f-r") }) }, "Maintenance added"); bd.close(); onDone && onDone() }
      catch (e) { er(e.message || e) }
    };
  }

  function openMaintenance() {
    const adm = isAdmin();
    const yrs = [...new Set([...D.mnt.flatMap(r => [r.from.slice(0, 4), r.to.slice(0, 4)]), ...D.cal.map(r => r.date.slice(0, 4))])].sort();
    const cy = String(new Date().getFullYear()), y0 = yrs.includes(cy) ? cy : (yrs[0] || "");
    const bd = modal(`<div class="pcm-h"><b>Maintenance Setup</b>${badge()}<button class="g" id="x">✕</button></div><div class="pcm-b">
      <div id="si"></div>
      <div class="pcm-tb">
        <select id="y">${yrs.map(y => `<option${y === y0 ? " selected" : ""}>${y}</option>`).join("") || "<option value=''>No data</option>"}</select>
        <select id="m"><option value="">All months</option>${MN.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("")}</select>
        <select id="sh"><option value="">All shifts</option><option>Both</option>${shifts().map(x => `<option>${esc(x.name)}</option>`).join("")}</select>
        <select id="ty"></select>
        <input id="q" placeholder="Search machine / remarks…" style="min-width:200px">
        <span class="sp"></span>
        ${adm ? `<button id="add" class="o">＋ Add Maintenance</button>` : ""}
        <button id="dl" class="g">⬇ Download Excel</button>
      </div><div id="tb"></div></div>`);
    const $q = s => bd.querySelector(s);
    function head() {
      $q("#si").innerHTML = canSee() ? `<div class="box">Shift = <b>${shifts().map(x => esc(x.name) + " " + x.start + "–" + x.end).join(" · ")}</b> অথবা <b>Both</b>। Both / ফাঁকা = মেশিন পুরো দিন বন্ধ; একটি shift দিলে শুধু সেই shift-এ মেশিন বন্ধ (Shift Hrs shift-এর শুরু থেকে ধরা হয়)। Holiday setup Excel-এর “Maintenance” sheet এই তালিকা আপলোড করে।</div>` : "";
      const cur = $q("#ty").value, T = [...new Set(D.mnt.map(r => r.type).filter(Boolean))].sort();
      $q("#ty").innerHTML = `<option value="">All types</option>` + T.map(t => `<option${t === cur ? " selected" : ""}>${esc(t)}</option>`).join("");
    }
    function draw() {
      const y = $q("#y").value, m = $q("#m").value, sh = $q("#sh").value, ty = $q("#ty").value, q = $q("#q").value.toLowerCase();
      const lo = m ? iso(+y, +m, 1) : y + "-01-01", hi = m ? iso(+y, +m, 31) : y + "-12-31";
      const L = D.mnt.map((r, i) => ({ r, i })).filter(({ r }) => r.from <= hi && r.to >= lo && (!sh || nk(r.shift) === nk(sh) || (sh === "Both" && isBoth(r.shift))) && (!ty || r.type === ty) &&
        (!q || (r.machine + " " + r.remarks + " " + r.type).toLowerCase().includes(q))).sort((a, b) => a.r.from < b.r.from ? -1 : a.r.from > b.r.from ? 1 : nk(a.r.machine) < nk(b.r.machine) ? -1 : 1);
      $q("#tb").innerHTML = D.mnt.length ? `<div style="margin-bottom:6px;font-size:12px;color:#a9bde8">${L.length} record(s)</div>
        <table><thead><tr><th>Machine</th><th>From</th><th>To</th><th>Days</th><th>Type</th><th>Shift</th><th>Hrs</th><th>Remarks</th>${adm ? "<th></th>" : ""}</tr></thead>
        <tbody>${L.slice(0, 400).map(({ r, i }) => `<tr><td>${esc(r.machine)}</td><td>${r.from}</td><td>${r.to}</td><td>${serial(r.to) - serial(r.from) + 1}</td><td>${esc(r.type)}</td><td>${esc(isBoth(r.shift) ? "Both" : r.shift)}</td><td>${esc(r.hrs)}</td><td class="w">${esc(r.remarks)}</td>${adm ? `<td><button class="r s" data-i="${i}">Delete</button></td>` : ""}</tr>`).join("")}</tbody></table>${L.length > 400 ? `<div class="wn">Showing first 400 of ${L.length} — use filters</div>` : ""}`
        : `<div class="box">No Maintenance data in ${modeName()} mode yet.${adm ? " Add one or upload the Excel from Holiday Setup." : ""}</div>`;
      if (adm) $q("#tb").querySelectorAll("button[data-i]").forEach(b => b.onclick = () => {
        const i = +b.dataset.i, r = D.mnt[i]; if (!r) return;
        const c = modal(`<div class="pcm-h"><b>Delete maintenance?</b></div><div class="pcm-b">${esc(r.machine)} · ${r.from} → ${r.to} · ${esc(r.type)}</div><div class="pcm-f"><button class="g" id="n">Cancel</button><button class="r" id="y">Delete</button></div>`, true);
        c.querySelector("#n").onclick = c.close;
        c.querySelector("#y").onclick = async () => { try { await commitM(() => { D.mnt.splice(i, 1) }, "Maintenance deleted"); c.close(); head(); draw() } catch (e) { toast(e.message || e) } };
      });
    }
    ["#y", "#m", "#sh", "#ty"].forEach(k => $q(k).onchange = draw); $q("#q").oninput = draw;
    $q("#x").onclick = bd.close;
    $q("#dl").onclick = () => D.cal.length || D.mnt.length || D.chg.length ? download() : toast("Nothing to download in " + modeName() + " mode");
    if (adm) $q("#add").onclick = () => mntForm(() => { head(); draw() });
    head(); draw();
  }

  async function init(o) {
    PS = o.PS; ME = o.ME; CAN_EDIT = !!o.canEdit; DAYS = o.DAYS; onChange = o.onChange || onChange;
    if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s) });
    X = window.XLSX;
    await ERP.modeReady(); LOADED_MODE = ERP.mode;
    await loadAll(); onChange();
    /* stale-tab guard: if admin switched mode elsewhere, reload so NO old-mode data stays on screen */
    document.addEventListener("visibilitychange", async () => { if (document.hidden) return; try { if ((await freshMode()) !== LOADED_MODE) { try { sessionStorage.removeItem("erp:mode") } catch (x) { } location.reload() } } catch (e) { } });
  }
  window.PlanCal = { init, openSetup, openChangeover, openMaintenance, isAdmin, canSee, badge, download, shifts, shiftWindow };
})();
