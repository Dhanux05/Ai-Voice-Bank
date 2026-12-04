/* charts.js - small dependency-free SVG charts shared by the customer app and the admin panel.
   Months come from the API as "YYYY-MM"; labels are formatted in the viewer's language. */
(function () {
  const A = (window.App = window.App || {});
  const GREEN = "#0b5d4b", BRASS = "#d9a84e", GRID = "#e6ebe9", INK = "#6b7b76";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* Top of the axis, chosen so that all four gridline steps are round numbers (1, 1.5, 2, 2.5, 3, 4, 5 x 10^n). */
  function niceMax(v) {
    if (!(v > 0)) return 1000;
    const raw = v / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 10].find((x) => f <= x + 1e-9) || 10;
    return step * p * 4;
  }
  function short(v) {
    return v >= 1e7 ? (v / 1e7).toFixed(1).replace(/\.0$/, "") + "Cr" : v >= 1e5 ? (v / 1e5).toFixed(1).replace(/\.0$/, "") + "L" : v >= 1e3 ? (v / 1e3).toFixed(v % 1e3 ? 1 : 0).replace(/\.0$/, "") + "k" : String(Math.round(v));
  }
  function monthLabel(key, locale, withYear) {
    const [y, m] = key.split("-").map(Number);
    try { return new Date(y, m - 1, 1).toLocaleDateString(locale || "en-IN", withYear ? { month: "short", year: "numeric" } : { month: "short" }); } catch (e) { return key; }
  }

  /* One chart, two modes: "stack" (series piled up in one column) or "group" (side by side).
     series: [{ key, label, color }], months: [{ month, <key>: number }]. Returns an SVG string, or "" if all zero. */
  function draw(months, series, o) {
    o = o || {};
    const stack = o.mode !== "group", W = o.width || 420, H = o.height || 240, L = 40, R = 6, T = 10, B = 26;
    const totals = months.map((m) => (stack ? series.reduce((a, s) => a + (Number(m[s.key]) || 0), 0) : Math.max.apply(null, series.map((s) => Number(m[s.key]) || 0))));
    if (!totals.some((v) => v > 0)) return "";
    const max = niceMax(Math.max.apply(null, totals)), cw = (W - L - R) / months.length, ch = H - T - B, money = o.money || ((n) => "₹" + Math.round(n));
    let g = "";
    for (let i = 0; i <= 4; i++) {
      const y = T + ch - (ch * i) / 4;
      g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '" stroke="' + GRID + '"/><text x="' + (L - 6) + '" y="' + (y + 3.5) + '" text-anchor="end" font-size="10" fill="' + INK + '">' + short((max * i) / 4) + "</text>";
    }
    months.forEach((m, i) => {
      const slot = L + i * cw, label = monthLabel(m.month, o.locale), full = monthLabel(m.month, o.locale, true);
      const tip = full + "\n" + series.map((s) => s.label + ": " + money(Number(m[s.key]) || 0)).join("\n");
      if (stack) {
        const w = cw * 0.64, x = slot + (cw - w) / 2;
        let y = T + ch;
        series.forEach((s, k) => {
          const v = Number(m[s.key]) || 0, h = (v / max) * ch;
          if (h > 0) { y -= h; g += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + s.color + '"' + (k === series.length - 1 ? ' rx="3"' : "") + "></rect>"; }
        });
      } else {
        const gw = cw * 0.8, w = gw / series.length, x0 = slot + (cw - gw) / 2;
        series.forEach((s, k) => {
          const v = Number(m[s.key]) || 0, h = Math.max(v ? 2 : 0, (v / max) * ch);
          if (h > 0) g += '<rect x="' + (x0 + k * w + 1).toFixed(1) + '" y="' + (T + ch - h).toFixed(1) + '" width="' + (w - 2).toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + s.color + '" rx="2.5"></rect>';
        });
      }
      g += '<rect x="' + slot.toFixed(1) + '" y="' + T + '" width="' + cw.toFixed(1) + '" height="' + ch + '" fill="transparent"><title>' + esc(tip) + "</title></rect>";
      g += '<text x="' + (slot + cw / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="10" fill="' + INK + '">' + esc(label) + "</text>";
    });
    return '<svg class="chart chart--loan" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.aria || "") + '" style="width:100%;height:auto;display:block;overflow:visible">' + g + "</svg>";
  }

  function legend(series) {
    return '<div class="chart-key" style="display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:10px;font-size:.84rem">' +
      series.map((s) => '<span style="display:inline-flex;align-items:center;gap:7px"><i style="width:11px;height:11px;border-radius:3px;background:' + s.color + ';display:inline-block"></i>' + esc(s.label) + "</span>").join("") + "</div>";
  }

  /* Ring showing how much of the total has been repaid. */
  function ring(paid, remaining, o) {
    o = o || {};
    const total = paid + remaining, R = 62, C = 2 * Math.PI * R, pct = total ? paid / total : 0;
    return '<div class="donut" style="position:relative;width:160px;height:160px;margin:0 auto"><svg viewBox="0 0 160 160" width="160" height="160" role="img" aria-label="' + esc(o.aria || "") + '">' +
      '<circle cx="80" cy="80" r="' + R + '" fill="none" stroke="' + (total ? BRASS : GRID) + '" stroke-width="17"/>' +
      '<circle cx="80" cy="80" r="' + R + '" fill="none" stroke="' + GREEN + '" stroke-width="17" stroke-dasharray="' + (C * pct).toFixed(1) + " " + C.toFixed(1) + '" transform="rotate(-90 80 80)"/></svg>' +
      '<div style="position:absolute;inset:0;display:grid;place-content:center;text-align:center"><b class="num" style="font-size:1.7rem">' + Math.round(pct * 100) + '%</b><span style="font-size:.76rem;color:' + INK + '">' + esc(o.label || "") + "</span></div></div>";
  }

  A.charts = { draw, legend, ring, short, GREEN, BRASS };
})();
