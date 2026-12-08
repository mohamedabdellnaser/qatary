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
      this.S = N.stations.map((s, i) => { const e = this.E[s.e]; const off = Math.min(s.o, e.l); let p = loc(s.lat, s.lon);
        // v2.1 audit: two stations carry coarse coordinates >350 m off the line
        // (ديروط 469 m, سعد باشا زغلول 406 m) and silently vanished from trip
        // lists. Snap such points onto the line at their along-edge offset;
        // the original lat/lon stay in the record.
        const pp = this.pointAt(s.e, off);
        if (Math.hypot(pp[0] - p[0], pp[1] - p[1]) > 300) p = pp;
        return Object.assign({}, s, { id: i, osm: s.id, off, p }); });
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
    // stations along a route by geometric projection (robust when a station was assigned
    // to a parallel siding/yard edge instead of the through line). Returns [{s, d, off}].
    stationsOnRoute(route) {
      const legs = []; let acc = 0;
      for (const lg of route.legs) { const len = Math.abs(lg.o1 - lg.o0); legs.push({ e: lg.e, o0: lg.o0, o1: lg.o1, len, start: acc }); acc += len; }
      const out = [];
      for (const s of this.S) {
        let best = null;
        // Edge-based inclusion first (v2.1 audit): a station whose own edge is a
        // route leg belongs to the trip even when its mapped point sits >350 m
        // from the line (ديروط 469 m, سعد باشا زغلول 406 m — station-building
        // offsets; both were silently missing from every trip list). The
        // along-edge offset is authoritative for such stations.
        for (const leg of legs) {
          if (leg.e !== s.e) continue;
          const lo = Math.min(leg.o0, leg.o1), hi = Math.max(leg.o0, leg.o1);
          if (s.off < lo - 1 || s.off > hi + 1) continue;
          const pp = this.pointAt(s.e, s.off);
          best = { s, d: leg.start + Math.abs(s.off - leg.o0), off: Math.hypot(pp[0] - s.p[0], pp[1] - s.p[1]) };
          break;
        }
        if (best) { out.push(best); continue; }
        for (const leg of legs) {
          const e = this.E[leg.e], lo = Math.min(leg.o0, leg.o1), hi = Math.max(leg.o0, leg.o1);
          for (let k = 0; k < e.pts.length - 1; k++) {
            const a0 = e.cum[k], a1 = e.cum[k + 1];
            if (a1 < lo - 400 || a0 > hi + 400) continue;
            const A = e.pts[k], B = e.pts[k + 1], dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy;
            let tt = l2 ? ((s.p[0] - A[0]) * dx + (s.p[1] - A[1]) * dy) / l2 : 0; tt = Math.max(0, Math.min(1, tt));
            const along = a0 + tt * Math.sqrt(l2);
            if (along < lo - 400 || along > hi + 400) continue;
            const d = Math.hypot(A[0] + tt * dx - s.p[0], A[1] + tt * dy - s.p[1]);
            // 1200 m: parallel-track stations (محرم بيك 1425 m corridor divergence
            // is the extreme; أبو حمص/المحاميد/المزغونة sit metres from the line but
            // their along-position falls just outside a partial leg's range).
            if (d <= 1600 && (!best || d < best.off)) best = { s, d: leg.start + (leg.o1 >= leg.o0 ? along - leg.o0 : leg.o0 - along), off: d };
          }
        }
        if (best) out.push(best);
      }
      out.sort((a, b) => a.d - b.d);
      const ded = [];
      for (const x of out) { const last = ded[ded.length - 1]; if (last && Math.abs(x.d - last.d) < 250) { if (x.off < last.off) ded[ded.length - 1] = x; } else ded.push(x); }
      return ded;
    }
    routePoints(route) { const pts = []; for (const lg of route.legs) { const a = this.sub(lg.e, lg.o0, lg.o1); for (const p of a) { const q = pts[pts.length - 1]; if (!q || Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.5) pts.push(p); } } return pts; }
  }

  const CFG = { maxAcc: 300, goodAcc: 100, offLine: 1500, maxSpeed: 46, relocateAfter: 3, deadReckonMax: 180, staleWarn: 20, stopped: 2.5, speedWin: 90, stopFire: 1500,
    zone: 450, zoneMajor: 700, extrapCap: 450, extrapTau: 18, atSpeed: 3.5, departSpeed: 3, approachDist: 1500, approachEta: 150 };
  const MAJOR = new Set(['رمسيس','الجيزة','الإسكندرية (محطة مصر)','طنطا','المنصورة','أسيوط','سوهاج','الأقصر','أسوان','قنا','المنيا','بني سويف','بنها','الزقازيق','دمنهور','الإسماعيلية','بورسعيد','السويس','الفيوم','كفر الشيخ','دمياط','شبين الكوم','نجع حمادي','ملوي','ديروط','طهطا','جرجا','البلينا','إسنا','أرمنت','أبو حمص','المحلة الكبرى','منوف','زفتى','ميت غمر','قليوب','شبرا الخيمة','حلوان','المعادي','سيدي جابر','دسوق','إيتاي البارود','كوم حمادة','أبو كبير','فاقوس','منيا القمح','بلبيس','ههيا','السنبلاوين','أجا','طلخا','شربين','بلقاس','المنزلة','المطرية','رشيد','إدكو','أبو قير','العامرية','برج العرب','الحمام','الضبعة','مرسى مطروح','سيدي براني','السلوم','وادي النطرون','بدر','النوبارية','السادات','أشمون','الباجور','قويسنا','بركة السبع','تلا','الشهداء','سرس الليان','العياط','الحوامدية','البدرشين','الصف','أطفيح','الواسطى','ناصر','ببا','سمسطا','الفشن','مغاغة','بني مزار','مطاي','سمالوط','أبو قرقاص','ديرمواس','القوصية','منفلوط','أبنوب','الفتح','ساحل سليم','البداري','صدفا','أبو تيج','طما','المراغة','ساقلتة','أخميم','المنشاة','البلينا','دار السلام','فرشوط','أبو تشت','دشنا','قفط','قوص','نقادة','الطود','البياضية','القرنة','أدفو','كوم أمبو','نصر النوبة','دراو','كلابشة','السباعية','الرزيقات','المحاميد','أرمنت','إسنا','الزينية','الطارف']);
  const zoneOf = s => (s && MAJOR.has(s.ar)) ? CFG.zoneMajor : CFG.zone;

  // Tracker v2.0: route-anchored progress with station zones.
  // - Progress is measured along one anchored route (route0) from trip start to destination.
  // - progFix comes only from real GPS fixes (jump-clamped, backward moves need confirmation).
  // - Displayed progress adds a decayed, capped extrapolation that can never run far ahead
  //   of the last confirmed fix and stops at a station-zone edge while the train is braking.
  // - Stations are zones, not points: AT_STATION / departed / passed are explicit states,
  //   and every trip station stays in the list with its passing time.
  class Tracker {
    constructor(net, cfg) { this.net = net; this.cfg = Object.assign({}, CFG, cfg || {}); this.dest = null; this.reset(); }
    reset() {
      this.pos = null; this.lastT = null; this.lastLL = null; this.speed = 0; this.hist = []; this.speedHist = [];
      this.rejects = 0; this.off = null; this.lastAcc = null; this.rt = null; this.rem = null; this.dirSign = 0;
      this.reverse = false; this.noRoute = false;
      this.route0 = null; this.legs = []; this.total = null; this.stations = []; this.origin = null;
      this.progFix = null; this.maxProgFix = null; this.pendingBack = null; this.pendingFwd = null; this.unmapped = 0; this.progHist = [];
      this.atStation = null; this.atCount = 0; this.atCand = null; this.events = []; this.stAhead = [];
      this.phase = 'no_fix'; this.passedDest = false; this.tripStartT = null;
      this.base = 0; this.history = []; this.cruiseV = 0; this.lastMoveT = null; this.lastMoveP = null;
    }
    setDest(stationId) {
      this.dest = stationId == null ? null : this.net.S[stationId];
      this.route0 = null; this.rt = null; this.rem = null; this.noRoute = false; this.reverse = false; this.passedDest = false;
      this.stations = []; this.origin = null; this.atStation = null; this.progFix = null; this.maxProgFix = null;
      this.base = 0; this.history = []; this.cruiseV = 0;
      if (this.pos && this.dest) this.buildRoute(this.pos);
    }
    retarget(stationId) {
      this.dest = stationId == null ? null : this.net.S[stationId];
      this.passedDest = false; this.reverse = false; this.noRoute = false;
      if (this.pos && this.dest) this.buildRoute(this.pos);
      else { this.route0 = null; this.rt = null; }
    }
    // ---- route anchoring ----
    buildRoute(pos, cands) {
      const D = { e: this.dest.e, o: this.dest.off };
      // At junctions the nearest snap can sit on an edge whose graph path detours hugely.
      // Try the top snap candidates and keep the shortest route.
      let r = this.net.route(pos, D, 0);
      if (cands && cands.length > 1) {
        const seenE = new Set([pos.e]);
        for (const cand of cands.slice(0, 5)) {
          if (seenE.has(cand.e) || cand.off > this.cfg.offLine) continue;
          seenE.add(cand.e);
          const r2 = this.net.route({ e: cand.e, o: cand.o }, D, 0);
          if (r2 && (!r || r2.dist < r.dist)) { r = r2; pos = { e: cand.e, o: cand.o }; }
        }
        this.pos = pos;
      }
      this.noRoute = !r; this.rt = r; this.route0 = r;
      if (!r) { this.legs = []; this.stations = []; this.total = null; this.rem = null; return; }
      // Re-anchoring must never erase the trip so far: freeze fully-passed stations into
      // history (global frame) and carry the travelled distance in this.base.
      if (this.progFix != null && this.stations.length) {
        const newBase = this.base + this.progFix;
        const histIds = new Set(this.history.map(h => h.s.id));
        for (const x of this.stations) {
          const g = this.base + x.prog;
          if ((x.status === 'passed' || g + x.zone < newBase) && !histIds.has(x.s.id)) {
            this.history.push({ s: x.s, prog: g, zone: x.zone, status: 'passed', tPass: x.tPass || x.tAt || this.lastT || Date.now(), tAt: x.tAt });
            histIds.add(x.s.id);
          }
        }
        this.history.sort((a, b) => a.prog - b.prog);
        this.base = newBase;
      }
      let acc = 0; this.legs = r.legs.map(l => { const len = Math.abs(l.o1 - l.o0); const leg = { e: l.e, o0: l.o0, o1: l.o1, len, start: acc, lo: Math.min(l.o0, l.o1), hi: Math.max(l.o0, l.o1) }; acc += len; return leg; });
      this.total = acc;
      // station list: stations on the route + origin station just behind the start point (within 900 m)
      const prev = new Map(this.stations.map(x => [x.s.id, x]));
      for (const h of this.history) if (!prev.has(h.s.id)) prev.set(h.s.id, h); // restored/frozen history keeps its times
      const list = [];
      const first = this.legs[0];
      if (first) {
        const dirn = first.o1 >= first.o0 ? 1 : -1;
        for (const s of this.net.byEdge[first.e]) {
          const behind = dirn > 0 ? first.o0 - s.off : s.off - first.o0;
          if (behind > 0 && behind <= 900) list.push({ s, prog: -behind });
        }
        // origin on a parallel/siding edge just behind the start: geometric check
        const sp = this.net.pointAt(first.e, first.o0), ep = this.net.pointAt(first.e, first.o0 + dirn * Math.min(400, first.len));
        const dx = ep[0] - sp[0], dy = ep[1] - sp[1], dl = Math.hypot(dx, dy) || 1;
        for (const s of this.net.S) {
          const vx = s.p[0] - sp[0], vy = s.p[1] - sp[1], along = (vx * dx + vy * dy) / dl, perp = Math.abs(vx * dy - vy * dx) / dl;
          if (along < -30 && along >= -900 && perp <= 350 && !list.some(x => x.s === s)) list.push({ s, prog: along });
        }
      }
      for (const x of this.net.stationsOnRoute(r)) list.push({ s: x.s, prog: x.d });
      if (!list.some(x => x.s === this.dest)) list.push({ s: this.dest, prog: acc });
      list.sort((a, b) => a.prog - b.prog);
      const seen = new Set();
      this.stations = list.filter(x => !seen.has(x.s.id) && seen.add(x.s.id)).map(x => {
        const old = prev.get(x.s.id);
        return { s: x.s, prog: x.prog, zone: zoneOf(x.s), status: (old && old.status === 'passed') ? 'passed' : 'upcoming', tPass: old ? old.tPass : null, tAt: old ? old.tAt : null };
      });
      const localIds = new Set(this.stations.map(x => x.s.id));
      this.history = this.history.filter(h => !localIds.has(h.s.id));
      this.origin = this.history.length ? this.history[0] : (this.stations.length && this.stations[0].prog <= zoneOf(this.stations[0].s) + 200 ? this.stations[0] : null);
      if (this.tripStartT == null) this.tripStartT = this.lastT || Date.now();
      this.progFix = 0; this.maxProgFix = 0; this.pendingBack = null; this.pendingFwd = null;
      this.refreshStations(this.lastT || Date.now(), true);
    }
    mapToProg(snap, predicted) {
      let best = null;
      for (const leg of this.legs) {
        if (leg.e !== snap.e) continue;
        if (snap.o < leg.lo - 250 || snap.o > leg.hi + 250) continue;
        const p = leg.start + Math.max(0, Math.min(leg.len, Math.abs(snap.o - leg.o0)));
        if (!best || Math.abs(p - predicted) < Math.abs(best - predicted)) best = p;
      }
      // overshoot: snap beyond the final leg's end on the same edge (train passed the destination)
      this.beyondDest = 0;
      const last = this.legs[this.legs.length - 1];
      if (last && snap.e === last.e) {
        const dirn = last.o1 >= last.o0 ? 1 : -1;
        const beyond = dirn > 0 ? snap.o - last.o1 : last.o0 - snap.o;
        if (beyond > 0) { this.beyondDest = beyond; if (best == null) best = this.total; }
      }
      return best;
    }
    recompute() { /* v2 keeps the anchored route; kept for API compatibility */ }
    update(fix) { // {lat,lon,acc,t(ms),speed(m/s|null)}
      const c = this.cfg; this.lastAcc = fix.acc;
      if (fix.acc != null && fix.acc > c.maxAcc) return this.state(fix.t);
      const cands = this.net.snapAll(fix.lat, fix.lon, Math.max(c.offLine, 50));
      if (!cands.length) { this.off = 99999; return this.state(fix.t); }
      if (this.lastLL) { // implausible jump check on straight-line motion
        const dt = Math.max(1, (fix.t - this.lastT) / 1000), a = loc(this.lastLL[0], this.lastLL[1]), b = loc(fix.lat, fix.lon);
        const jump = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (jump > c.maxSpeed * dt + (fix.acc || 50) + 800) { this.rejects++; if (this.rejects < c.relocateAfter) return this.state(fix.t); this.hist = []; this.speed = 0; this.route0 = null; }
        this.rejects = 0;
      }
      const dtFix = this.lastT ? Math.max(0.5, (fix.t - this.lastT) / 1000) : 2;
      // pick snap: on the anchored route near predicted progress, else best snap
      let s = cands[0], prog = null;
      if (this.route0 && this.progFix != null) {
        const predicted = this.progFix + (this.speed >= c.stopped ? this.speed * dtFix : 0);
        let bestScore = 1e18;
        for (const cand of cands) {
          if (cand.off > c.offLine) continue;
          const p = this.mapToProg(cand, predicted);
          if (p == null) continue;
          const score = Math.abs(p - predicted) + cand.off * 0.5;
          if (score < bestScore) { bestScore = score; s = cand; prog = p; }
        }
      }
      this.off = s.off;
      if (s.off > c.offLine) return this.state(fix.t);
      const prevPos = this.pos; this.pos = { e: s.e, o: s.o }; this.lastT = fix.t; this.lastLL = [fix.lat, fix.lon]; this.lastLLacc = fix.acc;
      if (this.tripStartT == null) this.tripStartT = fix.t;
      this.hist.push({ t: fix.t, e: s.e, o: s.o, ll: loc(fix.lat, fix.lon), acc: fix.acc || 0 });
      while (this.hist.length > 1 && fix.t - this.hist[0].t > c.speedWin * 1000) this.hist.shift();
      // speed: GPS speed when trustworthy, else displacement over window
      const gs = fix.speed;
      if (gs != null && gs >= 0 && (fix.acc == null || fix.acc < 60)) this.speed = this.hist.length < 2 && this.speed === 0 ? gs : 0.5 * this.speed + 0.5 * gs;
      else if (this.hist.length >= 2) {
        // Displacement speed over an accuracy-adaptive window (v2.1): ~15 s with
        // good GPS so braking shows quickly, ~45 s when accuracy is poor so
        // position noise does not inflate speed (and fire the alarm minutes
        // early). The old fixed 90 s window hid braking for over a minute.
        const b = this.hist[this.hist.length - 1];
        const winMs = (b.acc > 100 ? 45000 : 15000);
        let a = this.hist[0];
        for (let i = this.hist.length - 1; i >= 0; i--) { if (b.t - this.hist[i].t >= winMs) { a = this.hist[i]; break; } }
        const dt = (b.t - a.t) / 1000;
        if (dt >= 8) { const dd = Math.hypot(a.ll[0] - b.ll[0], a.ll[1] - b.ll[1]); const noise = Math.max(a.acc, b.acc, 15); const v = dd > noise * 1.5 ? Math.max(0, (dd - noise * 0.5) / dt) : 0; this.speed = 0.6 * this.speed + 0.4 * v; }
      }
      this.speedHist.push({ t: fix.t, v: this.speed });
      this.cruiseV = Math.max(this.speed, (this.cruiseV || 0) * Math.pow(0.5, Math.max(0, dtFix || 0) / 600));
      while (this.speedHist.length > 1 && fix.t - this.speedHist[0].t > 30000) this.speedHist.shift();
      if (!this.dest) return this.state(fix.t);
      if (!this.route0) { this.buildRoute(this.pos, cands); return this.state(fix.t); }
      if (prog == null) { // snap is off the anchored route
        this.unmapped++;
        if (this.unmapped >= 3) { this.unmapped = 0; const keep = this.stations; this.buildRoute(this.pos); }
        return this.state(fix.t);
      }
      this.unmapped = 0;
      // ---- progress filter: fixes are truth, jumps are clamped, backward moves need confirmation ----
      const delta = prog - this.progFix;
      const maxFwd = c.maxSpeed * dtFix + (fix.acc || 30) + 120;
      if (delta >= -80) {
        // Forward jumps beyond prediction also need a confirming fix (v2.1):
        // accepting every forward noise spike instantly while gating backward
        // moves ratcheted progFix ahead of the train and fired the alarm
        // ~0.8 min early at a 5-minute setting.
        const predDelta = (this.speed >= c.stopped ? this.speed * dtFix : 0) + (fix.acc || 30) + 180;
        if (delta > predDelta && this.pendingFwd == null) {
          this.pendingFwd = prog; // hold position until a second fix confirms the jump
        } else {
          this.progFix += Math.min(delta, maxFwd);
          this.pendingFwd = null;
        }
        this.pendingBack = null;
      } else if (this.pendingBack != null && Math.abs(prog - this.pendingBack) <= 120) {
        this.progFix = prog; this.pendingBack = null; // two fixes agree: real correction
      } else {
        this.pendingBack = prog; // hold position until a second fix confirms the backward move
      }
      this.maxProgFix = Math.max(this.maxProgFix == null ? this.progFix : this.maxProgFix, this.progFix);
      if (this.lastMoveP == null || this.progFix - this.lastMoveP > 20) { this.lastMoveP = this.progFix; this.lastMoveT = fix.t; }
      this.progHist.push({ t: fix.t, p: this.progFix });
      while (this.progHist.length > 1 && fix.t - this.progHist[0].t > 30000) this.progHist.shift();
      // reverse: progress is genuinely decreasing (moving away), not a one-time GPS correction
      const pOld = this.progHist.length ? this.progHist[0].p : this.progFix;
      this.reverse = this.maxProgFix - this.progFix > 500 && this.progFix < pOld - 200 && this.speed >= c.stopped;
      // self-heal: if a much shorter overall path exists from here, re-anchor the route
      this.fixCount = (this.fixCount || 0) + 1;
      if (this.fixCount % 15 === 0 && this.total != null) {
        const r2 = this.net.route(this.pos, { e: this.dest.e, o: this.dest.off }, 0);
        if (r2 && this.progFix + r2.dist < this.total - 3000) this.buildRoute(this.pos, cands);
      }
      this.refreshStations(fix.t, false);
      return this.state(fix.t);
    }
    braking() {
      const h = this.speedHist; if (h.length < 3) return false;
      const old = h[0].v, now = h[h.length - 1].v;
      return old > 8 && now < old * 0.7;
    }
    dispProg(t) {
      if (this.progFix == null) return null;
      const c = this.cfg, age = this.lastT ? Math.max(0, (t - this.lastT) / 1000) : 0;
      if (this.speed < c.stopped || age <= 0) return this.progFix;
      let ex = this.speed * c.extrapTau * (1 - Math.exp(-age / c.extrapTau));
      ex = Math.min(ex, c.extrapCap);
      if (this.braking()) { // never extrapolate into the next station zone while braking for it
        const nx = this.stations.find(x => x.prog - x.zone > this.progFix);
        if (nx) ex = Math.min(ex, Math.max(0, nx.prog - nx.zone - this.progFix));
      }
      return Math.min(this.progFix + ex, this.total == null ? this.progFix + ex : this.total);
    }
    refreshStations(t, fresh) {
      if (!this.stations.length || this.progFix == null) return;
      const c = this.cfg;
      // at-station detection (fix-based, needs low speed; two consecutive evals unless fresh start)
      let at = null;
      for (const x of this.stations) {
        if (x.status === 'passed') continue; // a passed station never becomes "at" again
        if (Math.abs(this.progFix - x.prog) <= x.zone + 120 && this.speed < c.atSpeed) { at = x; break; }
      }
      if (at) { this.atCount = this.atCand === at ? this.atCount + 1 : 1; this.atCand = at; if (fresh || this.atCount >= 2) this.atStation = at; }
      else { this.atCount = 0; this.atCand = null; if (this.atStation && (this.progFix > this.atStation.prog + this.atStation.zone + 80 || this.progFix < this.atStation.prog - this.atStation.zone - 200)) this.atStation = null; }
      for (const x of this.stations) {
        const beyond = this.progFix > x.prog + x.zone + 60;
        const before = this.progFix < x.prog - x.zone - 60;
        if (this.atStation === x) {
          if (x.status !== 'at') { x.status = 'at'; x.tAt = x.tAt || t; this.events.push({ type: 'at_station', station: x.s, t }); }
        } else if (beyond) {
          if (x.status !== 'passed') { const wasAt = x.status === 'at'; x.status = 'passed'; x.tPass = x.tPass || t; this.events.push({ type: wasAt ? 'departed' : 'passed', station: x.s, t }); }
        } else if (before) {
          // Passed is sticky for the rest of the trip (v2.1): a confirmed backward
          // GPS correction must never un-pass a station or erase its passing time —
          // that is what made passed stations vanish from the list on 2026-12-08.
          // Forward progress is jump-clamped, so a false pass is far less likely
          // than a correction wobble; the trip timeline stays monotonic.
          if (x.status !== 'passed') x.status = 'upcoming';
        } else if (x.status === 'at' && this.atStation !== x) {
          x.status = 'upcoming';
        }
      }
      // destination arrival / passed
      const destX = this.stations.find(x => x.s === this.dest);
      this.passedDest = !!(destX && (this.progFix > destX.prog + destX.zone + 400 || ((this.beyondDest || 0) > destX.zone + 400 && this.progFix >= this.total - 300)));
      // compat: stations ahead for map highlighting
      const dp = this.dispProg(t);
      this.stAhead = this.stations.filter(x => x.status !== 'passed').map(x => ({ s: x.s, d: Math.max(0, x.prog - dp) }));
    }
    drainEvents() { const e = this.events; this.events = []; return e; }
    quality(t) {
      if (!this.pos) return 'none';
      if (this.off != null && this.off > this.cfg.offLine && this.lastT == null) return 'offline';
      const age = (t - this.lastT) / 1000;
      if (age > this.cfg.deadReckonMax) return 'lost';
      if (age > this.cfg.staleWarn) return 'estimated';
      if (this.lastAcc != null && this.lastAcc > this.cfg.goodAcc) return 'weak';
      return 'good';
    }
    snapshot() {
      const passed = new Map();
      for (const h of this.history) passed.set(h.s.id, { id: h.s.id, prog: h.prog, tPass: h.tPass, tAt: h.tAt });
      for (const x of this.stations) if (x.status === 'passed' || x.status === 'at') passed.set(x.s.id, { id: x.s.id, prog: this.base + x.prog, tPass: x.tPass, tAt: x.tAt });
      return { base: this.base, cruiseV: this.cruiseV, tripStartT: this.tripStartT, passed: [...passed.values()] };
    }
    restoreTrip(snap) {
      if (!snap) return;
      this.base = snap.base || 0; this.cruiseV = snap.cruiseV || 0;
      this.history = (snap.passed || []).map(h => { const s = this.net.S[h.id]; return s ? { s, prog: h.prog, zone: zoneOf(s), status: 'passed', tPass: h.tPass, tAt: h.tAt } : null; }).filter(Boolean).sort((a, b) => a.prog - b.prog);
      this.origin = this.history.length ? this.history[0] : null;
      if (snap.tripStartT) this.tripStartT = snap.tripStartT;
      if (this.dest && this.history.some(h => h.s === this.dest)) this.passedDest = true;
    }
    eta(d, stops) { const v = Math.max(this.speed, Math.min(this.cruiseV || 0, 24) * 0.8, this.cruiseV > 3 ? 9 : 13); return d / v + (stops || 0) * 40; }
    state(t) {
      const q = this.quality(t), onLine = this.off == null || this.off <= this.cfg.offLine;
      const age = this.lastT ? (t - this.lastT) / 1000 : null;
      const st = { quality: q, onLine, off: this.off, acc: this.lastAcc, speed: this.speed, ageSec: age, rem: null, eta: null, next: null, distNext: null, etaNext: null, noRoute: this.noRoute, reverse: this.reverse, hasPos: !!this.pos,
        phase: 'no_fix', atStation: null, origin: this.origin ? this.origin.s : null, stations: [], prog: null, total: this.total, lastPassed: null, passedDest: this.passedDest, atDest: false };
      if (!this.pos || !this.route0 || this.progFix == null) return st;
      const dp = this.dispProg(t);
      st.movingRecently = this.lastMoveT != null && (t - this.lastMoveT) < 90000;
      st.progLocal = dp;
      st.prog = this.base + dp;
      st.total = this.base + this.total;
      st.rem = Math.max(0, this.total - dp);
      const destX0 = this.stations.find(x => x.s === this.dest);
      const stopsToDest = destX0 ? this.stations.filter(x => x !== destX0 && x.status !== 'passed' && x !== this.atStation && x.prog > dp + 40 && x.prog < destX0.prog).length : 0;
      st.eta = this.eta(st.rem, stopsToDest);
      const destX = this.stations.find(x => x.s === this.dest);
      const destArrived = destX && (this.atStation === destX || (this.progFix >= destX.prog - destX.zone && age != null && age < 25 && this.speed < this.cfg.atSpeed) || (st.rem <= 250 && this.speed < this.cfg.atSpeed && age != null && age < 25));
      st.atDest = !!destArrived || this.passedDest;
      // next station: first upcoming after current position (or after the station we are at)
      const fromProg = this.atStation ? this.atStation.prog : dp;
      const nx = this.stations.find(x => x.status !== 'passed' && x !== this.atStation && x.prog > fromProg + 40);
      if (nx) { st.next = nx.s; st.distNext = Math.max(0, nx.prog - fromProg); st.etaNext = this.eta(st.distNext); }
      const passed = this.stations.filter(x => x.status === 'passed');
      st.lastPassed = passed.length ? passed[passed.length - 1].s : null;
      st.atStation = this.atStation ? this.atStation.s : null;
      const histOut = this.history.map(x => ({ s: x.s, prog: x.prog, zone: x.zone, status: 'passed', tPass: x.tPass, tAt: x.tAt, dist: x.prog - st.prog, etaSec: null, isDest: false, isOrigin: this.origin === x }));
      const localOut = this.stations.map(x => ({ s: x.s, prog: this.base + x.prog, zone: x.zone, status: x === this.atStation ? 'at' : (nx && x === nx ? 'next' : x.status), tPass: x.tPass, tAt: x.tAt, dist: x.prog - dp, etaSec: x.prog > dp ? this.eta(x.prog - dp, this.stations.filter(y => y.status !== 'passed' && y !== this.atStation && y.prog > dp + 40 && y.prog < x.prog).length) : null, isDest: x.s === this.dest, isOrigin: this.origin === x }));
      st.stations = histOut.concat(localOut);
      const lp = [...st.stations].reverse().find(x => x.status === 'passed');
      st.lastPassed = lp ? lp.s : null;
      if (this.passedDest) st.phase = 'passed_dest';
      else if (destArrived) st.phase = 'arrived';
      else if (this.atStation) st.phase = 'at_station';
      else if (nx && (st.distNext <= this.cfg.approachDist || (st.etaNext != null && st.etaNext <= this.cfg.approachEta))) st.phase = 'approaching';
      else st.phase = 'en_route';
      this.phase = st.phase;
      return st;
    }
  }

  // Arrival alarm: fire when ETA <= minutes (moving) or within stopFire meters (not moving), confirmed twice.
  class Alarm {
    constructor(cfg) { this.cfg = Object.assign({ minutes: 10, confirm: 2, stopFire: 1500, minGapMs: 2500, stopped: 2.5 }, cfg || {}); this.armed = false; this.fired = false; this.hits = 0; this.lastHitT = 0; }
    arm(minutes) { this.cfg.minutes = minutes; this.armed = true; this.fired = false; this.hits = 0; }
    disarm() { this.armed = false; }
    setMinutes(m) { this.cfg.minutes = m; if (!this.fired) this.hits = 0; }
    // returns null or {reason,rem,etaMin}
    eval(st, nowMs) {
      if (!this.armed || this.fired || st.rem == null) return null;
      if (st.reverse && st.rem > 400) return null;
      if (st.quality === 'lost') return null;
      const thr = this.cfg.minutes * 60;
      const hit = (st.eta != null && st.eta <= thr && ((st.speed || 0) >= 1.0 || st.rem <= 4000)) || st.rem <= this.cfg.stopFire || st.rem <= 400;
      if (!hit) { this.hits = Math.max(0, this.hits - 1); return null; }
      if (nowMs - this.lastHitT >= this.cfg.minGapMs || this.hits === 0) { this.hits++; this.lastHitT = nowMs; }
      if (this.hits >= this.cfg.confirm) { this.fired = true; return { rem: st.rem, etaMin: st.eta != null ? st.eta / 60 : null }; }
      return null;
    }
  }
  root.QCore = { Net, Tracker, Alarm, CFG, loc, unloc };
  if (typeof module !== 'undefined') module.exports = root.QCore;
})(typeof window !== 'undefined' ? window : globalThis);
