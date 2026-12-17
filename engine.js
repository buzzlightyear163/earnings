// EARNINGS data engine. Runs in the browser, no keys needed.
// Revenue = creator fees, read from pump.fun / PumpSwap trade events on chain.
// Volume per hour from GeckoTerminal, market data from DexScreener.
const Engine = (() => {
  const RPC = "https://solana-rpc.publicnode.com";
  const DS = "https://api.dexscreener.com";
  const GT = "https://api.geckoterminal.com/api/v2";
  const SOL = "So11111111111111111111111111111111111111112";
  const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
  const AMM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
  const TAG = "e445a52e51cb9a1d", BUY = "67f4521f2cf57777", SELL = "3e2f370aa503dc2a", TRADE = "bddb7fd34ee661ee";
  const AL = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const b58d = s => {
    const b = [0];
    for (const c of s) {
      let v = AL.indexOf(c);
      if (v < 0) throw new Error("bad b58");
      for (let j = 0; j < b.length; j++) { v += b[j] * 58; b[j] = v & 255; v >>= 8; }
      while (v) { b.push(v & 255); v >>= 8; }
    }
    for (const c of s) { if (c === "1") b.push(0); else break; }
    return new Uint8Array(b.reverse());
  };
  const b58e = bytes => {
    const d = [0];
    for (const x of bytes) {
      let c = x;
      for (let j = 0; j < d.length; j++) { c += d[j] << 8; d[j] = c % 58; c = (c / 58) | 0; }
      while (c) { d.push(c % 58); c = (c / 58) | 0; }
    }
    let s = "";
    for (const x of bytes) { if (x === 0) s += "1"; else break; }
    return s + d.reverse().map(i => AL[i]).join("");
  };
  const hex = (u, a, b) => { let s = ""; for (let i = a; i < b; i++) s += u[i].toString(16).padStart(2, "0"); return s; };
  const u64 = (u, o) => Number(new DataView(u.buffer, u.byteOffset + o, 8).getBigUint64(0, true));

  async function getJSON(url, opt) {
    const r = await fetch(url, opt);
    if (!r.ok) throw new Error(r.status + " " + url);
    return r.json();
  }
  async function rpc(method, params) {
    for (let k = 0; k < 5; k++) {
      const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (r.status === 429) { await sleep(700 * (k + 1)); continue; }
      const x = await r.json();
      if (x.error) throw new Error(x.error.message);
      return x.result;
    }
    throw new Error("RPC busy");
  }
  // GeckoTerminal allows ~30 calls a minute: space calls out.
  // A report someone asked for skips the background queue.
  let gtNext = 0;
  async function gt(path, priority) {
    for (let k = 0; k < 4; k++) {
      const slot = priority ? Date.now() : Math.max(Date.now(), gtNext);
      if (!priority) gtNext = slot + 2600;
      await sleep(slot - Date.now());
      try { return await getJSON(GT + path, { headers: { accept: "application/json" } }); } catch (e) { gtNext = Date.now() + 6000 * (k + 1); if (priority) await sleep(2500 * (k + 1)); }
    }
    throw new Error("GeckoTerminal busy");
  }

  function events(tx) {
    const out = [];
    for (const g of tx?.meta?.innerInstructions || []) for (const ix of g.instructions) {
      if (!ix.data || (ix.programId !== AMM && ix.programId !== PUMP)) continue;
      let u; try { u = b58d(ix.data); } catch { continue; }
      if (u.length < 24 || hex(u, 0, 8) !== TAG) continue;
      const d = hex(u, 8, 16);
      if (ix.programId === AMM && (d === BUY || d === SELL) && u.length >= 368)
        out.push({ k: "amm", quote: u64(u, 72), pool: b58e(u.slice(128, 160)), bps: u64(u, 352), fee: u64(u, 360) });
      else if (ix.programId === PUMP && d === TRADE && u.length >= 233)
        out.push({ k: "curve", mint: b58e(u.slice(16, 48)), quote: u64(u, 48), bps: u64(u, 217), fee: u64(u, 225) });
    }
    return out;
  }

  // Reads the creator fee rate from the coin's latest trades.
  async function feeRate(addr, mint, kind) {
    const count = {}; let q = 0, f = 0, n = 0, zero = 0, before;
    for (let round = 0; round < 3 && n < 4; round++) {
    const got = await rpc("getSignaturesForAddress", [addr, before ? { limit: 20, before } : { limit: 16 }]);
    if (!got.length) break;
    before = got[got.length - 1].signature;
    const sigs = got.filter(s => !s.err).slice(0, round ? 20 : 12);
    const txs = await Promise.all(sigs.map(s => rpc("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }]).catch(() => null)));
    for (const tx of txs) for (const e of events(tx)) {
      const mine = kind === "amm" ? (e.k === "amm" && e.pool === addr) : (e.k === "curve" && e.mint === mint);
      if (!mine) continue;
      if (e.bps === 0) { zero++; continue; }
      q += e.quote; f += e.fee; n++; count[e.bps] = (count[e.bps] || 0) + 1;
    }
    }
    const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    return { bps: top ? +top[0] : (zero ? 0 : null), trades: n, effective: q ? f / q * 1e4 : null };
  }

  function pickPair(pairs) {
    const sol = (pairs || []).filter(p => p.chainId === "solana" && p.quoteToken?.address === SOL);
    const amm = sol.filter(p => p.dexId === "pumpswap").sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
    const curve = sol.find(p => p.dexId === "pumpfun");
    return { amm, curve, p: amm || curve };
  }

  async function report(ca, pairsIn, opts = {}) {
    ca = ca.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ca)) throw new Error("That doesn't look like a Solana contract address.");
    const pairs = pairsIn || await getJSON(DS + "/tokens/v1/solana/" + ca);
    const { amm, p } = pickPair(pairs);
    if (!p) throw new Error("No pump.fun or PumpSwap market against SOL was found for this address.");
    const now = Date.now();
    const solUsd = +p.priceUsd / +p.priceNative;
    const ageH = p.pairCreatedAt ? (now - p.pairCreatedAt) / 36e5 : null;
    const supply = p.fdv && +p.priceUsd ? p.fdv / +p.priceUsd : 1e9;

    // 48 hourly volume buckets in USD, oldest first; the last bucket is the hour in progress.
    const vol = new Array(48).fill(0);
    let hourly = false;
    if (amm) {
      try {
        const g = await gt(`/networks/solana/pools/${amm.pairAddress}/ohlcv/hour?aggregate=1&limit=49&currency=usd`, opts.priority);
        const cur = Math.floor(now / 36e5) * 3600;
        for (const c of g.data.attributes.ohlcv_list) {
          const i = 47 - Math.round((cur - c[0]) / 3600);
          if (i >= 0 && i < 48) vol[i] += c[5];
        }
        hourly = true;
      } catch (e) { /* fall back to DexScreener totals */ }
    }
    const sum = a => a.reduce((x, y) => x + y, 0);
    const v24 = hourly ? sum(vol.slice(24)) : (p.volume?.h24 || 0);
    if (!hourly && p.volume?.h24) { /* spread DexScreener's daily total evenly so the strip is not empty */ }
    const vPrevRaw = hourly ? sum(vol.slice(0, 24)) : null;

    const fr = await feeRate(amm ? amm.pairAddress : ca, ca, amm ? "amm" : "curve").catch(() => ({ bps: null }));
    const bps = fr.bps;
    const rate = bps == null ? null : bps / 1e4;

    const listed = !!amm;
    // A coin needs two full days on PumpSwap before today can be compared with yesterday.
    const ipo = listed && ageH != null && ageH < 47;
    const rev = rate == null ? null : v24 / solUsd * rate;
    const revPrev = rate == null || ipo || !vPrevRaw ? null : vPrevRaw / solUsd * rate;
    let status, change = null;
    if (rate == null) status = "NO DATA";
    else if (!listed) status = "PRE-IPO";
    else if (ipo) status = "IPO";
    else if (revPrev == null || !hourly) status = "NO DATA";
    else {
      change = (rev / revPrev - 1) * 100;
      status = change > 5 ? "BEAT" : change < -5 ? "MISS" : "IN LINE";
    }
    const tx24 = (p.txns?.h24?.buys || 0) + (p.txns?.h24?.sells || 0);
    const avgTrade = tx24 ? (p.volume?.h24 || 0) / tx24 : null;
    const hourlyRev = rate == null ? vol.map(() => 0) : vol.map(v => v / solUsd * rate);
    const last6 = sum(hourlyRev.slice(42));
    const chg24 = p.priceChange?.h24;
    const r = {
      ca, sym: p.baseToken.symbol, name: p.baseToken.name, image: p.info?.imageUrl || null,
      pool: p.pairAddress, dex: p.dexId, url: p.url,
      solUsd, mcap: p.marketCap || p.fdv || 0, mcapPrev: chg24 != null ? (p.marketCap || 0) / (1 + chg24 / 100) : null,
      priceChange24: chg24, volume: v24, volumePrev: ipo ? null : vPrevRaw,
      trades24: tx24, avgTrade, botHeavy: tx24 > 40000 && avgTrade != null && avgTrade < 25,
      bps, feeTrades: fr.trades || 0, revenue: rev, revenuePrev: revPrev, change, status,
      eps: rev == null ? null : rev / (supply / 1e6), epsPrev: revPrev == null ? null : revPrev / (supply / 1e6),
      supply, ageH, hourlyRev, hourly, last6,
      periodEnd: now, holders: null
    };
    r.call = cfoCall(r);
    return r;
  }

  // The AI CFO's remarks, written from the figures. The guidance is a projection, not a promise.
  function cfoCall(r) {
    const f = (v, d = 1) => v == null ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: v < 10 ? Math.min(d, 2) : d });
    const usd = v => v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(0) + "K" : "$" + v.toFixed(0);
    const rate = r.bps == null ? null : (r.bps / 100).toFixed(2).replace(/0$/, "") + "%";
    const s = [];
    if (r.status === "NO DATA" && r.revenue != null) return { text: `$${r.sym} earned ${f(r.revenue)} SOL in creator fees over the last 24 hours. The hour-by-hour history could not be read, so there is no comparison with the prior day this time.`, low: null, high: null };
    if (r.revenue == null) return { text: "We could not read a creator fee from this coin's recent trades, so revenue is not reported this period.", low: null, high: null };
    if (r.status === "BEAT") s.push(`Revenue came in at ${f(r.revenue)} SOL, up ${f(r.change, 0)}% on the prior day, as volume rose to ${usd(r.volume)}.`);
    else if (r.status === "MISS") s.push(`Revenue fell to ${f(r.revenue)} SOL from ${f(r.revenuePrev)} SOL, down ${f(Math.abs(r.change), 0)}%, on lighter volume of ${usd(r.volume)}.`);
    else if (r.status === "IN LINE") s.push(`Revenue held steady at ${f(r.revenue)} SOL, in line with the prior day, on ${usd(r.volume)} of volume.`);
    else if (r.status === "IPO") s.push(`In its first ${Math.max(1, Math.round(r.ageH))} hours on PumpSwap, $${r.sym} earned ${f(r.revenue)} SOL in creator fees on ${usd(r.volume)} of volume.`);
    else s.push(`Still on the bonding curve, $${r.sym} earned ${f(r.revenue)} SOL in the last 24 hours on ${usd(r.volume)} of volume.`);
    if (rate) s.push(`At a ${usd(r.mcap)} market cap the creator fee is ${rate} of every trade.`);
    if (r.botHeavy) s.push(`The average trade was $${r.avgTrade.toFixed(0)} across ${(r.trades24 / 1000).toFixed(0)}K trades, so a large share of this volume looks automated.`);
    let pace = null;
    if (r.ageH != null && r.ageH < 24 && r.revenue > 0) {
      const daily = r.revenue / Math.max(1, r.ageH) * 24;
      s.push(`Since listing, fees are running at about ${f(daily)} SOL a day.`);
      const mid = daily * 0.5, low = mid * 0.85, high = mid * 1.15;
      s.push(`New listings usually cool off, so we guide for ${f(low)} to ${f(high)} SOL over the next 24 hours.`);
      return { text: s.join(" "), low, high };
    }
    if (r.hourly && r.revenue > 0) {
      pace = (r.last6 * 4) / r.revenue;
      if (pace > 1.25) s.push("The last six hours ran ahead of the daily pace.");
      else if (pace < 0.75) s.push("The last six hours ran well below the daily pace.");
    }
    const k = Math.min(1.6, Math.max(0.35, pace == null ? 0.8 : 0.5 + pace * 0.45));
    const mid = r.revenue * k;
    const low = mid * 0.85, high = mid * 1.15;
    s.push(`We guide for ${f(low)} to ${f(high)} SOL over the next 24 hours.`);
    return { text: s.join(" "), low, high };
  }

  // Today's trending pump.fun coins that trade on PumpSwap.
  async function trending(limit = 14) {
    const addrs = new Set();
    const lists = ["/token-profiles/latest/v1", "/token-boosts/latest/v1", "/token-boosts/top/v1", "/community-takeovers/latest/v1"];
    await Promise.all(lists.map(async l => {
      try { (await getJSON(DS + l)).forEach(x => { if (x.chainId === "solana" && /pump$/.test(x.tokenAddress || "")) addrs.add(x.tokenAddress); }); } catch {}
    }));
    await Promise.all(["pumpswap", "pump", "meme", "ai"].map(async q => {
      try { (await getJSON(DS + "/latest/dex/search?q=" + q)).pairs.forEach(p => { if (p.chainId === "solana" && p.dexId === "pumpswap") addrs.add(p.baseToken.address); }); } catch {}
    }));
    const arr = [...addrs], pairs = [];
    for (let i = 0; i < arr.length; i += 30) {
      try { pairs.push(...await getJSON(DS + "/tokens/v1/solana/" + arr.slice(i, i + 30).join(","))); } catch {}
    }
    const byMint = {};
    for (const p of pairs) (byMint[p.baseToken.address] ||= []).push(p);
    return Object.entries(byMint)
      .map(([mint, ps]) => ({ mint, ps, amm: pickPair(ps).amm }))
      .filter(x => x.amm && (x.amm.volume?.h24 || 0) > 15000 && (x.amm.liquidity?.usd || 0) > 4000)
      .sort((a, b) => b.amm.volume.h24 - a.amm.volume.h24)
      .slice(0, limit);
  }

  return { report, trending, cfoCall };
})();
if (typeof window !== "undefined") window.Engine = Engine;
