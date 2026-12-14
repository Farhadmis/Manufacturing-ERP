/* Inventory · pure business logic. No Supabase, no DOM - reusable with any backend. */
const InvLogic = (() => {
  const clean = v => v == null ? "" : String(v).replace(/\s+/g, " ").trim();
  const nameKey = s => clean(s).toUpperCase();
  const UT = { PACKET: "PKT", PACKETS: "PKT", PKTS: "PKT", PIECE: "PCS", PIECES: "PCS", PC: "PCS", BAGS: "BAG", BOXES: "BOX", KGS: "KG" };
  const normUT = v => { const u = clean(v).toUpperCase(); return UT[u] || u };
  const isNum = v => v !== "" && v != null && !isNaN(+String(v).replace(/,/g, ""));
  const toNum = v => isNum(v) ? +String(v).replace(/,/g, "") : null;
  const GROUP_HDR = /^group[\s-]*\d+\s*:/i;          // "Group-1 : Acetyl-Virgin" heading rows in the Excel
  const fmt = n => n == null || n === "" ? "" : (+n).toLocaleString("en-US", { maximumFractionDigits: 3 });

  /* Material Master Excel (array of rows, first row = header) -> clean items + an honest report */
  function parseMasterRows(A) {
    const out = { items: [], headers: 0, blank: 0, fixes: [], invalid: [], dups: [] };
    if (!A || !A.length) return out;
    const H = A[0].map(h => clean(h).toLowerCase().replace(/[^a-z]/g, "")), ix = n => H.indexOf(n);
    const c = { g: ix("group"), c: ix("categorytype"), n: ix("itemname"), t: ix("unittype"), p: ix("unit") };
    if (c.g < 0 || c.c < 0 || c.n < 0 || c.t < 0)
      throw new Error("Column পাওয়া যায়নি - দরকার: Group, Category Type, Item Name, Unit Type (ঐচ্ছিক: Unit). ফাইলের column: " + A[0].map(clean).join(", "));
    const seen = new Map(); let norm = 0;
    for (let r = 1; r < A.length; r++) {
      const row = A[r], xr = r + 1, g = clean(row[c.g]).toUpperCase(), cat = clean(row[c.c]), name = clean(row[c.n]);
      let ut = row[c.t], pk = c.p >= 0 ? row[c.p] : null;
      if (!g && !cat && !name && clean(ut) === "") { out.blank++; continue }
      if (clean(ut) === "" && GROUP_HDR.test(name)) { out.headers++; continue }
      if (isNum(ut) && clean(pk) !== "" && !isNum(pk)) { [ut, pk] = [pk, ut]; out.fixes.push(`Row ${xr} “${name}”: Unit Type ও Unit উল্টো ছিল → ঠিক করা হয়েছে`) }
      const t = normUT(ut), miss = [!g && "Group", !cat && "Category Type", !name && "Item Name", (!t || isNum(t)) && "Unit Type"].filter(Boolean);
      if (miss.length) { out.invalid.push(`Row ${xr} “${name || "?"}”: ${miss.join(", ")} নেই/ভুল - বাদ`); continue }
      if (clean(ut).toUpperCase() !== t) norm++;
      const k = nameKey(name);
      if (seen.has(k)) { out.dups.push(`Row ${xr} “${name}” (${cat}) = Row ${seen.get(k)}-এর duplicate - বাদ`); continue }
      seen.set(k, xr);
      out.items.push({ grp: g, category: cat, item_name: name, unit_type: t, pack_size: toNum(pk) });
    }
    if (norm) out.fixes.push(`${norm}টি Unit Type-এর বানান একরকম করা হয়েছে (যেমন PACKET → PKT)`);
    return out;
  }

  const num = v => +v || 0;
  /* position rows [{unit_id,material_id,opening,...}] -> Map(material_id -> totals + by-unit closing) */
  function combine(rows) {
    const M = new Map();
    for (const r of rows) {
      let e = M.get(r.material_id); if (!e) M.set(r.material_id, e = { opening: 0, inward: 0, outward: 0, closing: 0, by: {} });
      e.opening += num(r.opening); e.inward += num(r.inward); e.outward += num(r.outward); e.closing += num(r.closing);
      e.by[r.unit_id] = (e.by[r.unit_id] || 0) + num(r.closing);
    }
    return M;
  }
  const isZero = e => !e || (!e.opening && !e.inward && !e.outward && !e.closing);

  /* quantities of different Unit Types (KG / BAG / BOX ...) are never added together */
  function sumBy(rows, matMap, keyFn, field = "closing") {
    const T = new Map();
    for (const r of rows) {
      const m = matMap.get(r.material_id); if (!m) continue;
      const k = keyFn(m); let e = T.get(k); if (!e) T.set(k, e = { by: {}, all: 0 });
      e.by[r.unit_id] = (e.by[r.unit_id] || 0) + num(r[field]); e.all += num(r[field]);
    }
    return T;
  }

  /* entry check: map {material_id:{i,o}} against current stock {material_id:closing} */
  function validateEntry(map, stock, matMap, allowNeg) {
    const errs = []; let n = 0;
    for (const [id, v] of Object.entries(map)) {
      const i = num(v.i), o = num(v.o); if (!i && !o) continue; n++;
      const m = matMap.get(+id); if (!m) { errs.push("Unknown material #" + id); continue }
      if (!m.active) errs.push(`“${m.item_name}” inactive`);
      if (!allowNeg && num(stock[id]) + i - o < 0) errs.push(`“${m.item_name}”: Outward ${fmt(o)} > available ${fmt(num(stock[id]) + i)}`);
    }
    return { n, errs };
  }

  /* ===== Excel import: sheets Openning / Inward / Outward (Date, Unit Name, Group, Category Type, Item Name, <qty>) ===== */
  const unitKey = s => clean(s).toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(\D)0+(\d)/g, "$1$2");   // "Unit -01" = "Unit-1" = unit1
  const ymdU = d => d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  function parseXlDate(v) {
    if (v instanceof Date) return isNaN(v) ? null : ymdU(v);
    if (typeof v === "number") return v > 20000 && v < 80000 ? ymdU(new Date(Math.round((v - 25569) * 864e5))) : null;
    const t = clean(v); let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
  }
  function parseImport(sheets) {
    const out = { opening: [], inward: [], outward: [], problems: [], found: [] };
    const kinds = [["opening", /^open/i], ["inward", /^in/i], ["outward", /^out/i]];
    for (const [k, re] of kinds) {
      const name = Object.keys(sheets).find(n => re.test(clean(n))); if (!name) continue; out.found.push(name);
      const A = sheets[name]; if (!A || !A.length) continue;
      const H = A[0].map(h => clean(h).toLowerCase().replace(/[^a-z]/g, "")), ix = (...ns) => H.findIndex(h => ns.includes(h));
      const c = { d: ix("date"), u: ix("unitname", "unit"), n: ix("itemname"), q: ix("openning", "opening", "inward", "outward") };
      if (c.d < 0 || c.u < 0 || c.n < 0 || c.q < 0) throw new Error(`Sheet “${name}”: column দরকার - Date, Unit Name, Item Name, ${k === "opening" ? "Openning" : k === "inward" ? "Inward" : "Outward"}`);
      for (let r = 1; r < A.length; r++) {
        const row = A[r], item = clean(row[c.n]), qv = row[c.q]; if (!item || qv == null || clean(qv) === "") continue;
        const date = parseXlDate(row[c.d]), q = toNum(qv);
        if (!date || q == null || (k !== "opening" && q <= 0) || q < 0) { out.problems.push(`${name} row ${r + 1} “${item}”: Date/Qty ভুল - বাদ`); continue }
        out[k].push({ r: r + 1, date, unit: clean(row[c.u]), item, qty: q });
      }
    }
    return out;
  }
  /* units = [{id,name}], byName = Map(nameKey -> material) */
  function buildPlan(P, units, byName) {
    const UN = new Map(units.map(u => [u.id, u.name])), U = new Map(units.map(u => [unitKey(u.name), u.id])), Z = { opening: [], tx: [], unknownUnits: [], unknownItems: [], dupOpening: [], negatives: [], ranges: {}, merged: 0, skipped: 0 };
    const unk = new Set(), unkI = new Map(), res = r => {
      const uid = U.get(unitKey(r.unit)); if (!uid) { unk.add(r.unit); return null }
      const m = byName.get(nameKey(r.item)); if (!m || !m.active) { unkI.set(nameKey(r.item), (m ? "inactive: " : "not in Master: ") + r.item); return null }
      return { uid, m } };
    const O = new Map();
    for (const r of P.opening) { const x = res(r); if (!x) { Z.skipped++; continue } const k = x.uid + "|" + x.m.id, e = O.get(k) || { unit_id: x.uid, material_id: x.m.id, as_of: r.date, qty: 0, n: 0, name: r.item };
      e.qty += r.qty; e.n++; if (r.date < e.as_of) e.as_of = r.date; O.set(k, e) }
    for (const e of O.values()) { if (e.n > 1) Z.dupOpening.push(`${e.name} (${UN.get(e.unit_id)}): ${e.n} row যোগ করা হয়েছে = ${e.qty}`); Z.opening.push({ unit_id: e.unit_id, material_id: e.material_id, as_of: e.as_of, qty: e.qty }) }
    const T = new Map();
    for (const [typ, list] of [["IN", P.inward], ["OUT", P.outward]]) for (const r of list) {
      const x = res(r); if (!x) { Z.skipped++; continue } const k = [x.uid, x.m.id, r.date, typ].join("|"), e = T.get(k);
      if (e) { e.qty += r.qty; Z.merged++ } else T.set(k, { unit_id: x.uid, material_id: x.m.id, tx_date: r.date, tx_type: typ, qty: r.qty, name: r.item });
      const g = Z.ranges[x.uid] = Z.ranges[x.uid] || { IN: "", OUT: "" }; if (r.date > g[typ]) g[typ] = r.date;
    }
    Z.tx = [...T.values()]; Z.unknownUnits = [...unk]; Z.unknownItems = [...unkI.values()];
    const bal = new Map(Z.opening.map(o => [o.unit_id + "|" + o.material_id, o.qty])), neg = new Set();   // chronological check (Inward before Outward on a day)
    [...Z.tx].sort((a, b) => a.tx_date < b.tx_date ? -1 : a.tx_date > b.tx_date ? 1 : a.tx_type === b.tx_type ? 0 : a.tx_type === "IN" ? -1 : 1).forEach(t => {
      const k = t.unit_id + "|" + t.material_id, v = (bal.get(k) || 0) + (t.tx_type === "IN" ? t.qty : -t.qty); bal.set(k, v);
      if (v < 0 && !neg.has(k)) { neg.add(k); Z.negatives.push(`${t.name} (${UN.get(t.unit_id)}): ${t.tx_date} তারিখে stock ${fmt(v)} হয়`) } });
    return Z;
  }
  return { unitKey, parseXlDate, parseImport, buildPlan, clean, nameKey, normUT, parseMasterRows, combine, isZero, sumBy, validateEntry, fmt };
})();
if (typeof module !== "undefined") module.exports = InvLogic;