/* co-alert.js : Changeover Alert engine. Every ERP page-e (erp.js er pore) include korte hobe.
   Mentioned user ERP-te login thakle, je page-ei thakuk, popup + female voice ashbe. */
(function () {
  if (window.top !== window) return;   /* iframe-e chalbe na, shudhu main window-e */
  if (window.__coAlert) return; window.__coAlert = 1;
  if (/(^|\/)(index|login)(\.html)?$/i.test(location.pathname) || /\/$/.test(location.pathname)) return;   /* login page-e chalbe na */
  const POLL = 15000, FIRST = 45, EVERY = 35, CAP = 864e5;   /* 45 min por prothom reminder, tarpor proti 35 min */
  let ME = null, SUB = null, rows = [], cur = null, sig = '', spk = 0, tm = null;
  const norm = s => String(s || '').trim().toLowerCase(), p2 = n => String(n).padStart(2, '0');
  const sub = () => !!(ERP.notifOn && ERP.notifOn(ME, 'changeover'));   /* Admin-e tick deya user shobar alert pabe */
  const mine = r => sub() || String(r.mn || '').split(/[,;\n]+/).map(norm).filter(Boolean).some(x => x == norm(ME.name) || x == norm(ME.login_id));
  const stage = r => { const m = (Date.now() - r.at) / 6e4; return m < FIRST ? 0 : 1 + Math.floor((m - FIRST) / EVERY) };
  const key = (r, n) => 'coack_' + norm(ME.login_id || ME.name) + '_' + r.id + '#' + n;
  const seen = (r, n) => { try { return !!localStorage.getItem(key(r, n)) } catch (e) { return false } };
  function pending() {
    for (const r of rows) { if (r.done || !r.id || Date.now() - r.at > CAP || !mine(r)) continue; const n = stage(r); if (!seen(r, n)) return { r, n } }
    return null
  }
  function lines(r) {
    const a = new Date(String(r.from || '').replace(' ', 'T')), ok = !isNaN(a), h = ok ? a.getHours() : 0,
      f = ok ? p2(a.getDate()) + '/' + p2(a.getMonth() + 1) + '/' + a.getFullYear() + ' ' + (h % 12 || 12) + ':' + p2(a.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM') : '-';
    return [['Bay / বে', r.bay || '-'], ['Machine / মেশিন', r.mc || '-'], ['From Model / পূর্বের মডেল', r.fm || '-'], ['To Model / নতুন মডেল', r.tm || '-'],
    ['Tool No. / টুল নম্বর', r.tool || '-'], ['Start Time / শুরুর সময়', f], ['Status / অবস্থা', r.done ? 'Completed' : 'Running']]
  }
  function voice() {
    const f = (window.speechSynthesis ? speechSynthesis.getVoices() : []).filter(x => /^en/i.test(x.lang));
    return f.find(x => /female|zira|aria|jenny|samantha|susan|hazel|libby/i.test(x.name)) || f.find(x => /google us english/i.test(x.name)) || f[0] || null
  }
  let phrase = '';
  function say() {
    if (!spk || !window.speechSynthesis || speechSynthesis.speaking) return;
    const u = new SpeechSynthesisUtterance(phrase); u.lang = 'en-US'; u.pitch = 1.15; u.rate = .95; const v = voice(); if (v) u.voice = v;
    u.onend = () => { clearTimeout(tm); if (spk) tm = setTimeout(say, 1500) }; speechSynthesis.speak(u)
  }
  function speak(on, text) { clearTimeout(tm); spk = on ? 1 : 0; phrase = text || ''; if (!window.speechSynthesis) return; if (!on) { speechSynthesis.cancel(); return } speechSynthesis.cancel(); say() }
  ['pointerdown', 'keydown'].forEach(e => addEventListener(e, () => { if (spk) say() }, { passive: true }));   /* browser block korle prothom click-e shuru */
  function ack(r, n) { try { localStorage.setItem(key(r, n), '1') } catch (e) { } cur = null; sig = ''; speak(0); tick() }
  const mk = (t, c, x) => { const e = document.createElement(t); if (c) e.style.cssText = c; if (x != null) e.textContent = x; return e };
  function tick() {
    if (!ME) return; const P = pending(), old = document.getElementById('coalert');
    if (!P) { if (old) old.remove(); if (cur) { cur = null; sig = ''; speak(0) } return }
    const { r, n } = P, rl = lines(r), sg = r.id + '#' + n + JSON.stringify(rl); if (old && sg == sig) return; if (old) old.remove(); sig = sg;
    const bg = mk('div', 'position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit'); bg.id = 'coalert';
    const cd = mk('div', 'background:#fff;color:#111;border:1px solid #ddd;border-top:6px solid #dc2626;border-radius:12px;max-width:520px;width:100%;padding:20px 24px;box-shadow:0 20px 50px rgba(0,0,0,.35)');
    cd.appendChild(mk('div', 'font-size:20px;font-weight:800;color:#dc2626;margin-bottom:10px', '🔔 CHANGEOVER ALERT | মোল্ড পরিবর্তন বিজ্ঞপ্তি'));
    if (n == 0) {
      cd.appendChild(mk('div', 'font-size:13px;margin-bottom:6px', 'A mould changeover has been initiated. Please ensure proper coordination and timely completion.'));
      cd.appendChild(mk('div', 'font-size:13px;margin-bottom:14px', 'মোল্ড পরিবর্তনের কার্যক্রম শুরু হয়েছে। সংশ্লিষ্ট সকলকে যথাযথ সমন্বয়ের মাধ্যমে নির্ধারিত সময়ে কাজ সম্পন্ন করার জন্য অনুরোধ করা হচ্ছে।'))
    } else {
      cd.appendChild(mk('div', 'font-size:15px;font-weight:700;margin-bottom:4px', 'Please Update Your CHANGEOVER Status.'));
      cd.appendChild(mk('div', 'font-size:13px;margin-bottom:14px', 'অনুগ্রহ করে আপনার CHANGEOVER Status আপডেট করুন।'))
    }
    rl.forEach(x => { const l = mk('div', 'display:flex;gap:8px;padding:5px 0;border-top:1px solid #eee;font-size:14px'); l.appendChild(mk('b', 'min-width:200px', x[0] + ':')); l.appendChild(mk('span', null, x[1])); cd.appendChild(l) });
    const b = mk('button', 'margin-top:16px;width:100%;padding:11px;font-size:15px;font-weight:700;background:#2563eb;color:#fff;border:0;border-radius:8px;cursor:pointer', '✔ দেখেছি / Seen'); b.onclick = () => ack(r, n);
    cd.appendChild(b); bg.appendChild(cd); document.body.appendChild(bg);
    const k = r.id + '#' + n; if (cur !== k) { cur = k; speak(1, n == 0 ? 'Changeover alert' : 'Changeover alert. Please update your changeover status.') }
  }
  async function poll() { try { const r = await ERP._fetchStorage(SUB + '/plan_ppc_alerts.json'); const j = await r.json(); rows = (j && j.rows) || [] } catch (e) { /* file ekhono nai */ } tick() }
  async function init() {
    try {
      for (let i = 0; i < 60 && typeof ERP === 'undefined'; i++) await new Promise(r => setTimeout(r, 500)); if (typeof ERP === 'undefined') return;
      ME = await ERP.require(); if (!ME) return; if (ERP.modeReady) await ERP.modeReady();
      const mods = await ERP.tree(), PM = mods.find(x => /production/i.test(String(x.name))), PS = PM && PM.subs.find(ERP.isPlanSub); if (!PS) return;
      SUB = PS.id; poll(); setInterval(poll, POLL); setInterval(tick, 3000)
    } catch (e) { console.error('co-alert', e) }
  }
  if (document.readyState == 'loading') document.addEventListener('DOMContentLoaded', init); else init()
})();