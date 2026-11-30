/* 메타버스 진해 — 중앙로 2.5D 마을
   실제 위·경도를 축척해 그린 지도 위를 캐릭터가 걸어 다닙니다. */
(function () {
  'use strict';

  const S = 1.18;            // 1m 당 화면 픽셀 (기준값)
  const SQ = 0.72;           // 세로 눌림(비스듬한 시점)
  const WARP_K = 3.2;        // 거리 압축 계수 — 도심은 넓게, 외곽은 가깝게
  const CAM_OFF_Y = 58;      // 캐릭터를 화면 아래쪽에 두고 북쪽을 더 보여줌
  const WARP_P = 0.8;
  const ORIGIN = { lat: 35.149357, lng: 128.659597 }; // 중원로터리
  const SPEED = 34;          // px/s
  const NEAR_PX = 62;        // 상호작용 거리(화면 px)
  const DPR_STATIC = 1.6;

  function project(lat, lng) {
    const east = (lng - ORIGIN.lng) * 90600;
    const north = (lat - ORIGIN.lat) * 111000;   // +면 북쪽
    return {
      x: Math.sign(east) * Math.pow(Math.abs(east), WARP_P) * WARP_K,
      y: -Math.sign(north) * Math.pow(Math.abs(north), WARP_P) * WARP_K * SQ,
      east, north
    };
  }
  function unwarp(px, py) {
    const east = Math.sign(px) * Math.pow(Math.abs(px) / WARP_K, 1 / WARP_P);
    const north = -Math.sign(py) * Math.pow(Math.abs(py) / (WARP_K * SQ), 1 / WARP_P);
    return { east, north };
  }


  /* 결정적 난수 (매번 같은 마을이 그려지도록) */
  function mulberry(seed) {
    let a = seed;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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
    g.lineWidth = 1.1; g.strokeStyle = 'rgba(18,14,30,.5)'; g.strokeRect(x, y - h, w, h);
  }

  function cherry(g, x, y, r, rand) {
    g.strokeStyle = '#4a3348'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - r * 0.9); g.stroke();
    const blobs = [
      [0, -r * 1.25, r],
      [-r * 0.62, -r * 0.95, r * 0.72],
      [r * 0.62, -r * 0.95, r * 0.72]
    ];
    for (const [bx, by, br] of blobs) {
      const grad = g.createRadialGradient(x + bx - br * 0.3, y + by - br * 0.4, br * 0.2, x + bx, y + by, br);
      grad.addColorStop(0, '#ffd6e5');
      grad.addColorStop(0.55, '#f4a4c2');
      grad.addColorStop(1, '#dd7ba1');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x + bx, y + by, br, 0, Math.PI * 2); g.fill();
    }
  }

  class Metaverse {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.opts = opts || {};
      this.spots = [];
      this.cleared = new Set();
      this.running = false;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.petals = [];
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

    /* ── 좌표·경계 ── */
    _build() {
      const all = [];
      (window.JM.SPOTS || []).forEach((s) => all.push(s));
      (window.JM.EXTRA_SPOTS || []).forEach((s) => all.push(s));
      this.spots = all.map((s) => {
        const p = project(s.lat, s.lng);
        return Object.assign({}, s, p);
      });
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      this.spots.forEach((s) => {
        minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
        minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
      });
      this.world = {
        minX: minX - 230, maxX: maxX + 230,
        minY: minY - 250, maxY: maxY + 250
      };
      this.world.w = this.world.maxX - this.world.minX;
      this.world.h = this.world.maxY - this.world.minY;

      this.player = { x: this.world.minX + this.world.w / 2 + 6, y: this.world.minY + this.world.h / 2 + 44 };
      // 중원로터리 위에서 시작
      const rot = this.spots.find((s) => s.id === 'rotary');
      if (rot) this.player = { x: rot.x, y: rot.y + 42 };
      this.cam = { x: this.player.x, y: this.player.y };
      this._renderStatic();
      this._initPetals();
    }

    setCleared(ids) {
      this.cleared = new Set(ids || []);
    }

    /* ── 정적 레이어 ── */
    _renderStatic() {
      const w = this.world.w, h = this.world.h;
      const c = document.createElement('canvas');
      c.width = Math.round(w * DPR_STATIC);
      c.height = Math.round(h * DPR_STATIC);
      const g = c.getContext('2d');
      g.scale(DPR_STATIC, DPR_STATIC);
      g.translate(-this.world.minX, -this.world.minY);

      const rand = mulberry(1955);

      /* 바탕 */
      const bg = g.createLinearGradient(0, this.world.minY, 0, this.world.maxY);
      bg.addColorStop(0, '#221a38');
      bg.addColorStop(0.5, '#241c3c');
      bg.addColorStop(1, '#1c1731');
      g.fillStyle = bg;
      g.fillRect(this.world.minX, this.world.minY, w, h);

      /* 공원·언덕 */
      const park = (x, y, rx, ry, col) => {
        g.fillStyle = col;
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
      };
      park(110, -35, 120, 78, '#27303a');       // 제황산 자락
      park(-150, 150, 150, 90, '#262c3a');
      park(-260, -300, 190, 130, '#272b3d');

      /* 길 : 중원로터리에서 여덟 갈래 */
      const rot = this.spots.find((s) => s.id === 'rotary') || { x: 0, y: 0 };
      const rays = [];
      for (let i = 0; i < 8; i++) rays.push((i * Math.PI) / 4);
      g.lineCap = 'round';
      for (const a of rays) {
        const len = 560;
        g.strokeStyle = '#4a3e68';
        g.lineWidth = 30;
        g.beginPath();
        g.moveTo(rot.x + Math.cos(a) * 40, rot.y + Math.sin(a) * 40 * SQ);
        g.lineTo(rot.x + Math.cos(a) * len, rot.y + Math.sin(a) * len * SQ);
        g.stroke();
        g.strokeStyle = 'rgba(226,205,255,.16)';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(rot.x + Math.cos(a) * 44, rot.y + Math.sin(a) * 44 * SQ);
        g.lineTo(rot.x + Math.cos(a) * (len - 40), rot.y + Math.sin(a) * (len - 40) * SQ);
        g.stroke();
      }

      /* 로터리 3곳 */
      const ring = (x, y, r) => {
        g.fillStyle = '#3a3157';
        g.beginPath(); g.ellipse(x, y, r + 9, (r + 9) * SQ, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#2f4a3e';
        g.beginPath(); g.ellipse(x, y, r, r * SQ, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(246,171,198,.35)'; g.lineWidth = 1.4;
        g.beginPath(); g.ellipse(x, y, r - 4, (r - 4) * SQ, 0, 0, Math.PI * 2); g.stroke();
      };
      ring(rot.x, rot.y, 30);
      const bw = this.spots.find((s) => s.id === 'bukwon');
      const nw = this.spots.find((s) => s.id === 'namwon');
      if (bw) ring(bw.x, bw.y, 24);
      if (nw) ring(nw.x, nw.y, 22);

      /* 민가 블록 */
      const hitsRoad = (x, y) => {
        const dx = x - rot.x, dy = (y - rot.y) / SQ;
        const r = Math.hypot(dx, dy);
        if (r < 62) return true;
        let ang = Math.atan2(dy, dx);
        for (const a of rays) {
          let d = Math.abs(((ang - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (d < 0.10) return true;
        }
        return false;
      };
      const nearSpot = (x, y) => this.spots.some((s) => Math.hypot(s.x - x, s.y - y) < 74);

      for (let x = this.world.minX + 30; x < this.world.maxX - 20; x += 44) {
        for (let y = this.world.minY + 40; y < this.world.maxY - 20; y += 40) {
          const jx = x + (rand() - 0.5) * 12;
          const jy = y + (rand() - 0.5) * 10;
          if (hitsRoad(jx, jy) || nearSpot(jx, jy)) continue;
          if (rand() < 0.28) continue;
          const w2 = 13 + rand() * 9;
          const h2 = 9 + rand() * 9;
          const dep = 4 + rand() * 3;
          const tones = ['#332a4b', '#3a2f52', '#2d2745'];
          const front = tones[Math.floor(rand() * tones.length)];
          cube(g, jx, jy, w2, h2, dep, {
            front, side: '#241d38', top: '#3f3358'
          });
          if (rand() < 0.3) {
            g.fillStyle = 'rgba(255,214,140,.75)';
            g.fillRect(jx + w2 * 0.3, jy - h2 * 0.62, 3, 3);
          }
        }
      }

      /* 벚나무: 길가와 로터리 주변 */
      const treeSpots = [];
      for (const a of rays) {
        for (let d = 70; d < 520; d += 30) {
          for (const side of [-1, 1]) {
            if (rand() < 0.55) continue;
            const px = rot.x + Math.cos(a) * d + Math.cos(a + Math.PI / 2) * 24 * side;
            const py = rot.y + Math.sin(a) * d * SQ + Math.sin(a + Math.PI / 2) * 24 * SQ * side;
            treeSpots.push([px, py]);
          }
        }
      }
      [[bw, 6], [nw, 5]].forEach(([sp, n]) => {
        if (!sp) return;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2;
          treeSpots.push([sp.x + Math.cos(ang) * 42, sp.y + Math.sin(ang) * 42 * SQ]);
        }
      });
      treeSpots.slice(0, 210).forEach(([x, y]) => cherry(g, x, y, 9 + rand() * 4, rand));

      /* 랜드마크 */
      this.spots.forEach((s) => this._drawLandmark(g, s, rand));

      /* 위에서 내려오는 빛 */
      const glow = g.createRadialGradient(rot.x, rot.y, 10, rot.x, rot.y, 260);
      glow.addColorStop(0, 'rgba(246,171,198,.10)');
      glow.addColorStop(1, 'rgba(246,171,198,0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(rot.x, rot.y, 260, 0, Math.PI * 2); g.fill();

      this.staticCanvas = c;
    }

    _drawLandmark(g, s, rand) {
      const x = s.x, y = s.y;
      const label = s.short || s.name;
      switch (s.id) {
        case 'station': {
          // 진해역 : 긴 박공지붕 역사
          const w = 84, h = 26;
          cube(g, x - w / 2, y, w, h, 10, { front: '#efe0c8', side: '#c9b499', top: '#f7ecdb' });
          // 지붕
          g.fillStyle = '#8d5a52';
          g.beginPath();
          g.moveTo(x - w / 2 - 8, y - h);
          g.lineTo(x, y - h - 26);
          g.lineTo(x + w / 2 + 8, y - h);
          g.closePath(); g.fill();
          g.strokeStyle = 'rgba(18,14,30,.5)'; g.lineWidth = 1.2; g.stroke();
          // 창·문
          g.fillStyle = '#5a4a3a';
          g.fillRect(x - 30, y - 22, 12, 22);
          g.fillRect(x + 18, y - 22, 12, 22);
          g.fillStyle = 'rgba(255,214,140,.8)';
          g.fillRect(x - 8, y - 20, 16, 9);
          // 승강장
          cube(g, x - 58, y + 16, 116, 5, 4, { front: '#6b5b7d', side: '#4d4160', top: '#7b6a8e' });
          break;
        }
        case 'post': {
          const w = 42, h = 30;
          cube(g, x - w / 2, y, w, h, 8, { front: '#f4e6cf', side: '#cfbda0', top: '#fbf1e0' });
          // 지붕(히프)
          g.fillStyle = '#9c5248';
          g.beginPath();
          g.moveTo(x - w / 2 - 7, y - h);
          g.lineTo(x - 8, y - h - 15);
          g.lineTo(x + 8, y - h - 15);
          g.lineTo(x + w / 2 + 7, y - h);
          g.closePath(); g.fill();
          g.strokeStyle = 'rgba(18,14,30,.45)'; g.stroke();
          // 아치 출입구
          g.fillStyle = '#4b3a30';
          g.beginPath();
          g.moveTo(x - 7, y); g.lineTo(x - 7, y - 13);
          g.arc(x, y - 13, 7, Math.PI, 0); g.lineTo(x + 7, y); g.closePath(); g.fill();
          // 반원 창
          g.fillStyle = 'rgba(255,226,160,.85)';
          g.beginPath(); g.arc(x - 16, y - 24, 3.4, Math.PI, 0); g.fill();
          g.beginPath(); g.arc(x + 16, y - 24, 3.4, Math.PI, 0); g.fill();
          break;
        }
        case 'heukbaek': {
          const w = 34, h = 38;
          cube(g, x - w / 2, y, w, h, 7, { front: '#e9dcc6', side: '#bfae95', top: '#f3e8d6' });
          // 간판
          g.fillStyle = '#241d33';
          g.fillRect(x - w / 2 + 3, y - h + 6, w - 6, 10);
          g.fillStyle = '#f6abc6';
          g.font = '700 7px sans-serif';
          g.textAlign = 'center';
          g.fillText('흑백', x, y - h + 13.5);
          // 불 켜진 창
          g.fillStyle = 'rgba(255,206,140,.85)';
          g.fillRect(x - 13, y - 26, 10, 9);
          g.fillRect(x + 3, y - 26, 10, 9);
          g.fillStyle = 'rgba(255,206,140,.45)';
          g.fillRect(x - 3, y - 12, 8, 12);
          break;
        }
        case 'hexa': {
          // 육각집 : 3층 + 육각 뾰족 지붕
          const tiers = [[32, 12], [27, 11], [22, 10]];
          let base = y;
          tiers.forEach(([w, h], i) => {
            cube(g, x - w / 2, base, w, h, 5, {
              front: i === 0 ? '#e7d8c0' : '#efe2cc',
              side: '#c3b096', top: '#f6ecd9'
            });
            g.fillStyle = 'rgba(255,214,140,.7)';
            g.fillRect(x - 6, base - h + 4, 12, 5);
            base -= h;
          });
          // 육각 지붕
          const r = 21;
          g.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = Math.PI / 6 + (i * Math.PI) / 3;
            const px = x + Math.cos(a) * r, py = base + Math.sin(a) * r * SQ;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
          g.closePath();
          g.fillStyle = '#b5524a'; g.fill();
          g.strokeStyle = 'rgba(18,14,30,.45)'; g.lineWidth = 1.1; g.stroke();
          g.beginPath();
          g.moveTo(x - r, base + 2); g.lineTo(x, base - 26); g.lineTo(x + r, base + 2);
          g.closePath();
          g.fillStyle = '#c96a5e'; g.fill();
          g.stroke();
          break;
        }
        case 'jehwang': {
          // 제황산 + 진해탑 + 모노레일
          const hill = g.createRadialGradient(x, y - 26, 6, x, y, 78);
          hill.addColorStop(0, '#3c4a4a');
          hill.addColorStop(1, '#2b3440');
          g.fillStyle = hill;
          g.beginPath(); g.ellipse(x, y - 18, 78, 50, 0, 0, Math.PI * 2); g.fill();
          // 모노레일 선로
          g.strokeStyle = 'rgba(232,200,138,.5)'; g.lineWidth = 2;
          g.setLineDash([5, 4]);
          g.beginPath(); g.moveTo(x + 54, y + 8); g.quadraticCurveTo(x + 34, y - 30, x + 6, y - 52); g.stroke();
          g.setLineDash([]);
          // 진해탑
          const towerX = x - 2, towerY = y - 44;
          g.fillStyle = '#e4d6bd';
          g.beginPath();
          g.moveTo(towerX - 11, towerY); g.lineTo(towerX - 7, towerY - 46);
          g.lineTo(towerX + 7, towerY - 46); g.lineTo(towerX + 11, towerY);
          g.closePath(); g.fill();
          g.strokeStyle = 'rgba(18,14,30,.5)'; g.stroke();
          g.fillStyle = '#c16a5a';
          for (let i = 0; i < 4; i++) g.fillRect(towerX - 8, towerY - 12 - i * 9, 16, 3);
          g.fillStyle = '#e8c88a';
          g.beginPath(); g.arc(towerX, towerY - 50, 4, 0, Math.PI * 2); g.fill();
          break;
        }
        case 'history': {
          const w = 44, h = 20;
          cube(g, x - w / 2, y, w, h, 7, { front: '#efe2cb', side: '#c5b49c', top: '#f7eddb' });
          g.fillStyle = '#4a3d3a';
          g.beginPath();
          g.moveTo(x - w / 2 - 10, y - h + 2);
          g.quadraticCurveTo(x - w / 2 + 2, y - h - 14, x, y - h - 16);
          g.quadraticCurveTo(x + w / 2 - 2, y - h - 14, x + w / 2 + 10, y - h + 2);
          g.closePath(); g.fill();
          g.strokeStyle = 'rgba(18,14,30,.45)'; g.stroke();
          g.fillStyle = 'rgba(255,214,140,.7)';
          g.fillRect(x - 12, y - 16, 10, 8);
          break;
        }
        case 'wonhaeru': {
          const w = 36, h = 24;
          cube(g, x - w / 2, y, w, h, 6, { front: '#8f3f3c', side: '#6d2f2d', top: '#a94e46' });
          g.fillStyle = '#2f4a3e';
          g.fillRect(x - w / 2 + 2, y - h + 4, w - 4, 6);
          g.fillStyle = '#f0c060';
          g.beginPath(); g.arc(x - 15, y - 12, 2.6, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.arc(x + 15, y - 12, 2.6, 0, Math.PI * 2); g.fill();
          g.fillStyle = 'rgba(255,214,140,.8)';
          g.fillRect(x - 8, y - 17, 16, 6);
          break;
        }
        case 'namwon': {
          cube(g, x - 5, y, 10, 5, 3, { front: '#8c8378', side: '#6a6259', top: '#a29a8e' });
          cube(g, x - 6, y - 5, 12, 20, 3, { front: '#cfc6b6', side: '#a99f90', top: '#e0d8c9' });
          g.fillStyle = '#3f3358';
          g.fillRect(x - 4, y - 20, 8, 2.5);
          break;
        }
        case 'bukwon': {
          // 이순신 동상
          cube(g, x - 7, y, 14, 6, 3, { front: '#6d6478', side: '#524a5e', top: '#7d7389' });
          g.fillStyle = '#3c4a5c';
          g.beginPath();
          g.moveTo(x - 5, y - 6); g.lineTo(x - 3, y - 26);
          g.lineTo(x + 3, y - 26); g.lineTo(x + 5, y - 6);
          g.closePath(); g.fill();
          g.fillStyle = '#e5d6b4';
          g.beginPath(); g.arc(x, y - 28, 3.2, 0, Math.PI * 2); g.fill();
          break;
        }
        default: {
          cube(g, x - 16, y, 32, 18, 5, { front: '#3a3152', side: '#2a2440', top: '#463b62' });
        }
      }
    }

    /* ── 꽃잎 ── */
    _initPetals() {
      this.petals = [];
      for (let i = 0; i < 46; i++) {
        this.petals.push({
          x: Math.random() * 400, y: Math.random() * 900,
          vx: 8 + Math.random() * 14, vy: 12 + Math.random() * 16,
          r: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 3,
          s: 2.4 + Math.random() * 2.6, a: 0.45 + Math.random() * 0.4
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
      const c = this.ctx;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (this.running && this.staticCanvas) this._draw(0);
    }

    /* ── 입력 ── */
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
          this.drag.x = (dx / m) * n;
          this.drag.y = (dy / m) * n;
        }
      };
      const onUp = (e) => {
        if (!this.drag.id || (e && e.pointerId !== this.drag.id)) return;
        const wasActive = this.drag.active;
        if (!wasActive && this.drag.sx != null) {
          const rect = cv.getBoundingClientRect();
          const wx = this.drag.sx - rect.left - this.view.x;
          const wy = this.drag.sy - rect.top - this.view.y;
          this.target = { x: wx, y: wy };
        }
        this.drag = { active: false, id: null, sx: null, sy: null, x: 0, y: 0, moved: false };
        if (this.joyEl && this.joyEl.classList) { /* noop */ }
      };
      cv.addEventListener('pointerdown', onDown);
      cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerup', onUp);
      cv.addEventListener('pointercancel', onUp);

      /* 조이스틱 */
      const joyEl = document.getElementById('joystick');
      const stick = joyEl ? joyEl.querySelector('.stick') : null;
      this.joyEl = joyEl;
      if (joyEl) {
        let id = null;
        const setStick = (dx, dy) => {
          if (stick) stick.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
        };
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
        if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', ' '].includes(k)) {
          if (k !== ' ') e.preventDefault();
          this.keys[k] = true;
          this.target = null;
        }
      });
      window.addEventListener('keyup', (e) => {
        const k = e.key.toLowerCase();
        this.keys[k] = false;
      });
    }

    /* ── 시작/정지 ── */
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
      const rot = this.spots.find((s) => s.id === 'rotary');
      if (rot) this.target = { x: rot.x, y: rot.y + 30 };
    }
    focusSpot(id) {
      const s = this.spots.find((x) => x.id === id);
      if (!s) return;
      this.player = { x: s.x + 22, y: s.y + 36 };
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

    _meters(a, b) {
      return Math.hypot(a.east - b.east, a.north - b.north);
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

      const moving = Math.hypot(vx, vy) > 0.08;
      if (moving) {
        const m = Math.hypot(vx, vy) || 1;
        vx /= m; vy /= m;
        const v = SPEED * Math.min(1, Math.hypot(vx, vy));
        p.x += vx * SPEED * dt;
        p.y += vy * SPEED * dt;
        if (Math.abs(vx) > 0.2) this.facing = vx > 0 ? 1 : -1;
        this.walkPhase += dt * 11;
      } else if (this.target) {
        const dx = this.target.x - p.x, dy = this.target.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d < 3) { this.target = null; this.walkPhase = 0; }
        else {
          p.x += (dx / d) * SPEED * dt;
          p.y += (dy / d) * SPEED * dt;
          if (Math.abs(dx) > 1) this.facing = dx > 0 ? 1 : -1;
          this.walkPhase += dt * 11;
        }
      } else {
        this.walkPhase *= 0.9;
      }

      /* 경계 */
      const pad = 40;
      p.x = Math.max(this.world.minX + pad, Math.min(this.world.maxX - pad, p.x));
      p.y = Math.max(this.world.minY + pad, Math.min(this.world.maxY - pad, p.y));

      /* 카메라 */
      const k2 = Math.min(1, dt * 4.2);
      this.cam.x += (p.x - this.cam.x) * k2;
      this.cam.y += (p.y - this.cam.y) * k2;

      /* 가까운 스팟 (화면에서 가까운 순) */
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
      const w = this.w, h = this.h;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, w, h);

      /* 배경 */
      const bg = c.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#171128');
      bg.addColorStop(1, '#0e0b1a');
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);

      const vx = w / 2 - this.cam.x;
      const vy = h / 2 - this.cam.y + CAM_OFF_Y;
      this.view.x = vx; this.view.y = vy;

      /* 정적 마을 — 넓은 화면에서는 디오라마처럼 테두리를 준다 */
      const bx = this.world.minX + vx, by = this.world.minY + vy;
      c.save();
      this._roundRect(c, bx, by, this.world.w, this.world.h, 30);
      c.shadowColor = 'rgba(0,0,0,.55)';
      c.shadowBlur = 42;
      c.shadowOffsetY = 16;
      c.fillStyle = '#1c1631';
      c.fill();
      c.shadowColor = 'transparent';
      c.clip();
      c.drawImage(this.staticCanvas, bx, by, this.world.w, this.world.h);
      c.restore();

      c.save();
      this._roundRect(c, bx, by, this.world.w, this.world.h, 30);
      c.strokeStyle = 'rgba(246,171,198,.16)';
      c.lineWidth = 1.4;
      c.stroke();
      c.restore();

      /* 클리어 스팟 빛 */
      for (const s of this.spots) {
        if (!this.cleared.has(s.id)) continue;
        const sx = s.x + vx, sy = s.y + vy;
        if (sx < -90 || sx > w + 90 || sy < -90 || sy > h + 90) continue;
        const pulse = 0.5 + Math.sin(this.time * 2 + s.x) * 0.12;
        const g = c.createRadialGradient(sx, sy - 12, 2, sx, sy - 12, 54);
        g.addColorStop(0, 'rgba(255,214,140,' + (0.34 * pulse + 0.16) + ')');
        g.addColorStop(1, 'rgba(255,214,140,0)');
        c.fillStyle = g;
        c.beginPath(); c.arc(sx, sy - 12, 54, 0, Math.PI * 2); c.fill();
      }

      /* 캐릭터 */
      this._drawPlayer(c, vx, vy);

      /* 꽃잎(화면 좌표) — 지도 판 안에서만 */
      c.save();
      this._roundRect(c, bx, by, this.world.w, this.world.h, 30);
      c.clip();
      this._drawPetals(c, dt, w, h);
      c.restore();

      /* 라벨 */
      this._drawLabels(c, vx, vy, w, h);
    }

    _drawPlayer(c, vx, vy) {
      const p = this.player;
      const sx = p.x + vx, sy = p.y + vy;
      const bob = Math.sin(this.walkPhase) * 2.2;
      const lift = Math.abs(Math.sin(this.walkPhase)) * 1.6;

      c.save();
      const halo = c.createRadialGradient(sx, sy - 26, 2, sx, sy - 26, 46);
      halo.addColorStop(0, 'rgba(255,214,232,.28)');
      halo.addColorStop(1, 'rgba(255,214,232,0)');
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
        c.fillStyle = '#f6abc6';
        c.beginPath(); c.arc(0, -30, 12, 0, Math.PI * 2); c.fill();
      }
      c.restore();

      /* 지금 여기 링 */
      c.strokeStyle = 'rgba(246,171,198,.55)';
      c.lineWidth = 1.6;
      c.beginPath(); c.ellipse(sx, sy + 2, 18, 6, 0, 0, Math.PI * 2); c.stroke();
    }

    _drawPetals(c, dt, w, h) {
      for (const pt of this.petals) {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.r += pt.vr * dt;
        if (pt.y > h + 12) { pt.y = -12; pt.x = Math.random() * w; }
        if (pt.x > w + 12) pt.x = -12;
        c.save();
        c.translate(pt.x, pt.y);
        c.rotate(pt.r);
        c.globalAlpha = pt.a;
        c.fillStyle = '#ffc7dc';
        c.beginPath();
        c.ellipse(0, 0, pt.s, pt.s * 0.55, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      c.globalAlpha = 1;
    }

    _drawLabels(c, vx, vy, w, h) {
      c.textAlign = 'center';
      for (const s of this.spots) {
        const sx = s.x + vx, sy = s.y + vy;
        if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 60) continue;
        const isStage = s.type === 'stage';
        const done = this.cleared.has(s.id);
        const isNear = this.near && this.near.id === s.id;
        const name = s.short || s.name;
        const yOff = this._labelOffset(s);

        c.font = (isNear ? '700 ' : '400 ') + '11.5px "Gowun Dodum", sans-serif';
        const tw = c.measureText(name).width;
        const bw = tw + (done ? 24 : 16);
        const bh = 19;
        const bx = sx - bw / 2 + this._labelShift(s), by = sy - yOff - bh;

        c.fillStyle = isNear ? 'rgba(251,244,232,.96)' : 'rgba(16,12,28,.72)';
        this._roundRect(c, bx, by, bw, bh, 9);
        c.fill();
        c.strokeStyle = isNear ? 'rgba(255,255,255,.9)' : (isStage ? 'rgba(246,171,198,.42)' : 'rgba(255,255,255,.16)');
        c.lineWidth = 1;
        c.stroke();

        c.fillStyle = isNear ? '#241c33' : (isStage ? '#ffd9e7' : '#c9bde0');
        const tx = sx + this._labelShift(s);
        c.fillText(name, tx - (done ? 7 : 0), by + 13.4);
        if (done) {
          c.fillStyle = '#df6f99';
          c.font = '700 10px sans-serif';
          c.fillText('✿', tx + tw / 2 + 3, by + 13);
        }
        if (isStage && !done) {
          c.fillStyle = 'rgba(232,200,138,.9)';
          c.beginPath(); c.arc(bx + 7, by - 2, 2.2, 0, Math.PI * 2); c.fill();
        }
      }
    }

    _labelOffset(s) {
      switch (s.id) {
        case 'jehwang': return 96;
        case 'station': return 58;
        case 'hexa': return 62;
        case 'heukbaek': return 54;
        case 'post': return 48;
        case 'history': return 34;
        case 'wonhaeru': return 34;
        case 'namwon': return 28;
        case 'bukwon': return 36;
        case 'rotary': return 84;
        default: return 32;
      }
    }

    _labelShift(s) {
      switch (s.id) {
        case 'history': return -30;
        case 'heukbaek': return 22;
        case 'hexa': return -12;
        case 'wonhaeru': return -6;
        case 'post': return 10;
        case 'rotary': return 26;
        default: return 0;
      }
    }

    _roundRect(c, x, y, w, h, r) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }
  }

  window.JM = window.JM || {};
  window.JM.Metaverse = Metaverse;
  window.JM.project = project;
})();
