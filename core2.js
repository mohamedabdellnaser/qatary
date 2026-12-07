// Network tracking + arrival alarm logic. No DOM. Works in browser (window.QCore) and node.
(function (root) {
  const RAD = Math.PI / 180, KX = Math.cos(27 * RAD) * 111320, KY = 110540;
  const loc = (lat, lon) => [(lon - 31) * KX, (lat - 27) * KY];
  const unloc = p => [p[1] / KY + 27, p[0] / KX + 31];

  class Net {
    constructor(N) {
      this.N = N; this.nodes = N.nodes.map(n => loc(n[0], n[1]));
      this.E = N.edges.map((e, i) => {
        const pts = [this.nodes[e.a]].concat(e.p.map(q => loc(q[0], q[1])), [this.nodes[e.b]]);
        const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
        let x0 = 1e18, x1 = -1e18, y0 = 1e18, y1 = -1e18; pts.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
        return { i, a: e.a, b: e.b, pts, cum, l: cum[cum.length - 1], bb: [x0, y0, x1, y1] };
      });
      this.adj = this.nodes.map(() => []);
      this.E.forEach(e => { this.adj[e.a].push(e); this.adj[e.b].push(e); });
      this.S = N.stations.map((s, i) => { const e = this.E[s.e]; return Object.assign({}, s, { id: i, osm: s.id, off: Math.min(s.o, e.l), p: loc(s.lat, s.lon) }); });
      this.byEdge = this.E.map(() => []); this.S.forEach(s => this.byEdge[s.e].push(s));
      this.byEdge.forEach(a => a.sort((x, y) => x.off - y.off));
      // grid of segments
      this.cell = 2000; this.grid = new Map();
      this.E.forEach(e => { for (let k = 0; k < e.pts.length - 1; k++) {
        const A = e.pts[k], B = e.pts[k + 1];
        const cx0 = Math.floor(Math.min(A[0], B[0]) / this.cell), cx1 = Math.floor(Math.max(A[0], B[0]) / this.cell);
        const cy0 = Math.floor(Math.min(A[1], B[1]) / this.cell), cy1 = Math.floor(Math.max(A[1], B[1]) / this.cell);
        for (let x = cx0; x <= cx1; x++) for (let y = cy0; y <= cy1; y++) { const key = x + ',' + y; let a = this.grid.get(key); if (!a) this.grid.set(key, a = []); a.push([e.i, k]); }
      } });
    }
    pointAt(ei, o) {
      const e = this.E[ei]; o = Math.max(0, Math.min(e.l, o)); let k = 0;
      while (k < e.pts.length - 2 && e.cum[k + 1] < o) k++;
      const t = (o - e.cum[k]) / ((e.cum[k + 1] - e.cum[k]) || 1), A = e.pts[k], B = e.pts[k + 1];
      return [A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])];
    }
    sub(ei, o0, o1) { // points along edge from o0 to o1 (either order), oriented from o0 to o1
      const e = this.E[ei], lo = Math.min(o0, o1), hi = Math.max(o0, o1), out = [this.pointAt(ei, lo)];
      for (let k = 0; k < e.pts.length; k++) if (e.cum[k] > lo + 0.5 && e.cum[k] < hi - 0.5) out.push(e.pts[k]);
      out.push(this.pointAt(ei, hi)); return o1 < o0 ? out.reverse() : out;
    }
    // all candidate snaps within `radius` of point (meters in local coords), best per edge
    snapAll(lat, lon, radius) {
      const p = loc(lat, lon), best = new Map(), r = Math.ceil(radius / this.cell), cx = Math.floor(p[0] / this.cell), cy = Math.floor(p[1] / this.cell);
      for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) {
        const a = this.grid.get(x + ',' + y); if (!a) continue;
        for (const [ei, k] of a) {
          const e = this.E[ei], A = e.pts[k], B = e.pts[k + 1], dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy;
          let t = l2 ? ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
          const d = Math.hypot(A[0] + t * dx - p[0], A[1] + t * dy - p[1]);
          if (d <= radius) { const c = best.get(ei); if (!c || d < c.off) best.set(ei, { e: ei, o: e.cum[k] + t * Math.sqrt(l2), off: d }); }
        }
      }
      return [...best.values()].sort((a, b) => a.off - b.off);
    }
    // shortest route from position P={e,o} to destination D={e,o}. fwd: +1 only toward b, -1 only toward a, 0 either.
    route(P, D, fwd) {
      const E = this.E, nn = this.nodes.length, dist = new Float64Array(nn).fill(1e18), prev = new Array(nn).fill(null);
      const pe = E[P.e], de = E[D.e];
      const heap = []; // simple binary heap of [d,node]
      const push = (d, n) => { heap.push([d, n]); let i = heap.length - 1; while (i > 0) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
      const seeds = [];
      if (fwd >= 0) seeds.push([pe.b, pe.l - P.o, 'b']);
      if (fwd <= 0) seeds.push([pe.a, P.o, 'a']);
      for (const [n, c, side] of seeds) if (c < dist[n]) { dist[n] = c; prev[n] = { start: side }; push(c, n); }
      while (heap.length) { const [d, n] = pop(); if (d > dist[n]) continue;
        for (const e of this.adj[n]) { const m = e.a === n ? e.b : e.a; if (m === n) continue; const nd = d + e.l; if (nd < dist[m]) { dist[m] = nd; prev[m] = { from: n, e: e.i }; push(nd, m); } } }
      let bestC = 1e18, bestEnd = null;
      // same edge direct
      if (P.e === D.e) { const dd = D.o - P.o; if ((fwd === 0 || (fwd > 0 && dd >= 0) || (fwd < 0 && dd <= 0)) && Math.abs(dd) < bestC) { bestC = Math.abs(dd); bestEnd = { same: true }; } }
      const ends = [[de.a, D.o, 'a'], [de.b, de.l - D.o, 'b']];
      for (const [n, c, side] of ends) if (dist[n] + c < bestC) { bestC = dist[n] + c; bestEnd = { node: n, side }; }
      if (!bestEnd) return null;
      // legs: {e, o0, o1}
      const legs = [];
      if (bestEnd.same) legs.push({ e: P.e, o0: P.o, o1: D.o });
      else {
        const chain = []; let n = bestEnd.node;
        while (prev[n] && prev[n].from != null) { chain.push({ e: prev[n].e, to: n, from: prev[n].from }); n = prev[n].from; }
        chain.reverse();
        const startSide = prev[n].start;
        legs.push({ e: P.e, o0: P.o, o1: startSide === 'b' ? pe.l : 0 });
        for (const c of chain) { const e = E[c.e]; legs.push(e.a === c.from ? { e: c.e, o0: 0, o1: e.l } : { e: c.e, o0: e.l, o1: 0 }); }
        legs.push({ e: D.e, o0: bestEnd.side === 'a' ? 0 : de.l, o1: D.o });
      }
      return { dist: bestC, legs: legs.filter(l => Math.abs(l.o1 - l.o0) > 0.01 || legs.length === 1) };
    }
    // stations ahead along a route, with distance from start
    stationsOn(route) {
      const out = []; let acc = 0;
      for (const lg of route.legs) {
        const dirn = lg.o1 >= lg.o0 ? 1 : -1, lo = Math.min(lg.o0, lg.o1), hi = Math.max(lg.o0, lg.o1);
        let arr = this.byEdge[lg.e].filter(s => s.off >= lo - 0.5 && s.off <= hi + 0.5);
        if (dirn < 0) arr = arr.slice().reverse();
        for (const s of arr) out.push({ s, d: acc + Math.abs(s.off - lg.o0) });
        acc += Math.abs(lg.o1 - lg.o0);
      }
      return out;
    }
    routePoints(route) { const pts = []; for (const lg of route.legs) { const a = this.sub(lg.e, lg.o0, lg.o1); for (const p of a) { const q = pts[pts.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5) pts.push(p); } } return pts; }
  }

  const CFG = { maxAcc: 300, goodAcc: 100, offLine: 1500, maxSpeed: 90, relocateAfter: 4, deadReckonMax: 180, staleWarn: 20, stopped: 2.5, speedWin: 90, stopFire: 1500 };

  class Tracker {
    constructor(net, cfg) { this.net = net; this.cfg = Object.assign({}, CFG, cfg || {}); this.dest = null; this.reset(); }
    reset() { this.pos = null; this.lastT = null; this.lastLL = null; this.speed = 0; this.hist = []; this.rejects = 0; this.off = null; this.lastAcc = null; this.rt = null; this.rem = null; this.dirSign = 0; this.reverse = false; this.noRoute = false; }
    setDest(stationId) {
      this.dest = stationId == null ? null : this.net.S[stationId]; this.rt = null; this.rem = null; this.noRoute = false;
      if (this.pos && this.dest) this.recompute();
    }
    recompute() {
      const D = { e: this.dest.e, o: this.dest.off };
      let r = this.net.route(this.pos, D, this.dirSign);
      this.reverse = false;
      if (!r && this.dirSign !== 0) { r = this.net.route(this.pos, D, 0); this.reverse = !!r; }
      if (!r && this.dirSign === 0) r = null;
      this.noRoute = !r; this.rt = r; this.rem = r ? r.dist : null;
      this.stAhead = r ? this.net.stationsOn(r) : [];
    }
    update(fix) { // {lat,lon,acc,t(ms),speed(m/s|null)}
      const c = this.cfg; this.lastAcc = fix.acc;
      if (fix.acc != null && fix.acc > c.maxAcc) return this.state(fix.t);
      const hint = this.pos, cands = this.net.snapAll(fix.lat, fix.lon, Math.max(c.offLine, 50));
      if (!cands.length) { this.off = 99999; return this.state(fix.t); }
      let s = cands[0];
      // junction/parallel ambiguity: prefer candidate on current route corridor, else on current edge, within 40 m of the best
      if (this.rt) { const onRoute = new Set(this.rt.legs.map(l => l.e)); const alt = cands.find(x => x.off <= s.off + 40 && onRoute.has(x.e)); if (alt) s = alt; }
      else if (hint) { const alt = cands.find(x => x.off <= s.off + 40 && x.e === hint.e); if (alt) s = alt; }
      this.off = s.off;
      if (s.off > c.offLine) return this.state(fix.t);
      if (this.lastLL) { // implausible jump check on straight-line motion
        const dt = Math.max(1, (fix.t - this.lastT) / 1000), a = loc(this.lastLL[0], this.lastLL[1]), b = loc(fix.lat, fix.lon);
        const jump = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (jump > c.maxSpeed * dt + (fix.acc || 50) + 800) { this.rejects++; if (this.rejects < c.relocateAfter) return this.state(fix.t); this.hist = []; this.rt = null; this.dirSign = 0; this.speed = 0; }
        this.rejects = 0;
      }
      const prevPos = this.pos; this.pos = { e: s.e, o: s.o }; this.lastT = fix.t; this.lastLL = [fix.lat, fix.lon]; this.lastLLacc = fix.acc;
      this.hist.push({ t: fix.t, e: s.e, o: s.o, ll: loc(fix.lat, fix.lon), acc: fix.acc || 0 });
      while (this.hist.length > 1 && fix.t - this.hist[0].t > c.speedWin * 1000) this.hist.shift();
      // speed: GPS speed when trustworthy, else displacement over window
      const gs = fix.speed;
      if (gs != null && gs >= 0 && (fix.acc == null || fix.acc < 60)) this.speed = this.hist.length < 2 && this.speed === 0 ? gs : 0.5 * this.speed + 0.5 * gs;
      else if (this.hist.length >= 2) {
        const a = this.hist[0], b = this.hist[this.hist.length - 1], dt = (b.t - a.t) / 1000;
        if (dt >= 8) { const dd = Math.hypot(a.ll[0] - b.ll[0], a.ll[1] - b.ll[1]); const noise = Math.max(a.acc, b.acc, 15); const v = dd > noise * 1.5 ? dd / dt : 0; this.speed = 0.6 * this.speed + 0.4 * v; }
      }
      // direction on current edge from history (same edge only)
      const same = this.hist.filter(h => h.e === s.e);
      if (same.length >= 2) { const d = same[same.length - 1].o - same[0].o; if (Math.abs(d) > Math.max(150, (fix.acc || 20) * 3)) this.dirSign = d > 0 ? 1 : -1; }
      else if (prevPos && prevPos.e !== s.e) this.dirSign = 0; // changed edge: let the destination route pick the way
      if (this.dest) this.recompute();
      return this.state(fix.t);
    }
    quality(t) {
      if (!this.pos) return 'none';
      if (this.off != null && this.off > this.cfg.offLine && this.lastT == null) return 'offline';
      const age = (t - this.lastT) / 1000;
      if (age > this.cfg.deadReckonMax) return 'lost';
      if (age > this.cfg.staleWarn) return 'estimated';
      if (this.lastAcc != null && this.lastAcc > this.cfg.goodAcc) return 'weak';
      return 'good';
    }
    eta(d) { return this.speed >= this.cfg.stopped ? d / this.speed : null; }
    state(t) {
      const q = this.quality(t), onLine = this.off == null || this.off <= this.cfg.offLine;
      const age = this.lastT ? (t - this.lastT) / 1000 : null;
      const st = { quality: q, onLine, off: this.off, acc: this.lastAcc, speed: this.speed, ageSec: age, rem: null, eta: null, next: null, distNext: null, etaNext: null, noRoute: this.noRoute, reverse: this.reverse, hasPos: !!this.pos };
      if (!this.pos || !this.rt) return st;
      const dr = Math.min(Math.max(0, age || 0), this.cfg.deadReckonMax) * (this.speed >= this.cfg.stopped ? this.speed : 0);
      const adv = q === 'lost' ? 0 : dr;
      st.rem = Math.max(0, this.rem - adv); st.eta = this.eta(st.rem);
      const ahead = this.stAhead.filter(x => x.d - adv > 40);
      if (ahead.length) { st.next = ahead[0].s; st.distNext = ahead[0].d - adv; st.etaNext = this.eta(st.distNext); }
      st.atDest = st.rem < 150;
      return st;
    }
  }

  // Arrival alarm: fire when ETA <= minutes (moving) or within stopFire meters (not moving), confirmed twice.
  class Alarm {
    constructor(cfg) { this.cfg = Object.assign({ minutes: 10, confirm: 2, stopFire: 1500, minGapMs: 2500 }, cfg || {}); this.armed = false; this.fired = false; this.hits = 0; this.lastHitT = 0; }
    arm(minutes) { this.cfg.minutes = minutes; this.armed = true; this.fired = false; this.hits = 0; }
    disarm() { this.armed = false; }
    setMinutes(m) { this.cfg.minutes = m; if (!this.fired) this.hits = 0; }
    // returns null or {reason,rem,etaMin}
    eval(st, nowMs) {
      if (!this.armed || this.fired || st.rem == null || st.reverse) return null;
      if (st.quality === 'lost') return null;
      const thr = this.cfg.minutes * 60;
      const hit = (st.eta != null && st.eta <= thr) || (st.eta == null && st.rem <= this.cfg.stopFire) || st.rem <= 400;
      if (!hit) { this.hits = Math.max(0, this.hits - 1); return null; }
      if (nowMs - this.lastHitT >= this.cfg.minGapMs || this.hits === 0) { this.hits++; this.lastHitT = nowMs; }
      if (this.hits >= this.cfg.confirm) { this.fired = true; return { rem: st.rem, etaMin: st.eta != null ? st.eta / 60 : null }; }
      return null;
    }
  }
  root.QCore = { Net, Tracker, Alarm, CFG, loc, unloc };
  if (typeof module !== 'undefined') module.exports = root.QCore;
})(typeof window !== 'undefined' ? window : globalThis);
