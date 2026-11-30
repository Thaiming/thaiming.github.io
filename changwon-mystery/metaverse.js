/* 창원 미스테리 시리즈 — 2.5D 메타버스 지도 엔진 (공통)
   JM.MAP 설정(실제 위·경도, 도로, 물, 공원, 나무, 파티클)을 읽어
   편마다 다른 무드의 마을을 그립니다. 캐릭터는 실제 좌표를 따라 걷습니다. */
(function () {
  'use strict';

  const NEAR_PX = 62;
  const DPR_STATIC = 1.6;

  /* 결정적 난수 — 새로 고쳐도 같은 마을이 그려지도록 */
  function mulberry(seed) {
    let a = seed;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function cube(g, x, y, w, h, dep, c) {
    const dx = dep * 0.6, dy = -dep * 0.6;
    if (dep > 0) {
      g.fillStyle = c.side;
      g.beginPath();
      g.moveTo(x + w, y); g.lineTo(x + w + dx, y + dy);
      g.lineTo(x + w + dx, y - h + dy); g.lineTo(x + w, y - h);
      g.closePath(); g.fill();
      g.fillStyle = c.top;
      g.beginPath();
      g.moveTo(x, y - h); g.lineTo(x + dx, y - h + dy);
      g.lineTo(x + w + dx, y - h + dy); g.lineTo(x + w, y - h);
      g.closePath(); g.fill();
    }
    g.fillStyle = c.front;
    g.beginPath(); g.rect(x, y - h, w, h); g.fill();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(12,10,20,.45)';
    g.strokeRect(x, y - h, w, h);
  }

  class Metaverse {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.opts = opts || {};
      this.cfg = window.JM.MAP;
      this.spots = [];
      this.cleared = new Set();
      this.running = false;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.particles = [];
      this.keys = {};
      this.joy = { active: false, x: 0, y: 0, id: null };
      this.drag = { active: false, id: null, sx: 0, sy: 0, x: 0, y: 0, moved: false };
      this.target = null;
      this.near = null;
      this.time = 0;
      this.walkPhase = 0;
      this.facing = 1;
      this.view = { x: 0, y: 0 };
      this.img = new Image();
      this.img.src = 'assets/character.png';
      this.imgOk = false;
      this.img.onload = () => { this.imgOk = true; };
      this._build();
      this._bind();
    }

    get pal() { return this.cfg.palette; }

    _project(lat, lng) {
      const c = this.cfg;
      const east = (lng - c.origin.lng) * 90600;
      const north = (lat - c.origin.lat) * 111000;
      return {
        x: Math.sign(east) * Math.pow(Math.abs(east), c.warpP) * c.warpK,
        y: -Math.sign(north) * Math.pow(Math.abs(north), c.warpP) * c.warpK * c.sq,
        east, north
      };
    }

    _build() {
      const all = [];
      (window.JM.SPOTS || []).forEach((s) => all.push(s));
      (window.JM.EXTRA_SPOTS || []).forEach((s) => all.push(s));
      this.spots = all.map((s) => Object.assign({}, s, this._project(s.lat, s.lng)));
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      this.spots.forEach((s) => {
        minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
        minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
      });
      const padX = this.cfg.padX || 240, padY = this.cfg.padY || 250;
      this.world = { minX: minX - padX, maxX: maxX + padX, minY: minY - padY, maxY: maxY + padY };
      this.world.w = this.world.maxX - this.world.minX;
      this.world.h = this.world.maxY - this.world.minY;
      this.player = { x: this.world.minX + this.world.w / 2, y: this.world.minY + this.world.h / 2 + 40 };
      const start = this.spots.find((s) => s.id === (this.cfg.startId || '')) || this.spots[0];
      if (start) this.player = { x: start.x, y: start.y + 44 };
      this.cam = { x: this.player.x, y: this.player.y };
      this._renderStatic();
      this._initParticles();
    }

    setCleared(ids) { this.cleared = new Set(ids || []); }

    /* ───────── 정적 레이어 ───────── */
    _renderStatic() {
      const w = this.world.w, h = this.world.h;
      const c = document.createElement('canvas');
      c.width = Math.round(w * DPR_STATIC);
      c.height = Math.round(h * DPR_STATIC);
      const g = c.getContext('2d');
      g.scale(DPR_STATIC, DPR_STATIC);
      g.translate(-this.world.minX, -this.world.minY);
      const p = this.pal, rand = mulberry(hashStr(this.cfg.theme || 'changwon'));
      const W = this.world;

      /* 바탕 */
      const bg = g.createLinearGradient(0, W.minY, 0, W.maxY);
      bg.addColorStop(0, p.bgTop); bg.addColorStop(0.55, p.bgMid); bg.addColorStop(1, p.bgBottom);
      g.fillStyle = bg; g.fillRect(W.minX, W.minY, w, h);

      /* 땅 결 */
      g.globalAlpha = 0.5;
      for (let i = 0; i < 90; i++) {
        const x = W.minX + rand() * w, y = W.minY + rand() * h;
        g.fillStyle = p.ground2;
        g.beginPath(); g.ellipse(x, y, 30 + rand() * 70, 14 + rand() * 26, rand() * 3, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;

      /* 공원·숲 */
      (this.cfg.parks || []).forEach((k) => {
        const q = this._project(k.lat, k.lng);
        g.fillStyle = k.color || p.park;
        g.beginPath(); g.ellipse(q.x, q.y, k.rx, k.ry * this.cfg.sq, k.rot || 0, 0, Math.PI * 2); g.fill();
      });

      /* 물 */
      (this.cfg.water || []).forEach((k) => {
        const q = this._project(k.lat, k.lng);
        const rx = k.rx, ry = k.ry * this.cfg.sq;
        g.save();
        g.fillStyle = p.water;
        g.beginPath(); g.ellipse(q.x, q.y, rx, ry, k.rot || 0, 0, Math.PI * 2); g.fill();
        const wg = g.createRadialGradient(q.x - rx * 0.2, q.y - ry * 0.4, 4, q.x, q.y, rx);
        wg.addColorStop(0, p.waterHi); wg.addColorStop(1, p.water);
        g.fillStyle = wg;
        g.beginPath(); g.ellipse(q.x, q.y, rx, ry, k.rot || 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = p.waterLine; g.lineWidth = 1.2;
        for (let i = 1; i <= 5; i++) {
          g.globalAlpha = 0.5 - i * 0.06;
          g.beginPath();
          g.ellipse(q.x, q.y + ry * 0.12, rx * (0.2 + i * 0.15), ry * (0.2 + i * 0.15), 0, 0.15, Math.PI - 0.15);
          g.stroke();
        }
        g.globalAlpha = 1;
        g.strokeStyle = p.waterEdge; g.lineWidth = 2;
        g.beginPath(); g.ellipse(q.x, q.y, rx, ry, k.rot || 0, 0, Math.PI * 2); g.stroke();
        g.restore();
      });

      /* 도로 */
      const roads = (this.cfg.roads || []).map((r) => {
        const pts = r.pts.map(([la, ln]) => this._project(la, ln));
        return Object.assign({}, r, { proj: pts });
      });
      this._roads = roads;
      roads.forEach((r) => {
        const wd = r.w || 26;
        g.lineCap = 'round'; g.lineJoin = 'round';
        g.strokeStyle = p.roadEdge || p.road;
        g.lineWidth = wd + 5;
        g.beginPath();
        r.proj.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y));
        g.stroke();
        g.strokeStyle = r.main ? p.roadMain : p.road;
        g.lineWidth = wd;
        g.beginPath();
        r.proj.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y));
        g.stroke();
        if (r.dash !== false) {
          g.save();
          g.setLineDash([7, 9]);
          g.strokeStyle = p.roadLine; g.lineWidth = 1.2;
          g.beginPath();
          r.proj.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y));
          g.stroke();
          g.restore();
        }
      });

      /* 건물 블록 */
      const nb = this.cfg.buildings || {};
      const nearRoad = (x, y) => roads.some((r) => {
        const half = (r.w || 26) / 2 + 9;
        for (let i = 1; i < r.proj.length; i++) {
          if (segDist(x, y, r.proj[i - 1].x, r.proj[i - 1].y, r.proj[i].x, r.proj[i].y) < half) return true;
        }
        return false;
      });
      const nearSpot = (x, y, d) => this.spots.some((s) => Math.hypot(s.x - x, s.y - y) < (d || 76));
      const inWater = (x, y) => (this.cfg.water || []).some((k) => {
        const q = this._project(k.lat, k.lng);
        return Math.hypot((x - q.x) / (k.rx + 14), (y - q.y) / (k.ry * this.cfg.sq + 14)) < 1;
      });
      const inPark = (x, y) => (this.cfg.parks || []).some((k) => {
        const q = this._project(k.lat, k.lng);
        return Math.hypot((x - q.x) / (k.rx * 0.92), (y - q.y) / (k.ry * this.cfg.sq * 0.92)) < 1;
      });

      if (nb.enabled !== false) {
        const stepX = nb.stepX || 44, stepY = nb.stepY || 40;
        for (let x = W.minX + 26; x < W.maxX - 16; x += stepX) {
          for (let y = W.minY + 34; y < W.maxY - 14; y += stepY) {
            const jx = x + (rand() - 0.5) * (nb.jitter || 12);
            const jy = y + (rand() - 0.5) * (nb.jitter || 10);
            if (nearRoad(jx, jy) || nearSpot(jx, jy, nb.spotClear || 78)) continue;
            if (inWater(jx, jy) || inPark(jx, jy)) continue;
            if (rand() < (nb.skip == null ? 0.34 : nb.skip)) continue;
            const bw = (nb.minW || 13) + rand() * ((nb.maxW || 22) - (nb.minW || 13));
            const bh = (nb.minH || 9) + rand() * ((nb.maxH || 18) - (nb.minH || 9));
            const dep = 4 + rand() * 3;
            const tones = p.blockFront;
            const front = tones[Math.floor(rand() * tones.length)];
            cube(g, jx, jy, bw, bh, dep, { front, side: p.blockSide, top: p.blockTop });
            if (nb.windows !== false && rand() < 0.55) {
              g.fillStyle = p.window;
              const rows = Math.max(1, Math.floor(bh / 8));
              const cols = bw > 16 ? 2 : 1;
              for (let r2 = 0; r2 < rows; r2++) {
                for (let c2 = 0; c2 < cols; c2++) {
                  if (rand() < 0.35) continue;
                  g.globalAlpha = 0.35 + rand() * 0.5;
                  g.fillRect(jx + 3 + c2 * (bw / cols) * 0.7, jy - bh + 3 + r2 * 8, 3.2, 3.2);
                }
              }
              g.globalAlpha = 1;
            }
            if (nb.neon && rand() < 0.16) {
              const cols2 = p.neon;
              g.fillStyle = cols2[Math.floor(rand() * cols2.length)];
              g.globalAlpha = 0.75;
              g.fillRect(jx + 2, jy - bh - 2, bw - 4, 2.2);
              g.globalAlpha = 1;
            }
          }
        }
      }

      /* 가로수·숲 */
      this._drawTrees(g, roads, rand);

      /* 랜드마크 */
      this.spots.forEach((s) => this._drawLandmark(g, s, rand));

      /* 빛 웅덩이 */
      const center = this.cfg.center ? this._project(this.cfg.center.lat, this.cfg.center.lng) : { x: 0, y: 0 };
      const glow = g.createRadialGradient(center.x, center.y, 20, center.x, center.y, 420);
      glow.addColorStop(0, p.glow); glow.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(center.x, center.y, 420, 0, Math.PI * 2); g.fill();

      this.staticCanvas = c;
    }

    _drawTrees(g, roads, rand) {
      const t = this.cfg.trees || { kind: 'cherry' };
      const spots = [];
      const density = t.density == null ? 1 : t.density;
      roads.forEach((r) => {
        if (r.trees === false) return;
        for (let i = 1; i < r.proj.length; i++) {
          const a = r.proj[i - 1], b = r.proj[i];
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          const n = Math.floor(len / (t.gap || 34));
          for (let k = 0; k < n; k++) {
            if (rand() > density) continue;
            const f = (k + 0.5) / n;
            const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
            const nx = -(b.y - a.y) / (len || 1), ny = (b.x - a.x) / (len || 1);
            const side = rand() < 0.5 ? -1 : 1;
            const off = (r.w || 26) / 2 + 9 + rand() * 6;
            spots.push([x + nx * off * side, y + ny * off * side]);
          }
        }
      });
      (this.cfg.parks || []).forEach((k) => {
        const q = this._project(k.lat, k.lng);
        const cnt = k.trees == null ? 16 : k.trees;
        for (let i = 0; i < cnt; i++) {
          const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand());
          spots.push([q.x + Math.cos(ang) * k.rx * rr * 0.85, q.y + Math.sin(ang) * k.ry * this.cfg.sq * rr * 0.85]);
        }
      });
      if (t.extra) t.extra.forEach(([lat, lng, n]) => {
        const q = this._project(lat, lng);
        for (let i = 0; i < n; i++) {
          spots.push([q.x + (rand() - 0.5) * 90, q.y + (rand() - 0.5) * 60]);
        }
      });
      spots.slice(0, t.max || 320).forEach(([x, y]) => {
        if (this.spots.some((s) => Math.hypot(s.x - x, s.y - y) < 26)) return;
        if ((this.cfg.water || []).some((k) => {
          const q = this._project(k.lat, k.lng);
          return Math.hypot((x - q.x) / (k.rx + 8), (y - q.y) / (k.ry * this.cfg.sq + 8)) < 1;
        })) return;
        if (t.kind === 'metasequoia') this._drawMeta(g, x, y, rand);
        else if (t.kind === 'pine') this._drawPine(g, x, y, rand);
        else if (t.kind === 'ginkgo') this._drawGinkgo(g, x, y, rand);
        else this._drawCherry(g, x, y, rand);
      });
    }

    _drawCherry(g, x, y, rand) {
      const r = 9 + rand() * 4;
      g.strokeStyle = '#4a3348'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - r * 0.9); g.stroke();
      [[0, -r * 1.25, r], [-r * 0.62, -r * 0.95, r * 0.72], [r * 0.62, -r * 0.95, r * 0.72]].forEach(([bx, by, br]) => {
        const grad = g.createRadialGradient(x + bx - br * 0.3, y + by - br * 0.4, br * 0.2, x + bx, y + by, br);
        grad.addColorStop(0, this.pal.treeHi); grad.addColorStop(0.55, this.pal.tree); grad.addColorStop(1, this.pal.treeLo);
        g.fillStyle = grad;
        g.beginPath(); g.arc(x + bx, y + by, br, 0, Math.PI * 2); g.fill();
      });
    }

    _drawMeta(g, x, y, rand) {
      const h = (this.cfg.trees && this.cfg.trees.height ? this.cfg.trees.height : 34) + rand() * 14;
      g.fillStyle = '#6b4a35';
      g.fillRect(x - 1.6, y - h, 3.2, h);
      g.fillStyle = this.pal.tree;
      g.beginPath();
      g.moveTo(x, y - h - 14);
      g.lineTo(x + 7, y - h + 4);
      g.lineTo(x - 7, y - h + 4);
      g.closePath(); g.fill();
      g.fillStyle = this.pal.treeHi;
      g.beginPath();
      g.moveTo(x, y - h - 8);
      g.lineTo(x + 6, y - h + 12);
      g.lineTo(x - 6, y - h + 12);
      g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,.18)';
      g.beginPath(); g.ellipse(x, y + 1, 7, 2.4, 0, 0, Math.PI * 2); g.fill();
    }

    _drawPine(g, x, y, rand) {
      const h = 24 + rand() * 14;
      g.fillStyle = '#5a4030'; g.fillRect(x - 1.4, y - h, 2.8, h);
      for (let i = 0; i < 3; i++) {
        g.fillStyle = i === 0 ? this.pal.treeHi : this.pal.tree;
        g.beginPath();
        const yy = y - h + i * 7;
        g.moveTo(x, yy - 12);
        g.lineTo(x + 10 - i * 2, yy + 4);
        g.lineTo(x - 10 + i * 2, yy + 4);
        g.closePath(); g.fill();
      }
    }

    _drawGinkgo(g, x, y, rand) {
      const r = 10 + rand() * 5;
      g.strokeStyle = '#5a4632'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - r * 1.1); g.stroke();
      const grad = g.createRadialGradient(x - r * 0.3, y - r * 1.5, r * 0.2, x, y - r * 1.2, r * 1.3);
      grad.addColorStop(0, this.pal.treeHi); grad.addColorStop(1, this.pal.treeLo);
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y - r * 1.25, r, 0, Math.PI * 2); g.fill();
    }

    /* ───────── 랜드마크 ───────── */
    _drawLandmark(g, s, rand) {
      const x = s.x, y = s.y, p = this.pal;
      switch (s.art) {
        case 'shop': {
          const w = 74, h = 25;
          cube(g, x - w / 2, y, w, h, 9, { front: p.wall, side: p.wallSide, top: p.wallTop });
          g.fillStyle = p.roof; g.fillRect(x - w / 2 - 3, y - h - 4, w + 6, 4);
          for (let i = 0; i < 6; i++) {
            g.fillStyle = i % 2 ? '#f4e3cf' : p.accent2;
            g.beginPath();
            g.moveTo(x - w / 2 + 3 + i * 12, y - h + 2);
            g.lineTo(x - w / 2 + 9 + i * 12, y - h + 2);
            g.lineTo(x - w / 2 + 5 + i * 12, y - h + 8);
            g.closePath(); g.fill();
          }
          g.fillStyle = '#2a2030'; g.fillRect(x - 26, y - h - 14, 52, 11);
          g.fillStyle = p.neon[0]; g.font = '700 8px "Gowun Dodum",sans-serif';
          g.textAlign = 'center'; g.fillText('코아양과', x, y - h - 6);
          g.fillStyle = 'rgba(255,220,150,.8)';
          g.fillRect(x - 22, y - 14, 16, 11); g.fillRect(x + 6, y - 14, 16, 11);
          break;
        }
        case 'artvillage': {
          for (let i = 0; i < 4; i++) {
            const bx = x - 42 + i * 23, bh = 16 + (i % 2) * 8;
            cube(g, bx, y + 4, 18, bh, 5, { front: i % 2 ? p.wall : p.wall2, side: p.wallSide, top: p.wallTop });
            g.fillStyle = p.neon[i % p.neon.length];
            g.globalAlpha = 0.8; g.fillRect(bx + 2, y + 4 - bh + 3, 14, 2.4); g.globalAlpha = 1;
          }
          g.strokeStyle = p.accent; g.lineWidth = 1.4;
          g.beginPath(); g.arc(x, y - 12, 19, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
          break;
        }
        case 'bakery': {
          const w = 46, h = 26;
          cube(g, x - w / 2, y, w, h, 7, { front: p.wall2, side: p.wallSide, top: p.wallTop });
          g.fillStyle = p.roof; g.fillRect(x - w / 2 - 2, y - h - 3, w + 4, 4);
          g.fillStyle = '#3a2a26'; g.fillRect(x - 19, y - h - 13, 38, 10);
          g.fillStyle = p.gold; g.font = '700 8px "Gowun Dodum",sans-serif';
          g.textAlign = 'center'; g.fillText('고려당 · 1959', x, y - h - 5);
          g.fillStyle = 'rgba(255,214,140,.85)';
          g.fillRect(x - 15, y - 17, 12, 10); g.fillRect(x + 3, y - 17, 12, 10);
          break;
        }
        case 'alley': {
          g.fillStyle = p.wallSide;
          g.fillRect(x - 46, y - 34, 14, 34);
          g.fillRect(x + 32, y - 30, 14, 30);
          g.fillStyle = p.roof;
          g.fillRect(x - 50, y - 38, 22, 4);
          g.fillRect(x + 28, y - 34, 22, 4);
          g.strokeStyle = p.accent; g.lineWidth = 1.2;
          g.setLineDash([4, 4]);
          g.beginPath(); g.moveTo(x - 32, y); g.lineTo(x + 32, y); g.stroke();
          g.setLineDash([]);
          for (let i = 0; i < 3; i++) {
            g.fillStyle = 'rgba(255,190,120,.9)';
            g.beginPath(); g.arc(x - 18 + i * 18, y - 24, 3, 0, Math.PI * 2); g.fill();
            g.strokeStyle = 'rgba(255,190,120,.3)';
            g.beginPath(); g.arc(x - 18 + i * 18, y - 24, 9, 0, Math.PI * 2); g.stroke();
          }
          break;
        }
        case 'memorial': {
          cube(g, x - 40, y, 80, 6, 3, { front: p.wallSide, side: p.wallSide, top: p.wall });
          g.fillStyle = '#3a3f4a';
          g.beginPath();
          g.moveTo(x - 5, y - 6); g.lineTo(x - 2, y - 34); g.lineTo(x + 2, y - 34); g.lineTo(x + 5, y - 6);
          g.closePath(); g.fill();
          g.fillStyle = 'rgba(255,150,100,.85)';
          g.beginPath(); g.arc(x, y - 38, 4, 0, Math.PI * 2); g.fill();
          g.fillStyle = p.accent; g.globalAlpha = 0.35;
          g.beginPath(); g.arc(x, y - 38, 12, 0, Math.PI * 2); g.fill();
          g.globalAlpha = 1;
          break;
        }
        case 'well': {
          g.fillStyle = '#5d5548';
          g.beginPath(); g.ellipse(x, y, 16, 7, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#1b2530';
          g.beginPath(); g.ellipse(x, y - 1, 11, 4.6, 0, 0, Math.PI * 2); g.fill();
          g.strokeStyle = '#7a6a52'; g.lineWidth = 2;
          g.beginPath(); g.moveTo(x - 15, y); g.lineTo(x - 15, y - 22); g.lineTo(x + 15, y - 22); g.lineTo(x + 15, y); g.stroke();
          g.fillStyle = p.roof;
          g.beginPath(); g.moveTo(x - 20, y - 22); g.lineTo(x, y - 30); g.lineTo(x + 20, y - 22); g.closePath(); g.fill();
          break;
        }
        case 'bell': {
          cube(g, x - 30, y, 60, 6, 4, { front: p.wallSide, side: p.wallSide, top: p.wall });
          g.fillStyle = '#5a3a2e';
          g.fillRect(x - 18, y - 30, 4, 27); g.fillRect(x + 14, y - 30, 4, 27);
          g.fillStyle = p.roof;
          g.beginPath();
          g.moveTo(x - 30, y - 30); g.quadraticCurveTo(x, y - 44, x + 30, y - 30);
          g.lineTo(x + 24, y - 26); g.quadraticCurveTo(x, y - 36, x - 24, y - 26);
          g.closePath(); g.fill();
          const bg = g.createLinearGradient(x - 8, y - 28, x + 8, y - 8);
          bg.addColorStop(0, p.gold); bg.addColorStop(1, '#8a6a3a');
          g.fillStyle = bg;
          g.beginPath();
          g.moveTo(x - 8, y - 10); g.quadraticCurveTo(x - 7, y - 26, x, y - 27);
          g.quadraticCurveTo(x + 7, y - 26, x + 8, y - 10);
          g.closePath(); g.fill();
          break;
        }
        case 'hanok': {
          g.fillStyle = p.wallSide;
          g.fillRect(x - 44, y - 20, 88, 20);
          g.fillStyle = p.wall;
          g.fillRect(x - 40, y - 18, 80, 16);
          g.fillStyle = '#5a3a2e';
          for (let i = 0; i < 4; i++) g.fillRect(x - 36 + i * 24, y - 18, 3, 16);
          g.fillStyle = p.roof;
          g.beginPath();
          g.moveTo(x - 54, y - 18);
          g.quadraticCurveTo(x - 30, y - 30, x, y - 34);
          g.quadraticCurveTo(x + 30, y - 30, x + 54, y - 18);
          g.lineTo(x + 46, y - 14);
          g.quadraticCurveTo(x, y - 26, x - 46, y - 14);
          g.closePath(); g.fill();
          g.strokeStyle = 'rgba(20,14,10,.35)'; g.lineWidth = 1; g.stroke();
          break;
        }
        case 'museum': {
          const w = 52, h = 22;
          cube(g, x - w / 2, y, w, h, 8, { front: p.wall, side: p.wallSide, top: p.wallTop });
          g.fillStyle = 'rgba(190,226,235,.85)';
          g.fillRect(x - 22, y - 16, 44, 11);
          g.fillStyle = 'rgba(30,40,50,.25)';
          g.fillRect(x - 2, y - 16, 1.6, 11);
          g.fillStyle = p.accent; g.fillRect(x - 26, y - h - 3, 52, 3);
          break;
        }
        case 'gallery': {
          const w = 58, h = 18;
          cube(g, x - w / 2, y, w, h, 7, { front: p.wall, side: p.wallSide, top: p.wallTop });
          g.fillStyle = 'rgba(255,236,190,.85)';
          g.fillRect(x - 20, y - 14, 40, 9);
          g.fillStyle = p.accent;
          g.fillRect(x - 26, y - h - 2, 52, 2.4);
          break;
        }
        case 'shellmound': {
          const grad = g.createLinearGradient(x, y - 34, x, y);
          grad.addColorStop(0, '#b8a78c'); grad.addColorStop(0.45, '#8f7c62'); grad.addColorStop(1, '#6b5a45');
          g.fillStyle = grad;
          g.beginPath(); g.ellipse(x, y - 6, 40, 22, 0, Math.PI, 0); g.fill();
          g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1.1;
          for (let i = 1; i < 4; i++) {
            g.beginPath(); g.ellipse(x, y - 6, 40 * (i / 4), 22 * (i / 4), 0, Math.PI, 0); g.stroke();
          }
          /* 보호각 지붕 */
          g.fillStyle = '#4a4038';
          g.beginPath(); g.moveTo(x - 34, y - 26); g.lineTo(x, y - 38); g.lineTo(x + 34, y - 26); g.lineTo(x + 26, y - 23); g.lineTo(x - 26, y - 23); g.closePath(); g.fill();
          break;
        }
        case 'fortress': {
          g.fillStyle = '#5d5a3e';
          g.beginPath();
          g.moveTo(x - 60, y); g.quadraticCurveTo(x - 20, y - 30, x + 24, y - 22);
          g.quadraticCurveTo(x + 50, y - 18, x + 60, y - 4);
          g.lineTo(x + 60, y + 4); g.quadraticCurveTo(x, y - 6, x - 60, y + 8);
          g.closePath(); g.fill();
          g.fillStyle = '#7a7350';
          g.fillRect(x - 56, y - 12, 110, 5);
          g.fillStyle = '#3e3a28';
          for (let i = 0; i < 5; i++) g.fillRect(x - 40 + i * 20, y - 20, 3, 10);
          break;
        }
        case 'fountain': {
          g.fillStyle = p.wallSide;
          g.beginPath(); g.ellipse(x, y, 22, 9, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = p.water || '#2f6f72';
          g.beginPath(); g.ellipse(x, y - 1, 17, 6.6, 0, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(210,255,245,.55)'; g.lineWidth = 1.4;
          for (let i = -2; i <= 2; i++) {
            g.beginPath();
            g.moveTo(x + i * 6, y - 2);
            g.quadraticCurveTo(x + i * 10, y - 26, x + i * 4, y - 44);
            g.stroke();
          }
          g.fillStyle = 'rgba(210,255,245,.5)';
          g.beginPath(); g.arc(x, y - 45, 2.4, 0, Math.PI * 2); g.fill();
          break;
        }
        case 'buddha': {
          g.fillStyle = '#6b6459';
          g.beginPath(); g.ellipse(x, y, 14, 5, 0, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#9a938a';
          g.beginPath(); g.ellipse(x, y - 7, 8, 7, 0, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.arc(x, y - 17, 4, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(255,255,255,.25)'; g.lineWidth = 1;
          g.beginPath(); g.arc(x, y - 12, 10, Math.PI, 0); g.stroke();
          break;
        }
        default: {
          cube(g, x - 16, y, 32, 18, 5, { front: p.wall2, side: p.wallSide, top: p.wallTop });
        }
      }
    }

    /* ───────── 파티클 ───────── */
    _initParticles() {
      this.particles = [];
      const kind = this.cfg.particles || 'petal';
      for (let i = 0; i < 44; i++) {
        this.particles.push({
          x: Math.random() * 420, y: Math.random() * 900,
          vx: (kind === 'leaf' ? 10 : 6) + Math.random() * 12,
          vy: (kind === 'mote' || kind === 'dust' ? -6 : 10) + Math.random() * 12,
          r: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 2.4,
          s: 1.6 + Math.random() * 2.4, a: 0.35 + Math.random() * 0.45,
          ph: Math.random() * 6.28
        });
      }
    }

    _initView() {
      this.w = this.canvas.clientWidth;
      this.h = this.canvas.clientHeight;
    }

    resize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(this.canvas.clientWidth * this.dpr);
      this.canvas.height = Math.round(this.canvas.clientHeight * this.dpr);
      this._initView();
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.running && this.staticCanvas) this._draw(0);
    }

    /* ───────── 입력 ───────── */
    _bind() {
      const cv = this.canvas;
      const onDown = (e) => {
        if (!this.running) return;
        cv.setPointerCapture(e.pointerId);
        this.drag = { active: false, id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
        this.target = null;
      };
      const onMove = (e) => {
        if (!this.drag.id || e.pointerId !== this.drag.id) return;
        const dx = e.clientX - this.drag.sx, dy = e.clientY - this.drag.sy;
        if (Math.hypot(dx, dy) > 11) this.drag.active = true;
        if (this.drag.active) {
          const m = Math.hypot(dx, dy) || 1;
          const n = Math.min(1, m / 58);
          this.drag.x = (dx / m) * n; this.drag.y = (dy / m) * n;
        }
      };
      const onUp = (e) => {
        if (!this.drag.id || (e && e.pointerId !== this.drag.id)) return;
        if (!this.drag.active && this.drag.sx != null) {
          const rect = cv.getBoundingClientRect();
          this.target = { x: this.drag.sx - rect.left - this.view.x, y: this.drag.sy - rect.top - this.view.y };
        }
        this.drag = { active: false, id: null, sx: null, sy: null, x: 0, y: 0, moved: false };
      };
      cv.addEventListener('pointerdown', onDown);
      cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerup', onUp);
      cv.addEventListener('pointercancel', onUp);

      const joyEl = document.getElementById('joystick');
      const stick = joyEl ? joyEl.querySelector('.stick') : null;
      if (joyEl) {
        let id = null;
        const setStick = (dx, dy) => { if (stick) stick.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; };
        const start = (e) => {
          if (!this.running) return;
          id = e.pointerId; joyEl.setPointerCapture(id);
          this.joy.active = true; this.target = null;
          this._joyCenter = joyEl.getBoundingClientRect();
          move(e);
        };
        const move = (e) => {
          if (id === null || e.pointerId !== id) return;
          const r = this._joyCenter;
          let dx = e.clientX - (r.left + r.width / 2);
          let dy = e.clientY - (r.top + r.height / 2);
          const max = r.width / 2 - 6;
          const m = Math.hypot(dx, dy) || 1;
          const k = Math.min(1, m / max);
          this.joy.x = (dx / m) * k; this.joy.y = (dy / m) * k;
          setStick((dx / m) * Math.min(m, max) * 0.6, (dy / m) * Math.min(m, max) * 0.6);
        };
        const end = (e) => {
          if (e.pointerId !== id) return;
          id = null; this.joy.active = false; this.joy.x = 0; this.joy.y = 0; setStick(0, 0);
        };
        joyEl.addEventListener('pointerdown', start);
        joyEl.addEventListener('pointermove', move);
        joyEl.addEventListener('pointerup', end);
        joyEl.addEventListener('pointercancel', end);
      }

      window.addEventListener('keydown', (e) => {
        if (!this.running) return;
        const k = e.key.toLowerCase();
        if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
          e.preventDefault();
          this.keys[k] = true;
          this.target = null;
        }
      });
      window.addEventListener('keyup', (e) => { this.keys[e.key.toLowerCase()] = false; });
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.resize();
      this.last = performance.now();
      this.raf = requestAnimationFrame((t) => this._loop(t));
    }
    stop() {
      this.running = false;
      if (this.raf) cancelAnimationFrame(this.raf);
    }
    recenter() {
      const start = this.spots.find((s) => s.id === (this.cfg.startId || '')) || this.spots[0];
      if (start) this.target = { x: start.x, y: start.y + 34 };
    }
    focusSpot(id) {
      const s = this.spots.find((x) => x.id === id);
      if (!s) return;
      this.player = { x: s.x + 20, y: s.y + 36 };
      this.cam = { x: this.player.x, y: this.player.y };
      this.target = null;
    }

    _loop(t) {
      if (!this.running) return;
      const dt = Math.min(0.05, (t - this.last) / 1000);
      this.last = t;
      this.time += dt;
      this._update(dt);
      this._draw(dt);
      this.raf = requestAnimationFrame((tt) => this._loop(tt));
    }

    _update(dt) {
      const p = this.player;
      let vx = 0, vy = 0;
      const k = this.keys;
      if (k['arrowleft'] || k['a']) vx -= 1;
      if (k['arrowright'] || k['d']) vx += 1;
      if (k['arrowup'] || k['w']) vy -= 1;
      if (k['arrowdown'] || k['s']) vy += 1;
      if (this.joy.active) { vx += this.joy.x; vy += this.joy.y; }
      if (this.drag.active) { vx += this.drag.x; vy += this.drag.y; }

      const speed = (this.cfg.speed || 34);
      const moving = Math.hypot(vx, vy) > 0.08;
      if (moving) {
        const m = Math.hypot(vx, vy) || 1;
        vx /= m; vy /= m;
        p.x += vx * speed * dt;
        p.y += vy * speed * dt;
        if (Math.abs(vx) > 0.2) this.facing = vx > 0 ? 1 : -1;
        this.walkPhase += dt * 11;
      } else if (this.target) {
        const dx = this.target.x - p.x, dy = this.target.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 3) { this.target = null; this.walkPhase = 0; }
        else {
          p.x += (dx / d) * speed * dt;
          p.y += (dy / d) * speed * dt;
          if (Math.abs(dx) > 1) this.facing = dx > 0 ? 1 : -1;
          this.walkPhase += dt * 11;
        }
      } else {
        this.walkPhase *= 0.9;
      }

      const pad = 40;
      p.x = Math.max(this.world.minX + pad, Math.min(this.world.maxX - pad, p.x));
      p.y = Math.max(this.world.minY + pad, Math.min(this.world.maxY - pad, p.y));

      const k2 = Math.min(1, dt * 4.2);
      this.cam.x += (p.x - this.cam.x) * k2;
      this.cam.y += (p.y - this.cam.y) * k2;

      let near = null, best = NEAR_PX;
      for (const s of this.spots) {
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        if (d < best) { best = d; near = s; }
      }
      if ((near && (!this.near || near.id !== this.near.id)) || (!near && this.near)) {
        this.near = near;
        if (this.opts.onNear) this.opts.onNear(near);
      }
    }

    _draw(dt) {
      const c = this.ctx;
      const w = this.w, h = this.h, p = this.pal;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, w, h);

      const bg = c.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, p.bgTop); bg.addColorStop(0.55, p.bgMid); bg.addColorStop(1, p.bgBottom);
      c.fillStyle = bg; c.fillRect(0, 0, w, h);

      const vx = w / 2 - this.cam.x;
      const vy = h / 2 - this.cam.y + (this.cfg.camOff || 58);
      this.view.x = vx; this.view.y = vy;

      c.drawImage(this.staticCanvas, this.world.minX + vx, this.world.minY + vy, this.world.w, this.world.h);

      /* 클리어한 스팟의 빛 */
      for (const s of this.spots) {
        if (!this.cleared.has(s.id)) continue;
        const sx = s.x + vx, sy = s.y + vy;
        if (sx < -90 || sx > w + 90 || sy < -90 || sy > h + 90) continue;
        const pulse = 0.5 + Math.sin(this.time * 2 + s.x) * 0.12;
        const g = c.createRadialGradient(sx, sy - 12, 2, sx, sy - 12, 54);
        g.addColorStop(0, this._rgba(p.glowStrong, 0.34 * pulse + 0.16));
        g.addColorStop(1, this._rgba(p.glowStrong, 0));
        c.fillStyle = g;
        c.beginPath(); c.arc(sx, sy - 12, 54, 0, Math.PI * 2); c.fill();
      }

      this._drawPlayer(c, vx, vy);
      this._drawParticles(c, dt, w, h);
      this._drawLabels(c, vx, vy, w, h);
    }

    _rgba(rgb, a) { return 'rgba(' + rgb + ',' + a + ')'; }

    _drawPlayer(c, vx, vy) {
      const p = this.player;
      const sx = p.x + vx, sy = p.y + vy;
      const bob = Math.sin(this.walkPhase) * 2.2;
      const lift = Math.abs(Math.sin(this.walkPhase)) * 1.6;

      c.save();
      const halo = c.createRadialGradient(sx, sy - 26, 2, sx, sy - 26, 46);
      halo.addColorStop(0, this._rgba(this.pal.playerGlow, 0.3));
      halo.addColorStop(1, this._rgba(this.pal.playerGlow, 0));
      c.fillStyle = halo;
      c.beginPath(); c.arc(sx, sy - 26, 46, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(6,4,12,.42)';
      c.beginPath(); c.ellipse(sx, sy + 2, 14, 4.8, 0, 0, Math.PI * 2); c.fill();

      c.translate(sx, sy - lift);
      if (this.facing < 0) c.scale(-1, 1);
      c.rotate(Math.sin(this.walkPhase) * 0.02);
      if (this.imgOk) {
        const hh = 88;
        const ww = hh * (this.img.width / this.img.height);
        c.drawImage(this.img, -ww / 2, -hh + bob, ww, hh);
      } else {
        c.fillStyle = this.pal.accent;
        c.beginPath(); c.arc(0, -30, 12, 0, Math.PI * 2); c.fill();
      }
      c.restore();

      c.strokeStyle = this._rgba(this.pal.playerGlow, 0.55);
      c.lineWidth = 1.6;
      c.beginPath(); c.ellipse(sx, sy + 2, 18, 6, 0, 0, Math.PI * 2); c.stroke();
    }

    _drawParticles(c, dt, w, h) {
      const kind = this.cfg.particles || 'petal';
      for (const pt of this.particles) {
        pt.x += (pt.vx + Math.sin(this.time + pt.ph) * 8) * dt;
        pt.y += pt.vy * dt;
        pt.r += pt.vr * dt;
        if (pt.y > h + 14) { pt.y = -14; pt.x = Math.random() * w; }
        if (pt.y < -20) { pt.y = h + 12; pt.x = Math.random() * w; }
        if (pt.x > w + 14) pt.x = -14;
        c.save();
        c.translate(pt.x, pt.y);
        c.rotate(pt.r);
        c.globalAlpha = pt.a * (0.7 + Math.sin(this.time * 1.6 + pt.ph) * 0.3);
        if (kind === 'leaf') {
          c.fillStyle = this.pal.particle;
          c.beginPath(); c.ellipse(0, 0, pt.s, pt.s * 0.45, 0.5, 0, Math.PI * 2); c.fill();
        } else if (kind === 'mote' || kind === 'dust') {
          c.fillStyle = this.pal.particle;
          c.beginPath(); c.arc(0, 0, pt.s * 0.55, 0, Math.PI * 2); c.fill();
        } else {
          c.fillStyle = this.pal.particle;
          c.beginPath(); c.ellipse(0, 0, pt.s, pt.s * 0.55, 0, 0, Math.PI * 2); c.fill();
        }
        c.restore();
      }
      c.globalAlpha = 1;
    }

    _drawLabels(c, vx, vy, w, h) {
      c.textAlign = 'center';
      for (const s of this.spots) {
        const sx = s.x + vx, sy = s.y + vy;
        if (sx < -50 || sx > w + 50 || sy < -40 || sy > h + 70) continue;
        const isStage = s.type === 'stage';
        const done = this.cleared.has(s.id);
        const isNear = this.near && this.near.id === s.id;
        const name = s.short || s.name;
        const yOff = s.lo || 36;
        const shift = s.ls || 0;

        c.font = (isNear ? '700 ' : '400 ') + '11.5px "Gowun Dodum",sans-serif';
        const tw = c.measureText(name).width;
        const bw = tw + (done ? 24 : 16);
        const bh = 19;
        const bx = sx - bw / 2 + shift, by = sy - yOff - bh;

        c.fillStyle = isNear ? this.pal.labelNearBg : this.pal.labelBg;
        roundRect(c, bx, by, bw, bh, 9); c.fill();
        c.strokeStyle = isNear ? 'rgba(255,255,255,.9)' : (isStage ? this._rgba(this.pal.accentRGB, 0.45) : 'rgba(255,255,255,.16)');
        c.lineWidth = 1; c.stroke();

        c.fillStyle = isNear ? this.pal.labelNearFg : (isStage ? this.pal.labelStageFg : this.pal.labelFg);
        const tx = sx + shift;
        c.fillText(name, tx - (done ? 7 : 0), by + 13.4);
        if (done) {
          c.fillStyle = this.pal.accent;
          c.font = '700 10px sans-serif';
          c.fillText('✿', tx + tw / 2 + 3, by + 13);
        }
        if (isStage && !done) {
          c.fillStyle = this.pal.gold;
          c.beginPath(); c.arc(bx + 7, by - 2, 2.2, 0, Math.PI * 2); c.fill();
        }
      }
    }
  }

  window.JM = window.JM || {};
  window.JM.Metaverse = Metaverse;
})();
