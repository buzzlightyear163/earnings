// Security-print drawing: guilloche rosettes, borders, stamps and the report certificate.
// Every figure is drawn with SVG attributes (no page CSS), so a copy of the SVG exports as-is.
const Print = (() => {
  const INK = { BEAT: "#0B6E4F", MISS: "#B3262C", IPO: "#24479B", "IN LINE": "#8C6410", "PRE-IPO": "#4B5563", "NO DATA": "#6B6F78", PENDING: "#24479B" };
  const PAPER = "#FBF8EF", TEXT = "#16181D", MUTE = "#62666F", RED = "#B3262C";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function rng(seed) {
    let h = 2166136261 >>> 0;
    for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  }

  // A guilloche rosette unique to the seed (the coin's contract address).
  function rosette(seed, R, detail = 1) {
    const r = rng(seed);
    const paths = [];
    const layers = 3 + (r() > 0.5 ? 1 : 0);
    const N = Math.round(240 * detail);
    for (let l = 0; l < layers; l++) {
      const a = R * (0.93 - l * 0.2);
      const k = 6 + Math.floor(r() * 12);
      const b = a * (0.07 + r() * 0.1);
      const m = 2 + Math.floor(r() * 4);
      const c = b * (0.25 + r() * 0.35);
      const lines = Math.max(6, Math.round((14 + Math.floor(r() * 10)) * detail));
      const spin = r() * Math.PI * 2;
      for (let i = 0; i < lines; i++) {
        const ph = (i / lines) * (Math.PI * 2 / k);
        let d = "";
        for (let s = 0; s <= N; s++) {
          const t = (s / N) * Math.PI * 2;
          const rad = a + b * Math.sin(k * (t + ph) + spin) + c * Math.sin(m * t + i * 0.35);
          d += (s ? "L" : "M") + (rad * Math.cos(t)).toFixed(1) + " " + (rad * Math.sin(t)).toFixed(1);
        }
        paths.push({ d: d + "Z", w: l === 0 ? 0.55 : 0.45, o: l === 0 ? 0.9 : 0.75 });
      }
    }
    // Centre star: an epicycloid drawn in a few rotated copies.
    const q = 5 + Math.floor(r() * 7), a0 = R * 0.2, b0 = R * (0.07 + r() * 0.05), copies = Math.max(3, Math.round(6 * detail));
    for (let j = 0; j < copies; j++) {
      const rot = (j / copies) * (Math.PI * 2 / q);
      let d = "";
      for (let s = 0; s <= N; s++) {
        const t = (s / N) * Math.PI * 2;
        const x = a0 * Math.cos(t) + b0 * Math.cos(q * t), y = a0 * Math.sin(t) - b0 * Math.sin(q * t);
        const xr = x * Math.cos(rot) - y * Math.sin(rot), yr = x * Math.sin(rot) + y * Math.cos(rot);
        d += (s ? "L" : "M") + xr.toFixed(1) + " " + yr.toFixed(1);
      }
      paths.push({ d: d + "Z", w: 0.5, o: 0.85 });
    }
    return paths;
  }

  function rosetteSVG(seed, R, color, detail, cls = "") {
    return rosette(seed, R, detail).map((p, i) =>
      `<path d="${p.d}" fill="none" stroke="${color}" stroke-width="${p.w}" stroke-opacity="${p.o}" pathLength="1"${cls ? ` class="${cls}" style="--i:${i}"` : ""}/>`).join("");
  }

  function stamp(status, sub, w = 280, h = 116, uid = "s") {
    const c = INK[status] || MUTE;
    const word = status === "IN LINE" ? "IN LINE" : status === "PRE-IPO" ? "PRE-IPO" : status === "NO DATA" ? "NO DATA" : status;
    const fs = word.length > 5 ? 50 : 66;
    return `<g>
      <defs><filter id="ink-${uid}" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="11" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.1 1.45" result="sp"/>
        <feComposite in="SourceGraphic" in2="sp" operator="in" result="ink"/>
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="wob"/>
        <feDisplacementMap in="ink" in2="wob" scale="3"/>
      </filter></defs>
      <g filter="url(#ink-${uid})">
        <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="9" fill="none" stroke="${c}" stroke-width="7"/>
        <rect x="${-w / 2 + 11}" y="${-h / 2 + 11}" width="${w - 22}" height="${h - 22}" rx="5" fill="none" stroke="${c}" stroke-width="2"/>
        <text x="0" y="${sub ? 10 : 22}" text-anchor="middle" fill="${c}" font-family="'Bodoni Moda', Didot, Georgia, serif" font-weight="800" font-size="${fs}" letter-spacing="5">${esc(word)}</text>
        ${sub ? `<text x="0" y="38" text-anchor="middle" fill="${c}" font-family="Geist, 'Helvetica Neue', Arial, sans-serif" font-weight="600" font-size="14" letter-spacing="1.6">${esc(sub)}</text>` : ""}
      </g></g>`;
  }

  function strip(vals, color, x, y, w, h) {
    const max = Math.max(...vals, 1e-9), n = vals.length, step = w / n, bw = step * 0.62;
    let s = "";
    vals.forEach((v, i) => {
      const bh = Math.max(1, (v / max) * h);
      const today = i >= n / 2;
      s += `<rect x="${(x + i * step).toFixed(1)}" y="${(y + h - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${today ? color : TEXT}" fill-opacity="${today ? 0.9 : 0.16}"/>`;
    });
    return s;
  }

  const usd = v => v == null ? "—" : v >= 1e9 ? "$" + (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(v >= 1e5 ? 0 : 1) + "K" : "$" + v.toFixed(0);
  const sol = v => v == null ? "—" : v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v >= 100 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3);
  const eps = v => v == null ? "—" : v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(4) : v.toPrecision(2);
  const pct = v => (v > 0 ? "+" : "−") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 }) + "%";
  const rate = bps => bps == null ? "—" : (bps / 100).toFixed(2).replace(/0$/, "") + "%";
  const shortCA = ca => ca.slice(0, 6) + "…" + ca.slice(-6);
  const when = ts => new Date(ts).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Stockholm" }).replace(",", "") + " CET";

  function subline(r) {
    if (r.status === "BEAT" || r.status === "MISS" || r.status === "IN LINE") return pct(r.change) + " VS PRIOR 24H";
    if (r.status === "IPO") return "FIRST REPORT";
    if (r.status === "PRE-IPO") return "ON THE CURVE";
    if (r.status === "PENDING") return "FILES AT LAUNCH";
    return "";
  }

  // Engraved frame: guilloche band, fine rules, microtext and corner medallions.
  function frame(W, H, c, uid, sym, ca) {
    const micro = (`EVERY COIN REPORTS EARNINGS   ${sym}   `).repeat(Math.ceil((W + H) / 120));
    const corner = (x, y) => `<g transform="translate(${x} ${y})"><circle r="24" fill="${PAPER}" stroke="${c}" stroke-width="1"/>${rosetteSVG(ca + x + y, 20, c, 0.35)}</g>`;
    return `<defs>
    <pattern id="bg-${uid}" width="16" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(24)"><path d="M0 4.5 Q4 1 8 4.5 T16 4.5" fill="none" stroke="${c}" stroke-width=".4" stroke-opacity=".2"/></pattern>
    <pattern id="band-${uid}" width="18" height="12" patternUnits="userSpaceOnUse"><path d="M0 6 Q4.5 0 9 6 T18 6" fill="none" stroke="${c}" stroke-width=".7"/><path d="M0 6 Q4.5 12 9 6 T18 6" fill="none" stroke="${c}" stroke-width=".7"/><path d="M0 3 Q4.5 9 9 3 T18 3" fill="none" stroke="${c}" stroke-width=".35"/></pattern>
    <path id="mt-${uid}" d="M 51 51 H ${W - 51} V ${H - 51} H 51 Z"/>
  </defs>
  <rect width="${W}" height="${H}" rx="6" fill="${PAPER}"/>
  <rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="url(#bg-${uid})"/>
  <path d="M14 14H${W - 14}V${H - 14}H14Z M40 40V${H - 40}H${W - 40}V40Z" fill="url(#band-${uid})" fill-rule="evenodd"/>
  <rect x="14" y="14" width="${W - 28}" height="${H - 28}" fill="none" stroke="${c}" stroke-width="1.6"/>
  <rect x="40" y="40" width="${W - 80}" height="${H - 80}" fill="none" stroke="${c}" stroke-width="1.1"/>
  <rect x="45" y="45" width="${W - 90}" height="${H - 90}" fill="none" stroke="${c}" stroke-width=".5"/>
  <rect x="57" y="57" width="${W - 114}" height="${H - 114}" fill="${PAPER}" fill-opacity=".55" stroke="${c}" stroke-width=".5"/>
  <text font-family="Geist, Arial, sans-serif" font-size="6.2" letter-spacing=".9" fill="${c}" fill-opacity=".7"><textPath href="#mt-${uid}">${esc(micro)}</textPath></text>
  ${corner(40, 40)}${corner(W - 40, 40)}${corner(40, H - 40)}${corner(W - 40, H - 40)}`;
  }

  function parts(r) {
    const c = INK[r.status] || MUTE;
    const sym = "$" + r.sym;
    const pending = r.status === "PENDING";
    let change;
    if (r.change != null) change = `<tspan fill="${c}" font-weight="600">${pct(r.change)} on the prior 24 hours</tspan><tspan fill="${MUTE}"> (${sol(r.revenuePrev)} SOL)</tspan>`;
    else if (r.status === "IPO") change = `<tspan fill="${c}" font-weight="600">First report</tspan><tspan fill="${MUTE}"> since listing ${Math.max(1, Math.round(r.ageH))}h ago</tspan>`;
    else if (pending) change = `<tspan fill="${c}" font-weight="600">First report</tspan><tspan fill="${MUTE}"> files the day ${esc(sym)} lists</tspan>`;
    else if (r.status === "PRE-IPO") change = `<tspan fill="${c}" font-weight="600">Pre-IPO</tspan><tspan fill="${MUTE}"> still on the bonding curve</tspan>`;
    else change = `<tspan fill="${MUTE}">No prior-day comparison this period</tspan>`;
    const revenue = pending ? `<tspan>Pending</tspan>` : `${esc(sol(r.revenue))}<tspan font-size="0.35em" letter-spacing="1" dx="10">SOL</tspan>`;
    const trades = r.holders == null ? (r.trades24 ? (r.trades24 / 1000).toFixed(1) + "K" : "—") : (r.holders > 0 ? "+" : "") + r.holders;
    const figs = [[usd(r.volume), "Volume"], [usd(r.mcap), "Market cap"], [rate(r.bps), "Creator fee"], [trades, r.holders == null ? "Trades" : "New holders"]];
    const name = r.name && r.name.length > 30 ? r.name.slice(0, 29) + "…" : r.name;
    const hr = r.hourlyRev && r.hourlyRev.length === 48 ? r.hourlyRev : new Array(48).fill(0);
    const noHours = !pending && !hr.some(v => v > 0);
    return { c, sym, change, revenue, figs, name, hr, pending, noHours };
  }
  const T = (x, y, size, txt, o = "") => `<text x="${x}" y="${y}" font-size="${size}" ${o}>${txt}</text>`;
  const SANS = `font-family="Geist, Arial, sans-serif"`, SERIF = `font-family="'Bodoni Moda', Didot, Georgia, serif"`;
  const medallion = (r, c, R, g) => `${rosetteSVG(r.ca, R, c, 1, g)}
    <circle r="${R * 0.42}" fill="${PAPER}" stroke="${c}" stroke-width="1.3"/><circle r="${R * 0.375}" fill="none" stroke="${c}" stroke-width=".5"/>
    <text y="${-R * 0.12}" text-anchor="middle" fill="${MUTE}" ${SANS} font-size="${R * 0.085}" letter-spacing="1.5">EPS</text>
    <text y="${R * 0.11}" text-anchor="middle" fill="${TEXT}" ${SERIF} font-weight="600" font-size="${R * (eps(r.eps).length > 6 ? 0.17 : 0.215)}">${esc(eps(r.eps))}</text>
    <text y="${R * 0.235}" text-anchor="middle" fill="${MUTE}" ${SANS} font-size="${R * 0.066}">SOL per 1M tokens</text>`;

  // The report certificate, 1200 x 675 (the size X shows best).
  function certificate(r, uid = "c", animate = false) {
    const W = 1200, H = 675, P = parts(r), c = P.c, g = animate ? "gl" : "";
    const tsize = Math.min(104, Math.floor(560 / Math.max(4, P.sym.length * 0.66)));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(P.sym)} earnings report: ${esc(r.status)}">
  ${frame(W, H, c, uid, P.sym, r.ca)}
  <g transform="translate(905 290)">${medallion(r, c, 172, g)}</g>
  ${T(86, 104, 17, `Report of earnings, 24 hours ended ${esc(when(r.periodEnd))}`, `fill="${MUTE}" ${SANS}`)}
  ${T(1114, 104, 17, `No. ${esc(shortCA(r.ca))}`, `text-anchor="end" fill="${RED}" font-family="'Geist Mono', Menlo, monospace" letter-spacing="1.2"`)}
  ${T(82, 202, tsize, esc(P.sym), `fill="${TEXT}" ${SERIF} font-weight="600" letter-spacing="-1"`)}
  ${T(86, 240, 20, esc(P.name), `fill="${MUTE}" ${SANS}`)}
  ${T(86, 294, 16.5, "Revenue from creator fees", `fill="${MUTE}" ${SANS}`)}
  ${T(80, 380, P.pending ? 80 : 106, P.revenue, `fill="${TEXT}" ${SERIF} font-weight="600" letter-spacing="-2"`)}
  ${T(86, 420, 20, P.change, `${SANS}`)}
  ${P.noHours ? T(86, 486, 15, "Hour-by-hour figures were not available for this period.", `fill="${MUTE}" ${SANS}`) : strip(P.hr, c, 86, 446, 548, 52)}
  <line x1="86" y1="499" x2="634" y2="499" stroke="${TEXT}" stroke-opacity=".25"/>
  ${P.noHours ? "" : T(86, 518, 13, "Prior 24h, by hour", `fill="${MUTE}" ${SANS}`) + T(360, 518, 13, "This period", `fill="${MUTE}" ${SANS}`)}
  <line x1="86" y1="544" x2="1114" y2="544" stroke="${TEXT}" stroke-opacity=".22"/>
  ${P.figs.map((f, i) => T(86 + i * 196, 584, 27, esc(f[0]), `fill="${TEXT}" ${SANS} font-weight="600"`) + T(86 + i * 196, 607, 14.5, esc(f[1]), `fill="${MUTE}" ${SANS}`)).join("")}
  ${T(904, 584, 46, "The AI CFO", `fill="${TEXT}" font-family="'Mrs Saint Delafield', 'Brush Script MT', cursive"`)}
  <line x1="898" y1="592" x2="1114" y2="592" stroke="${TEXT}" stroke-opacity=".5"/>
  ${T(900, 608, 13, "Chief financial officer, Earnings", `fill="${MUTE}" ${SANS}`)}
  <g transform="translate(982 446) rotate(-8)"${animate ? ' class="st"' : ""}>${stamp(r.status, subline(r), 280, 116, uid)}</g>
</svg>`;
  }

  // Portrait certificate for phones, 720 x 1120.
  function portrait(r, uid = "p", animate = false) {
    const W = 720, H = 1120, P = parts(r), c = P.c, g = animate ? "gl" : "";
    const tsize = Math.min(118, Math.floor(560 / Math.max(4, P.sym.length * 0.66)));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(P.sym)} earnings report: ${esc(r.status)}">
  ${frame(W, H, c, uid, P.sym, r.ca)}
  ${T(84, 112, 19, "Report of earnings, 24 hours ended", `fill="${MUTE}" ${SANS}`)}
  ${T(84, 140, 19, esc(when(r.periodEnd)), `fill="${TEXT}" ${SANS} font-weight="500"`)}
  ${T(636, 112, 19, `No. ${esc(r.ca.slice(0, 4) + "…" + r.ca.slice(-4))}`, `text-anchor="end" fill="${RED}" font-family="'Geist Mono', Menlo, monospace" letter-spacing="1"`)}
  ${T(78, 262, tsize, esc(P.sym), `fill="${TEXT}" ${SERIF} font-weight="600" letter-spacing="-1"`)}
  ${T(84, 304, 24, esc(P.name), `fill="${MUTE}" ${SANS}`)}
  <g transform="translate(360 500)">${medallion(r, c, 150, g)}</g>
  ${T(84, 700, 21, "Revenue from creator fees", `fill="${MUTE}" ${SANS}`)}
  ${T(78, 796, P.pending ? 84 : 112, P.revenue, `fill="${TEXT}" ${SERIF} font-weight="600" letter-spacing="-2"`)}
  ${T(84, 840, 22, P.change, `${SANS}`)}
  ${P.noHours ? T(84, 906, 17, "Hour-by-hour figures were not available.", `fill="${MUTE}" ${SANS}`) : strip(P.hr, c, 84, 866, 552, 56)}
  <line x1="84" y1="923" x2="636" y2="923" stroke="${TEXT}" stroke-opacity=".25"/>
  <line x1="84" y1="950" x2="636" y2="950" stroke="${TEXT}" stroke-opacity=".22"/>
  ${P.figs.map((f, i) => T(84 + i * 140, 990, 26, esc(f[0]), `fill="${TEXT}" ${SANS} font-weight="600"`) + T(84 + i * 140, 1014, 15, esc(f[1]), `fill="${MUTE}" ${SANS}`)).join("")}
  ${T(84, 1046, 15, "Signed, The AI CFO", `fill="${MUTE}" ${SANS}`)}
  <g transform="translate(486 640) rotate(-9)"${animate ? ' class="st"' : ""}>${stamp(r.status, subline(r), 280, 116, uid)}</g>
</svg>`;
  }

  // Small rosette for the calendar.
  function seal(r, size = 44) {
    const c = INK[r.status] || MUTE;
    return `<svg viewBox="-24 -24 48 48" width="${size}" height="${size}" aria-hidden="true">${rosetteSVG(r.ca, 22, c, 0.32)}<circle r="6.5" fill="${PAPER}" stroke="${c}" stroke-width=".8"/></svg>`;
  }
  function miniStrip(vals, status, w = 120, h = 28) {
    const c = INK[status] || MUTE;
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${strip(vals && vals.length === 48 ? vals : new Array(48).fill(0), c, 0, 0, w, h)}</svg>`;
  }

  return { INK, certificate, portrait, seal, miniStrip, stamp, rosetteSVG, fmt: { usd, sol, eps, pct, rate, shortCA, when }, esc };
})();
window.Print = Print;
