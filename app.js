// EARNINGS front end.
{
  const $ = s => document.querySelector(s);
  const { fmt, esc, INK } = Print;
  const KEY = "earnings:register:v2";
  const ORDER = { BEAT: 0, "IN LINE": 1, IPO: 2, MISS: 3, "PRE-IPO": 4, "NO DATA": 5 };
  const state = { list: [], current: null, live: false, tab: "all", filing: false };
  const phone = matchMedia("(max-width: 600px)");

  // ---------- data ----------
  function sortList(list) {
    return [...list].sort((a, b) => {
      if (ORDER[a.status] !== ORDER[b.status]) return ORDER[a.status] - ORDER[b.status];
      if (a.status === "BEAT" || a.status === "MISS" || a.status === "IN LINE") return b.change - a.change;
      return (b.revenue || 0) - (a.revenue || 0);
    });
  }
  function upsert(r) {
    const i = state.list.findIndex(x => x.ca === r.ca);
    if (i >= 0) state.list[i] = r; else state.list.push(r);
    state.list = sortList(state.list);
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), list: state.list })); } catch {}
  }
  function load() {
    try {
      const x = JSON.parse(localStorage.getItem(KEY) || "null");
      if (x && Date.now() - x.t < 15 * 60e3 && x.list?.length) return x.list;
    } catch {}
    return null;
  }

  // ---------- hero certificate ----------
  function showReport(r, animate = true) {
    state.current = r;
    const fig = $("#cert");
    fig.innerHTML = phone.matches ? Print.portrait(r, "hero", animate) : Print.certificate(r, "hero", animate);
    fig.dataset.status = r.status;
    $("#callText").textContent = r.call?.text || "";
    const g = $("#guide");
    if (r.call?.low != null) { g.hidden = false; g.textContent = `Guidance ${r.call.low.toFixed(1)} to ${r.call.high.toFixed(1)} SOL for the next 24 hours`; }
    else g.hidden = true;
    $("#callWho").textContent = `$${r.sym} earnings call`;
    document.title = `$${r.sym} ${r.status === "IPO" ? "files its first report" : r.status.toLowerCase()} — Earnings`;
    const u = new URL(location.href);
    u.searchParams.set("ca", r.ca);
    history.replaceState(null, "", u);
    renderChips();
  }
  function filingState(ca) {
    $("#cert").innerHTML = `<div class="filing"><svg viewBox="-200 -200 400 400" aria-hidden="true">${Print.rosetteSVG(ca, 170, "#16181D", 0.6, "gl loop")}</svg><p>Filing the report for ${esc(fmt.shortCA(ca))}<br><span>Reading trades on chain</span></p></div>`;
    $("#callText").textContent = "The AI CFO is reading the coin's last 48 hours of trading.";
    $("#guide").hidden = true;
  }
  async function file(ca, fromRegister) {
    ca = (ca || "").trim();
    const status = $("#status");
    if (!ca) { status.textContent = "Paste a contract address to file a report."; return; }
    const known = state.list.find(x => x.ca === ca);
    if (known && (fromRegister || !state.live)) { showReport(known); status.textContent = ""; return; }
    if (!state.live) { status.textContent = "Live filing runs on the site. This preview shows today's register."; return; }
    if (state.filing) return;
    state.filing = true; status.textContent = "";
    $("#fileBtn").disabled = true; $("#fileBtn").textContent = "Filing…";
    filingState(ca);
    try {
      const r = await Engine.report(ca, null, { priority: true });
      r.call = Engine.cfoCall(r);
      showReport(r);
      upsert(r); save(); renderRegister(); renderTape();
      $("#cert").scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (e) {
      status.textContent = e.message.includes("Solana") || e.message.includes("market") ? e.message : "That report couldn't be filed: " + e.message;
      if (state.current) showReport(state.current, false);
    } finally {
      state.filing = false; $("#fileBtn").disabled = false; $("#fileBtn").textContent = "File report";
    }
  }

  // ---------- register ----------
  const tabs = {
    all: { label: "All reports", f: () => true },
    beats: { label: "Beats", f: r => r.status === "BEAT" || r.status === "IN LINE" },
    misses: { label: "Misses", f: r => r.status === "MISS" },
    ipos: { label: "IPOs", f: r => r.status === "IPO" }
  };
  function renderTabs() {
    $("#tabs").innerHTML = Object.entries(tabs).map(([k, t]) => {
      const n = state.list.filter(t.f).length;
      return `<button role="tab" aria-selected="${k === state.tab}" data-tab="${k}">${t.label}<span>${n}</span></button>`;
    }).join("");
  }
  function changeCell(r) {
    if (r.change == null) return `<span class="soft">${r.status === "IPO" ? "First report" : "—"}</span>`;
    return r.change > 0 ? `<span class="up">+${fmt.pct(r.change).slice(1)}</span>` : `<span class="dn">(${Math.abs(r.change).toFixed(0)}%)</span>`;
  }
  function renderRegister() {
    renderTabs();
    let rows = state.list.filter(tabs[state.tab].f);
    if (state.tab === "misses") rows = rows.sort((a, b) => a.change - b.change);
    $("#rows").innerHTML = rows.length ? rows.map(r => `<tr data-ca="${esc(r.ca)}" tabindex="0">
      <td class="seal">${Print.seal(r)}</td>
      <td class="coin"><b>$${esc(r.sym)}</b><span>${esc(r.name)}</span>${r.botHeavy ? '<em>Bot-heavy volume</em>' : ""}</td>
      <td class="num">${fmt.sol(r.revenue)} <small>SOL</small></td>
      <td class="num">${changeCell(r)}</td>
      <td class="spark">${Print.miniStrip(r.hourlyRev, r.status)}</td>
      <td class="num">${fmt.eps(r.eps)}</td>
      <td class="num">${fmt.usd(r.mcap)}</td>
      <td class="res"><span class="mini" style="color:${INK[r.status]}">${esc(r.status)}</span></td>
    </tr>`).join("") : `<tr class="empty"><td colspan="8">${state.live ? "Filing reports, the first rows appear in a few seconds." : "No coins in this column today."}</td></tr>`;
    $("#count").textContent = state.list.length;
  }
  function renderTape() {
    const items = state.list.slice(0, 16).map(r => {
      const c = r.change == null ? (r.status === "IPO" ? "first report" : "") : (r.change > 0 ? "▲ " : "▼ ") + fmt.pct(r.change);
      const k = r.status === "BEAT" ? "up" : r.status === "MISS" ? "dn" : "ip";
      return `<span class="tk"><b>$${esc(r.sym)}</b>${fmt.sol(r.revenue)} SOL<span class="${k}">${c}</span><i class="${k}">${esc(r.status)}</i></span>`;
    }).join("");
    $("#tape").innerHTML = items + items;
    const sp = state.list[0]?.solUsd;
    if (sp) $("#solPx").textContent = "$" + sp.toFixed(2);
  }
  function renderChips() {
    const pick = state.list.filter(r => r.ca !== state.current?.ca).slice(0, 4);
    $("#chips").innerHTML = pick.map(r => `<button type="button" data-ca="${esc(r.ca)}"><i style="background:${INK[r.status]}"></i>$${esc(r.sym)}</button>`).join("");
  }

  // ---------- live ----------
  async function goLive() {
    try {
      const t = await Engine.trending(16);
      if (!t.length) throw new Error("no live data");
      state.live = true;
      $("#mode").innerHTML = '<i class="dot"></i>Live';
      const queue = t.filter(x => !state.list.some(r => r.ca === x.mint && Date.now() - r.periodEnd < 15 * 60e3));
      for (const x of queue) {
        try {
          const r = await Engine.report(x.mint, x.ps);
          r.call = Engine.cfoCall(r);
          upsert(r); renderRegister(); renderTape(); renderChips(); save();
        } catch {}
      }
      $("#asof").textContent = "Filed live from chain, updated " + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      state.live = false;
      $("#mode").innerHTML = '<i class="dot off"></i>Snapshot';
    }
  }

  // ---------- share ----------
  async function fontCSS() {
    const url = "https://fonts.googleapis.com/css2?family=Bodoni+Moda:opsz,wght@6..96,600;6..96,800&family=Geist:wght@400;600&family=Geist+Mono&family=Mrs+Saint+Delafield&display=swap";
    let css = await (await fetch(url)).text();
    const urls = [...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))];
    await Promise.all(urls.map(async u => {
      const b = await (await fetch(u)).blob();
      const d = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
      css = css.split(u).join(d);
    }));
    return css;
  }
  async function cardPNG() {
    const r = state.current;
    let svg = Print.certificate(r, "x", false);
    try { svg = svg.replace("<defs>", `<defs><style>${await fontCSS()}</style>`); } catch {}
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await img.decode();
    const cv = document.createElement("canvas");
    cv.width = 2400; cv.height = 1350;
    cv.getContext("2d").drawImage(img, 0, 0, 2400, 1350);
    return new Promise(res => cv.toBlob(res, "image/png"));
  }
  async function openCard() {
    const dlg = $("#cardDlg");
    $("#cardImg").removeAttribute("src");
    $("#cardNote").textContent = "Printing the card…";
    dlg.showModal();
    try {
      const blob = await cardPNG();
      const url = URL.createObjectURL(blob);
      $("#cardImg").src = url;
      const a = $("#cardDl");
      a.href = url; a.download = `earnings-${state.current.sym}.png`;
      $("#cardNote").textContent = "Download it, or press and hold the image to save it.";
    } catch (e) {
      $("#cardNote").textContent = "The card couldn't be printed here. Try it on the site.";
    }
  }
  function shareX() {
    const r = state.current;
    const line = r.change != null ? `$${r.sym} ${r.status === "BEAT" ? "beat" : r.status === "MISS" ? "missed" : "came in line"}: ${fmt.sol(r.revenue)} SOL revenue, ${fmt.pct(r.change)} on the day.`
      : `$${r.sym} filed its first report: ${fmt.sol(r.revenue)} SOL in creator fees.`;
    const u = new URL(location.href); u.searchParams.set("ca", r.ca);
    const a = $("#xLink");
    a.href = "https://x.com/intent/post?text=" + encodeURIComponent(line + "\n\n" + u.toString());
  }
  async function copyLink(btn) {
    try { await navigator.clipboard.writeText(location.href); btn.textContent = "Link copied"; }
    catch { btn.textContent = "Copy failed"; }
    setTimeout(() => btn.textContent = "Copy link", 1600);
  }

  // ---------- wire up ----------
  $("#fileForm").addEventListener("submit", e => { e.preventDefault(); file($("#ca").value); });
  $("#chips").addEventListener("click", e => { const b = e.target.closest("button[data-ca]"); if (b) file(b.dataset.ca, true); });
  $("#tabs").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) { state.tab = b.dataset.tab; renderRegister(); } });
  const pickRow = e => { const tr = e.target.closest("tr[data-ca]"); if (!tr) return; file(tr.dataset.ca, true); $("#top").scrollIntoView({ behavior: "smooth" }); };
  $("#rows").addEventListener("click", pickRow);
  $("#rows").addEventListener("keydown", e => { if (e.key === "Enter") pickRow(e); });
  $("#saveCard").addEventListener("click", openCard);
  $("#xLink").addEventListener("pointerdown", shareX);
  $("#xLink").addEventListener("focus", shareX);
  $("#copyLink").addEventListener("click", e => copyLink(e.currentTarget));
  $("#cardClose").addEventListener("click", () => $("#cardDlg").close());
  phone.addEventListener("change", () => state.current && showReport(state.current, false));

  // ---------- start ----------
  const cached = load();
  state.list = sortList(cached || window.SNAPSHOT?.list || []);
  state.list.forEach(r => { if (!r.call) r.call = Engine.cfoCall(r); });
  $("#asof").textContent = cached ? "Filed from chain, saved in this browser" : `Snapshot filed ${window.SNAPSHOT?.at || ""}. The live site refiles every visit.`;
  const want = new URLSearchParams(location.search).get("ca");
  const first = state.list.find(r => r.ca === want) || state.list.find(r => r.status === "BEAT") || state.list[0];
  if (first) showReport(first);
  renderRegister(); renderTape();
  const own = $("#ownCert");
  if (own) own.innerHTML = Print.certificate({
    ca: "EARNINGS1111111111111111111111111111111pump", sym: "EARNINGS", name: "Earnings", status: "PENDING", ageH: 1,
    revenue: null, revenuePrev: null, change: null, eps: null, bps: null, mcap: null, volume: null, trades24: null,
    hourlyRev: new Array(48).fill(0), periodEnd: Date.now(), holders: null
  }, "own", false);
  if (want && !state.list.some(r => r.ca === want)) { goLive().then(() => file(want)); }
  else goLive();
}
