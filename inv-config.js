/* Inventory · configuration module.
   Database connection / backend choice lives ONLY here + inv-data.js.
   UI (inventory.html) and business logic (inv-logic.js) never call Supabase directly. */
window.INV_CONFIG = {
  backend: "supabase",          // "supabase" = primary online DB.  Future: "local" (see LocalAdapter in inv-data.js)
  schemaVersion: 1,             // written into backups so a future local DB can import them
  tables: {
    units: "inv_units", userUnits: "inv_user_units", materials: "inv_materials", tx: "inv_transactions",
    opening: "inv_opening", snapshots: "inv_snapshots", monthClose: "inv_month_close", settings: "app_settings"
  },
  rpc: {
    position: "inv_stock_position", post: "inv_post_entries", reverse: "inv_reverse_tx",
    snapshot: "inv_take_snapshot", closeMonth: "inv_close_month", snapDates: "inv_snapshot_dates", importTx: "inv_import_tx"
  },
  settingKey: "inv_allow_negative",
  batchSize: 200
};