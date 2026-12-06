/* Alpha Engine standalone feed: serves the page's Yahoo chart requests from bars.json,
   which GitHub Actions refreshes every hour on the "data" branch. */
(() => {
  const SRC = 'https://raw.githubusercontent.com/ilayovad18-sketch/alpha-engine/data/bars.json';
  const TF = { '1d': '1d', '60m': '1h', '1wk': '1wk' };
  let cache = null, at = 0, pending = null, warned = false;
  const keep = j => { try { localStorage.setItem('ae:feed', JSON.stringify(j)) } catch (e) {} };
  const kept = () => { try { return JSON.parse(localStorage.getItem('ae:feed') || 'null') } catch (e) { return null } };
  function warn(j) {
    if (warned || !j || !j.at) return;
    const h = (Date.now() - j.at) / 36e5;
    if (h < 3) return;
    warned = true;
    setTimeout(() => {
      const t = document.getElementById('toast');
      if (t) { t.textContent = `⚠ הנתונים מלפני ${Math.round(h)} שעות – הסריקה ב־GitHub אולי הפסיקה לרוץ.`; t.hidden = false; }
    }, 1500);
  }
  function feed() {
    if (cache && Date.now() - at < 4 * 60e3) return Promise.resolve(cache);
    if (pending) return pending;
    pending = fetch(SRC + '?t=' + Date.now(), { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error('feed ' + r.status); return r.json() })
      .then(j => { cache = j; at = Date.now(); keep(j); warn(j); return j })
      .catch(e => { const c = cache || kept(); if (c) { cache = c; at = Date.now() - 3 * 60e3; warn(c); return c } throw e })
      .finally(() => { pending = null });
    return pending;
  }
  const unavailable = () => { const e = new Error('not available in the app'); e.code = 'server_unavailable'; return e };
  const mcp = {
    async callTool(server, tool, args) {
      const m = String(args && args.url || '').match(/\/v8\/finance\/chart\/([^?#]+)/);
      if (!m) throw unavailable();
      const tf = TF[(args.data || {}).interval];
      if (!tf) throw unavailable();
      const f = await feed();
      const r = f.d && f.d[decodeURIComponent(m[1])] && f.d[decodeURIComponent(m[1])][tf];
      if (!r) throw unavailable();
      return { payload: { chart: { result: [r] } } };
    }
  };
  window.claude = { use: n => n === 'mcp' ? Promise.resolve(mcp) : Promise.reject(new Error('n/a')) };
})();
