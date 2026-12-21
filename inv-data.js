/* Inventory · data layer (Supabase adapter). The ONLY file that knows about Supabase.
   Add a local database later: implement LocalAdapter with the same methods and set INV_CONFIG.backend = "local".
   Business rules stay in inv-logic.js + the database (RLS/triggers); backup() exports a portable JSON for migration. */
const InvData = (() => {
  const C = window.INV_CONFIG, T = C.tables, R = C.rpc;
  const fail = e => {
    if (!e) return;
    if (e.code === "23505") throw new Error("Duplicate - এই Item Name আগে থেকেই Material Master-এ আছে");
    if (e.code === "23503") throw new Error("এই Material-এর Transaction/Opening আছে - Delete করা যাবে না, Deactivate করুন");
    if (e.code === "42P01" || e.code === "PGRST202" || e.code === "PGRST205") throw new Error("Inventory database তৈরি হয়নি - inventory_setup.sql চালান");
    throw new Error(e.message || String(e));
  };
  const chunks = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o };

  class SupabaseAdapter {
    get sb() { return ERP.sb }
    async page(build) {                               // fetch every row (PostgREST returns max 1000 per call)
      let out = [], from = 0;
      for (; ;) { const { data, error } = await build().range(from, from + 999); fail(error); out = out.concat(data || []); if (!data || data.length < 1000) return out; from += 1000 }
    }
    async context(p) { const { data, error } = await this.sb.from(T.userUnits).select("unit_id").eq("user_id", p.id).maybeSingle(); fail(error); return { unit: data ? data.unit_id : null } }
    units() { return this.page(() => this.sb.from(T.units).select("*").order("sort").order("id")) }
    async renameUnit(id, name) { const { error } = await this.sb.from(T.units).update({ name }).eq("id", id); fail(error) }

    /* ---- Material Master ---- */
    materials() { return this.page(() => this.sb.from(T.materials).select("*").order("grp").order("category").order("item_name").order("id")) }
    async materialCount() { const { count, error } = await this.sb.from(T.materials).select("id", { count: "exact", head: true }); fail(error); return count }
    async saveMaterial(m) {
      const row = { grp: m.grp, category: m.category, item_name: m.item_name, unit_type: m.unit_type, pack_size: m.pack_size, active: m.active !== false };
      const { error } = m.id ? await this.sb.from(T.materials).update(row).eq("id", m.id) : await this.sb.from(T.materials).insert(row); fail(error);
    }
    async setActive(id, on) { const { error } = await this.sb.from(T.materials).update({ active: on }).eq("id", id); fail(error) }
    async deleteMaterial(id) { const { error } = await this.sb.from(T.materials).delete().eq("id", id); fail(error) }
    async importMaterials(items) {                    // insert-only: existing items are never overwritten (safe to re-run)
      let ins = 0;
      for (const ch of chunks(items, C.batchSize)) {
        const { data, error } = await this.sb.from(T.materials)
          .upsert(ch.map(i => ({ ...i, name_key: InvLogic.nameKey(i.item_name) })), { onConflict: "name_key", ignoreDuplicates: true }).select("id");
        fail(error); ins += (data || []).length;
      }
      return { inserted: ins, existing: items.length - ins };
    }

    /* ---- stock / transactions ---- */
    position(from, to, unit) { return this.page(() => this.sb.rpc(R.position, { p_from: from, p_to: to, p_unit: unit || null }).order("unit_id").order("material_id")) }
    async postEntries(unit, date, rows, ref, remarks) {
      const { data, error } = await this.sb.rpc(R.post, { p_unit: unit, p_date: date, p_rows: rows, p_ref: ref || null, p_remarks: remarks || null }); fail(error); return data;
    }
    async transactions(f) {
      let q = this.sb.from(T.tx).select("*, " + T.materials + "(item_name,unit_type,grp)").order("tx_date", { ascending: false }).order("id", { ascending: false }).limit(f.limit || 300);
      if (f.unit) q = q.eq("unit_id", f.unit); if (f.from) q = q.gte("tx_date", f.from); if (f.to) q = q.lte("tx_date", f.to); if (f.type) q = q.eq("tx_type", f.type);
      const { data, error } = await q; fail(error); return data || [];
    }
    async importTransactions(rows, tag) { const { data, error } = await this.sb.rpc(R.importTx, { p_rows: rows, p_tag: tag || "EXCEL-IMPORT" }); fail(error); return data }
    async edit(id, e) { const { error } = await this.sb.rpc("inv_edit_tx", { p_id: id, p_type: e.type, p_qty: e.qty, p_ref: e.ref, p_reason: e.remark }); fail(error) }
    async reverse(id, reason) { const { data, error } = await this.sb.rpc(R.reverse, { p_id: id, p_reason: reason }); fail(error); return data }

    /* ---- opening stock ---- */
    openings(unit) { return this.page(() => this.sb.from(T.opening).select("*").eq("unit_id", unit).order("material_id")) }
    async saveOpenings(rows) {
      for (const ch of chunks(rows, C.batchSize)) { const { error } = await this.sb.from(T.opening).upsert(ch, { onConflict: "unit_id,material_id" }); fail(error) }
    }

    /* ---- users & units ---- */
    profiles() { return this.page(() => this.sb.from("profiles").select("id,login_id,name,role,active").order("name")) }
    userUnits() { return this.page(() => this.sb.from(T.userUnits).select("*")) }
    async assignUnit(uid, unit) {
      const q = unit ? this.sb.from(T.userUnits).upsert({ user_id: uid, unit_id: unit }, { onConflict: "user_id" }) : this.sb.from(T.userUnits).delete().eq("user_id", uid);
      const { error } = await q; fail(error);
    }

    /* ---- admin tools ---- */
    async getAllowNeg() { const { data } = await this.sb.from(T.settings).select("value").eq("key", C.settingKey).maybeSingle(); return !!(data && data.value && data.value.on) }
    async setAllowNeg(on) { const { error } = await this.sb.from(T.settings).upsert({ key: C.settingKey, value: { on: !!on }, updated_at: new Date().toISOString() }); fail(error) }
    async snapshot(date) { const { data, error } = await this.sb.rpc(R.snapshot, { p_date: date }); fail(error); return data }
    async closeMonth(month) { const { data, error } = await this.sb.rpc(R.closeMonth, { p_month: month }); fail(error); return data }
    async closedMonths() { return this.page(() => this.sb.from(T.monthClose).select("*").order("month", { ascending: false })) }
    async snapshotDates() { const { data, error } = await this.sb.rpc(R.snapDates); fail(error); return data || [] }
    async backup() {                                  // portable JSON: all inventory tables (for backup / migration to a local DB)
      const t = {}; for (const k of ["units", "userUnits", "materials", "tx", "opening", "snapshots", "monthClose"]) t[k] = await this.page(() => this.sb.from(T[k]).select("*").order(k === "monthClose" ? "month" : k === "units" ? "id" : k === "userUnits" ? "user_id" : "id"));
      return { app: "mainetti-inventory", schemaVersion: C.schemaVersion, at: new Date().toISOString(), tables: t };
    }
  }

  /* Future: Local database / local storage. Implement every method of SupabaseAdapter above
     (same names, same return shapes), then set INV_CONFIG.backend = "local". No UI or logic change needed. */
  class LocalAdapter {
    constructor() { throw new Error("Local backend is not implemented yet - see LocalAdapter in inv-data.js") }
  }
  return C.backend === "local" ? new LocalAdapter() : new SupabaseAdapter();
})();
