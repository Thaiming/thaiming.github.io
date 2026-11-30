/* 진해 중앙로 미스테리 산책 — 앱 로직 */
(function () {
  'use strict';

  const META = JM.META;
  const STAGES = JM.SPOTS;
  const EXTRAS = JM.EXTRA_SPOTS;
  const KEY = META.storageKey;

  /* ───────── 상태 ───────── */
  const state = {
    cleared: {},          // id: true
    name: '',
    test: false,
    sound: false,
    started: false
  };

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s && typeof s === 'object') {
        state.cleared = s.cleared || {};
        state.name = s.name || '';
        state.test = !!s.test;
        state.sound = false; // 소리는 항상 사용자가 켜도록
        state.started = !!s.started;
      }
    } catch (e) { /* 저장값이 깨져도 새로 시작 */ }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }
  const clearedCount = () => STAGES.filter((s) => state.cleared[s.id]).length;
  const isDone = () => clearedCount() === STAGES.length;

  /* ───────── 유틸 ───────── */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  let toastTimer = null;
  function toast(msg) {
    let el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }
  function vibrate(ms) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }

  /* ───────── GPS 현장 인증 ───────── */
  const Geo = {
    mode: 'field',   // field | test | metaverse
    spot: null,
    status: 'idle',  // idle | checking | arrived | far | denied | unsupported | error
    dist: null,
    radius: null,
    acc: null,
    point: '',
    fixAt: 0
  };

  function distanceM(lat1, lng1, lat2, lng2) {
    const R = 6371000, toRad = Math.PI / 180;
    const dLat = (lat2 - lat1) * toRad;
    const dLng = (lng2 - lng1) * toRad;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  /* 스팟마다 인정하는 지점: 기본은 스팟 좌표 한 곳, 넓은 곳은 points 여러 곳 */
  function geoPoints(spot) {
    const g = spot.geo || {};
    if (g.points && g.points.length) {
      return g.points.map((p) => ({ lat: p.lat, lng: p.lng, r: p.r || g.r || 100, label: p.label || '' }));
    }
    return [{ lat: spot.lat, lng: spot.lng, r: g.r || 100, label: '' }];
  }
  function nearestPoint(spot, lat, lng) {
    let best = null;
    geoPoints(spot).forEach((p) => {
      const d = distanceM(lat, lng, p.lat, p.lng);
      if (!best || (d - p.r) < (best.dist - best.radius)) best = { dist: Math.round(d), radius: p.r, label: p.label };
    });
    return best;
  }

  function locate() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { resolve({ status: 'unsupported' }); return; }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({
          status: 'ok',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: Math.round(pos.coords.accuracy || 0)
        }),
        (err) => resolve({ status: err && err.code === 1 ? 'denied' : 'error' }),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    });
  }

  function fmtDist(m) {
    if (m == null) return '-';
    return m >= 1000 ? (m / 1000).toFixed(1) + 'km' : m + 'm';
  }

  function renderGeo() {
    const body = $('#geo-body');
    if (!body) return;
    const box = $('#geo');
    const badge = $('#geo-badge');
    const btn = $('#geo-check');
    const st = Geo.status;

    if (box) box.className = 'geo ' + (st === 'arrived' ? 'arrived' : (st === 'far' || st === 'denied' ? 'far' : ''));
    if (badge) {
      badge.textContent = st === 'arrived' ? '인증 완료'
        : st === 'far' ? '이동 필요'
        : st === 'denied' ? '권한 필요'
        : st === 'checking' ? '확인 중' : '현장 인증 중';
    }
    if (btn) btn.disabled = st === 'checking';

    const accNote = (Geo.acc && Geo.acc > 30) ? ' · GPS 오차 ±' + Geo.acc + 'm' : '';
    if (st === 'checking' || st === 'idle') {
      body.innerHTML = '현재 위치를 확인하는 중이에요…';
    } else if (st === 'arrived') {
      body.innerHTML = '<b>📍 현장 도착 확인됨 (현재 ' + fmtDist(Geo.dist) + ')</b>' +
        (Geo.point ? ' · ' + Geo.point : '') + '<br>이제 정답을 입력할 수 있어요.' + accNote;
    } else if (st === 'far') {
      body.innerHTML = '현재 약 <b>' + fmtDist(Geo.dist) + '</b> 떨어져 있어요 · <b>' + Geo.radius + 'm</b> 안으로 이동해 주세요.<br>' +
        '<span class="geo-sub">장소 앞에서 「내 위치 다시 확인」을 눌러 주세요.</span>' + accNote;
    } else if (st === 'denied') {
      body.innerHTML = '<b>위치 권한이 꺼져 있어요.</b><br>브라우저 주소창의 자물쇠(또는 설정 → 이 사이트의 위치 접근)에서 위치를 허용한 뒤 「내 위치 다시 확인」을 눌러 주세요.';
    } else if (st === 'unsupported') {
      body.innerHTML = '<b>이 브라우저에서는 위치 확인을 쓸 수 없어요.</b><br>집에서 미리 보려면 인트로의 <b>테스트 모드</b>나 <b>메타버스 걷기</b>를 쓰세요.';
    } else {
      body.innerHTML = '<b>위치를 확인하지 못했어요.</b><br>잠시 뒤 다시 시도해 주세요. 건물 안이나 지하에서는 위치가 잘 잡히지 않아요.';
    }
  }

  function applyGeoLock() {
    const input = $('#answer-input');
    if (!input) return;
    const unlocked = Geo.mode !== 'field' || Geo.status === 'arrived';
    input.disabled = !unlocked;
    const btn = $('#answer-submit');
    if (btn) btn.disabled = !unlocked;
    const lock = $('#answer-lock');
    if (lock) lock.classList.toggle('hidden', unlocked);
  }

  async function refreshGeo(spot) {
    if (Geo.mode !== 'field' || !spot) return;
    const target = spot;
    Geo.status = 'checking';
    renderGeo(); applyGeoLock();
    const res = await locate();
    if (Geo.spot !== target || Geo.mode !== 'field') return; // 시트가 바뀌었으면 버림
    if (res.status !== 'ok') {
      Geo.status = res.status;
      Geo.fixAt = 0;
      renderGeo(); applyGeoLock();
      return;
    }
    const near = nearestPoint(target, res.lat, res.lng);
    Geo.dist = near.dist; Geo.radius = near.radius; Geo.point = near.label; Geo.acc = res.acc;
    Geo.fixAt = Date.now();
    Geo.status = near.dist <= near.radius ? 'arrived' : 'far';
    renderGeo(); applyGeoLock();
    if (Geo.status === 'arrived') {
      vibrate(30);
      toast('현장 도착 확인됨 · 정답을 입력할 수 있어요');
    }
  }

  /* ───────── 소리 (외부 파일 없이 WebAudio) ───────── */
  const Sound = {
    ctx: null, on: false, ambientGain: null, noiseSrc: null,
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    },
    setOn(on) {
      this.on = on;
      const ctx = this.ensure();
      if (!ctx) return;
      if (on) this.startAmbient(); else this.stopAmbient();
    },
    startAmbient() {
      const ctx = this.ctx;
      if (!ctx || this.noiseSrc) return;
      const len = ctx.sampleRate * 3;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        d[i] = last * 3.2;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 620;
      const g = ctx.createGain(); g.gain.value = 0.05;
      src.connect(lp).connect(g).connect(ctx.destination);
      src.start();
      this.noiseSrc = src; this.ambientGain = g;
    },
    stopAmbient() {
      if (this.noiseSrc) { try { this.noiseSrc.stop(); } catch (e) {} this.noiseSrc = null; }
    },
    chime(kind) {
      if (!this.on) return;
      const ctx = this.ensure();
      if (!ctx) return;
      const notes = kind === 'no' ? [220, 196] : [523.25, 659.9, 784];
      notes.forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        const t0 = ctx.currentTime + i * 0.09;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.16, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.1);
        o.connect(g).connect(ctx.destination);
        o.start(t0); o.stop(t0 + 1.2);
      });
    }
  };

  /* ───────── 라우팅 ───────── */
  let mv = null;
  function go(id) {
    $$('.screen').forEach((s) => s.classList.remove('active'));
    const el = document.getElementById('screen-' + id);
    if (el) el.classList.add('active');
    if (id === 'map') {
      initMap();
      mv && mv.start();
      updateMapProgress();
    } else {
      mv && mv.stop();
    }
    if (id === 'list') renderList();
    if (id === 'intro') renderIntro();
    if (id === 'final') renderCert();
    $('#app').dataset.screen = id;
  }

  /* ───────── 인트로 ───────── */
  function renderIntro() {
    const n = clearedCount();
    const resume = $('#btn-resume');
    if (n > 0) {
      resume.classList.remove('hidden');
      $('#resume-count').textContent = n + '/' + STAGES.length;
    } else {
      resume.classList.add('hidden');
    }
    const t = $('#btn-testmode');
    t.setAttribute('aria-pressed', String(state.test));
    t.textContent = state.test ? '테스트 모드 켜짐' : '테스트 모드';
    const s = $('#btn-sound');
    s.setAttribute('aria-pressed', String(Sound.on));
    s.textContent = Sound.on ? '소리 켜짐' : '소리 끔';
  }

  /* ───────── 목록 ───────── */
  function walkLine(s) {
    if (s.walk) {
      const m = s.walk.m >= 1000 ? (s.walk.m / 1000).toFixed(1) + 'km' : s.walk.m + 'm';
      return '다음 · ' + s.walk.to + ' 도보 ' + s.walk.min + '분 · ' + m;
    }
    if (s.climb) return '코스 끝 · ' + s.climb.to + '까지 계단 도보 ' + s.climb.min + '분 · ' + s.climb.m + 'm';
    return '';
  }

  function renderList() {
    const n = clearedCount();
    $('#list-progress-text').textContent = n + ' / ' + STAGES.length;
    $('#list-progress-bar').style.width = (n / STAGES.length * 100) + '%';

    const modeNote = $('#list-mode');
    if (modeNote) {
      if (state.test) {
        modeNote.className = 'mode-note test';
        modeNote.textContent = '테스트 모드 · GPS 현장 인증 없이 정답 처리 가능';
      } else {
        modeNote.className = 'mode-note';
        modeNote.textContent = '현장 GPS 인증 모드 · 장소에 도착해야 정답이 인정됩니다';
      }
    }

    const wrap = $('#stage-list');
    wrap.innerHTML = '';
    STAGES.forEach((s) => {
      const done = !!state.cleared[s.id];
      const b = document.createElement('button');
      b.className = 'stage-card' + (done ? ' done' : '');
      b.innerHTML =
        '<span class="no">' + (done ? '✿' : s.no) + '</span>' +
        '<span class="meta">' +
          '<h3>' + s.name + (done ? ' <span class="badge">단서 획득</span>' : '') + '</h3>' +
          '<p>' + s.addr + '</p>' +
          '<span class="state">' + (done ? '완료 · 다시 읽기' : s.tag) + '</span>' +
          '<span class="walk">' + walkLine(s) + '</span>' +
        '</span>';
      b.addEventListener('click', () => openStage(s.id));
      wrap.appendChild(b);
    });

    const tips = $('#tips-body');
    if (!tips.dataset.done) {
      tips.innerHTML = JM.TIPS.map((t) => '<div class="tip"><b>' + t.t + '</b><span>' + t.d + '</span></div>').join('');
      tips.dataset.done = '1';
    }
  }

  /* ───────── 스테이지 시트 ───────── */
  function stageById(id) { return STAGES.find((s) => s.id === id); }

  function openStage(id, opts) {
    const s = stageById(id);
    if (!s) return;
    const done = !!state.cleared[s.id];
    const gate = state.test ? 'test' : ((opts && opts.mode === 'metaverse') ? 'metaverse' : 'field');
    Geo.mode = gate; Geo.spot = s;
    Geo.status = 'idle'; Geo.dist = null; Geo.radius = null; Geo.acc = null; Geo.point = ''; Geo.fixAt = 0;

    $('#stage-no').textContent = done ? '✿' : s.no;
    $('#stage-name').textContent = s.name;
    $('#stage-tag').textContent = s.tag;

    const body = $('#stage-body');
    let html = '';

    /* 도착 안내 */
    html +=
      '<div class="arrive">' +
        '<div class="pin">도착 안내 · SPOT ' + s.no + '</div>' +
        '<div class="addr">' + s.addr + '</div>' +
        '<p>' + s.arrive + '</p>' +
        '<div class="map-links">' +
          (s.kakao ? '<a class="kakao" href="' + s.kakao + '" target="_blank" rel="noopener">카카오맵</a>' : '') +
          '<a href="' + s.naver + '" target="_blank" rel="noopener">네이버 지도</a>' +
          '<a href="#" data-mapgo="1">메타버스에서 보기</a>' +
        '</div>' +
      '</div>';

    /* 현장 GPS 인증 / 모드 배지 */
    if (!done) {
      if (gate === 'field') {
        html +=
          '<div class="geo" id="geo">' +
            '<div class="geo-head"><span class="geo-dot"></span><b>현장 GPS 인증</b>' +
              '<span class="geo-badge" id="geo-badge">현장 인증 중</span></div>' +
            '<div class="geo-body" id="geo-body">현재 위치를 확인하는 중이에요…</div>' +
            '<div class="geo-actions"><button id="geo-check">내 위치 다시 확인</button></div>' +
          '</div>';
      } else {
        html +=
          '<div class="geo bypass" id="geo">' +
            '<div class="geo-head"><span class="geo-dot"></span><b>' +
              (gate === 'test' ? '테스트 모드' : '메타버스 모드') + '</b>' +
              '<span class="geo-badge alt" id="geo-badge">GPS 인증 생략</span></div>' +
            '<div class="geo-body" id="geo-body">' + (gate === 'test'
              ? '테스트 모드가 켜져 있어 실제 위치 확인 없이 정답을 넣어 볼 수 있어요. 인트로에서 테스트 모드를 끄면 현장 인증이 켜집니다.'
              : '메타버스 지도에서 하람이가 이 장소에 도착했으니, 실제 위치 확인 없이 단서를 풀 수 있어요.') + '</div>' +
          '</div>';
      }
    }

    /* 이야기 */
    html += '<div class="story">' +
      '<div class="story-head">' +
        '<div class="avatar"><img src="assets/character-avatar.png" alt="하람"></div>' +
        '<div class="nm"><b>하람</b>의 기록 · ' + s.short + '</div>' +
      '</div>';
    s.story.forEach((p) => { html += '<p>' + p + '</p>'; });
    html += '</div>';

    /* 퍼즐 */
    if (!done) {
      html +=
        '<div class="puzzle" id="puzzle">' +
          '<div class="puzzle-title">현장 추리 <span class="tag">' +
            (s.puzzle.type === 'number' ? '숫자' : '단어') + ' 입력</span></div>' +
          '<p class="puzzle-q">' + s.puzzle.question + '</p>' +
          '<div class="answer-row">' +
            '<input id="answer-input" type="text" autocomplete="off" ' +
              (s.puzzle.type === 'number' ? 'inputmode="numeric" ' : '') +
              'placeholder="' + s.puzzle.placeholder + '">' +
            '<button id="answer-submit">확인</button>' +
          '</div>' +
          '<div class="answer-lock hidden" id="answer-lock">📍 현장 도착이 확인되면 정답을 입력할 수 있어요.</div>' +
          '<div class="feedback" id="feedback" aria-live="polite"></div>' +
          '<div class="hints">' +
            '<button class="hint-btn" data-hint="1">힌트 1 <span>열기</span></button>' +
            '<div class="hint-text hidden" data-hintbody="1">' + s.puzzle.hint1 + '</div>' +
            '<button class="hint-btn" data-hint="2">힌트 2 <span>열기</span></button>' +
            '<div class="hint-text hidden" data-hintbody="2">' + s.puzzle.hint2 + '</div>' +
          '</div>' +
        '</div>';
    } else {
      html +=
        '<div class="solved-note">✓ 이곳의 단서를 이미 찾았습니다. 이야기와 단서를 다시 읽어 보세요.</div>' +
        '<div class="clue shake-in">' +
          '<div class="seal">✿</div>' +
          '<div class="lab">' + s.clue.label + '</div>' +
          '<p>' + s.clue.text + '</p>' +
        '</div>';
    }

    /* 테스트 도구 */
    if (state.test) {
      html += '<div class="test-tools">' +
        (done ? '' : '<button data-test="solve">이 단계 정답 처리(테스트)</button>') +
        '<button data-test="hints">힌트 모두 보기</button>' +
        '<button data-test="reset">진행 초기화</button>' +
      '</div>';
    }

    /* 출처 */
    if (s.sources && s.sources.length) {
      html += '<div class="src">자료 · ' + s.sources.map((x) =>
        '<a href="' + x.u + '" target="_blank" rel="noopener">' + x.t + '</a>').join(' · ') + '</div>';
    }

    body.innerHTML = html;
    body.scrollTop = 0;

    /* 이벤트 */
    const input = $('#answer-input');
    const submit = $('#answer-submit');
    if (input) {
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') checkAnswer(s); });
      setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (e) {} }, 380);
    }
    if (submit) submit.addEventListener('click', () => checkAnswer(s));

    const geoBtn = $('#geo-check');
    if (geoBtn) geoBtn.addEventListener('click', () => refreshGeo(s));
    applyGeoLock();
    if (gate === 'field' && !done) refreshGeo(s);

    $$('#stage-body .hint-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = btn.dataset.hint;
        const t = body.querySelector('[data-hintbody="' + n + '"]');
        if (!t) return;
        t.classList.toggle('hidden');
        btn.querySelector('span').textContent = t.classList.contains('hidden') ? '열기' : '접기';
      });
    });

    const mapgo = body.querySelector('[data-mapgo]');
    if (mapgo) mapgo.addEventListener('click', (e) => {
      e.preventDefault();
      closeSheet('#sheet-stage');
      go('map');
      setTimeout(() => { if (mv) mv.focusSpot(s.id); }, 240);
    });

    body.querySelectorAll('[data-test]').forEach((b) => {
      b.addEventListener('click', () => {
        const t = b.dataset.test;
        if (t === 'solve') { markSolved(s, true); }
        if (t === 'hints') {
          body.querySelectorAll('.hint-text').forEach((h) => h.classList.remove('hidden'));
          body.querySelectorAll('.hint-btn span').forEach((sp) => { sp.textContent = '접기'; });
        }
        if (t === 'reset') {
          if (confirm('진행 상황을 모두 지우고 처음부터 시작할까요?')) {
            state.cleared = {}; save(); JM.Rewards.clearPassport(); closeSheet('#sheet-stage'); go('intro'); toast('진행을 초기화했어요');
          }
        }
      });
    });

    /* 하단 버튼 */
    const foot = $('#stage-foot');
    const idx = STAGES.findIndex((x) => x.id === s.id);
    const next = STAGES[idx + 1];
    if (done) {
      if (isDone()) {
        foot.innerHTML = '<button class="btn pad" id="foot-main">사진 복원하고 인증 카드 받기</button>';
        $('#foot-main').addEventListener('click', () => { closeSheet('#sheet-stage'); go('final'); });
      } else if (next) {
        foot.innerHTML = '<button class="btn pad" id="foot-main">다음 장소 · ' + next.short + '</button>';
        $('#foot-main').addEventListener('click', () => openStage(next.id));
      } else {
        foot.innerHTML = '<button class="btn pad" id="foot-main">목록으로</button>';
        $('#foot-main').addEventListener('click', () => { closeSheet('#sheet-stage'); go('list'); });
      }
    } else {
      foot.innerHTML = '<button class="btn pad" id="foot-main">현장 퍼즐 보기 ↓</button>';
      $('#foot-main').addEventListener('click', () => {
        const p = body.querySelector('#puzzle');
        if (p) p.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const inp = body.querySelector('#answer-input');
        if (inp) setTimeout(() => { try { inp.focus({ preventScroll: true }); } catch (e) {} }, 420);
      });
    }

    openSheet('#sheet-stage');

    if (opts && opts.focus === 'clue') {
      setTimeout(() => {
        const cl = body.querySelector('.clue');
        if (cl) cl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 160);
    }
  }

  function normalize(v) {
    return String(v).replace(/\s+/g, '').replace(/[,\.]/g, '').toLowerCase();
  }
  async function checkAnswer(s) {
    const input = $('#answer-input');
    const fb = $('#feedback');
    if (!input) return;

    /* 현장 모드에서는 GPS 도착이 확인돼야 정답을 인정합니다. */
    if (Geo.mode === 'field') {
      const fresh = Geo.status === 'arrived' && (Date.now() - Geo.fixAt) < 120000;
      if (!fresh) await refreshGeo(s);
      if (Geo.status !== 'arrived') {
        if (fb) {
          fb.className = 'feedback no';
          fb.textContent = Geo.status === 'far'
            ? '현장 도착이 확인돼야 정답이 인정돼요. 지금은 장소에서 약 ' + fmtDist(Geo.dist) + ' 떨어져 있어요.'
            : '현장 도착이 확인돼야 정답이 인정돼요. 「내 위치 다시 확인」을 눌러 주세요.';
        }
        return;
      }
    }

    const raw = input.value.trim();
    if (!raw) { input.focus(); return; }
    const norm = normalize(raw);
    const ok = s.puzzle.answers.some((a) => normalize(a) === norm);
    if (ok) {
      fb.className = 'feedback ok';
      fb.textContent = '정답입니다. 단서가 열렸어요 ✿';
      Sound.chime('ok');
      vibrate(40);
      markSolved(s, false);
    } else {
      fb.className = 'feedback no';
      fb.textContent = '아직이에요. 장소를 한 번 더 둘러보거나 힌트를 열어 보세요.';
      input.classList.add('shake');
      Sound.chime('no');
      setTimeout(() => input.classList.remove('shake'), 340);
    }
  }

  function markSolved(s) {
    const first = !state.cleared[s.id];
    state.cleared[s.id] = true;
    save();
    if (mv) mv.setCleared(Object.keys(state.cleared));
    if (mv && mv.near) showPill(mv.near);
    updateMapProgress();
    const mode = Geo.mode === 'metaverse' ? { mode: 'metaverse' } : undefined;
    if (first) setTimeout(() => openStage(s.id, Object.assign({ focus: 'clue' }, mode)), 420);
    else openStage(s.id, Object.assign({ focus: 'clue' }, mode));
  }

  /* ───────── 정보 시트 ───────── */
  function openInfo(id) {
    const s = EXTRAS.find((x) => x.id === id);
    if (!s) return;
    $('#info-name').textContent = s.name;
    $('#info-tag').textContent = s.tag || '';
    const body = $('#info-body');
    body.innerHTML =
      '<div class="arrive">' +
        '<div class="pin">이야기 스팟</div>' +
        '<div class="addr">' + s.addr + '</div>' +
        '<div class="map-links">' +
          (s.kakao ? '<a class="kakao" href="' + s.kakao + '" target="_blank" rel="noopener">카카오맵</a>' : '') +
          '<a href="' + s.naver + '" target="_blank" rel="noopener">네이버 지도</a>' +
        '</div>' +
      '</div>' +
      '<div class="story info-story">' + s.story.map((p) => '<p>' + p + '</p>').join('') + '</div>';
    $('#info-foot').innerHTML = '<button class="btn pad alt" id="info-ok">닫기</button>';
    $('#info-ok').addEventListener('click', () => closeSheet('#sheet-info'));
    openSheet('#sheet-info');
  }

  function openLetter() {
    $('#info-name').textContent = '편지 한 통';
    $('#info-tag').textContent = '1955년 봄, 진해 중앙로';
    const body = $('#info-body');
    body.innerHTML =
      '<div class="story info-story">' +
        JM.PROLOGUE.map((p, i) => '<p style="' + (i === 0 ? 'font-family:var(--serif);color:#8a7a9c;font-size:12.5px' : '') + '">' + p + '</p>').join('') +
      '</div>' +
      '<div class="clue"><div class="seal">✿</div><div class="lab">탐방 안내</div>' +
        '<p>여섯 곳에서 단서를 모으면 사진이 복원됩니다. 실제로 걸어도 되고, 메타버스 지도에서 하람이와 함께 걸어도 좋아요.</p></div>';
    $('#info-foot').innerHTML = '<button class="btn pad" id="info-go">첫 단서를 찾으러 가기</button>';
    $('#info-go').addEventListener('click', () => {
      closeSheet('#sheet-info');
      state.started = true; save();
      go('list');
    });
    openSheet('#sheet-info');
  }

  /* ───────── 시트 열고 닫기 ───────── */
  function openSheet(sel) {
    const el = $(sel);
    el.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeSheet(sel) {
    $(sel).classList.remove('open');
    document.body.style.overflow = '';
  }

  /* ───────── 메타버스 ───────── */
  function initMap() {
    if (mv) { mv.setCleared(Object.keys(state.cleared)); return; }
    const canvas = $('#map-canvas');
    mv = new JM.Metaverse(canvas, {
      onNear: (spot) => showPill(spot)
    });
    mv.setCleared(Object.keys(state.cleared));
    window.__mv = mv;

    const pill = $('#spot-pill');
    pill.querySelector('.pill-btn').addEventListener('click', () => {
      const s = mv.near;
      if (!s) return;
      if (s.type === 'stage') openStage(s.id, { mode: 'metaverse' }); else openInfo(s.id);
    });

    window.addEventListener('resize', () => { if (mv) mv.resize(); });
    window.addEventListener('orientationchange', () => setTimeout(() => mv && mv.resize(), 250));
  }

  function showPill(spot) {
    const pill = $('#spot-pill');
    if (!spot) { pill.classList.add('hidden'); return; }
    const done = !!state.cleared[spot.id];
    pill.querySelector('.pill-name').textContent = spot.short || spot.name;
    const btn = pill.querySelector('.pill-btn');
    if (spot.type === 'stage') {
      btn.textContent = done ? '단서 다시 보기' : '들어가서 단서 풀기';
    } else {
      btn.textContent = '이야기 보기';
    }
    pill.classList.remove('hidden');
  }

  function updateMapProgress() {
    const n = clearedCount();
    const bar = $('#map-progress-bar');
    if (bar) bar.style.width = (n / STAGES.length * 100) + '%';
  }

  /* ───────── 인증 카드 ───────── */
  function renderCert() {
    const n = clearedCount();
    JM.Rewards.markIfDone();
    const today = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
    const name = state.name || '';
    const stamps = STAGES.map((s) =>
      '<div class="stamp"><div class="ico">✿</div><div class="nm">' + s.short + '</div></div>').join('');

    $('#certificate').innerHTML =
      '<div class="cert-brand">SCOONA MATATA · 巡</div>' +
      '<div class="cert-title">벚꽃 아래,<br>팔거리의 편지</div>' +
      '<div class="cert-sub">진해 중앙로 미스테리 산책 · 탐방 인증</div>' +
      '<div class="cert-face"><img src="assets/character.png" alt="하람"></div>' +
      '<p class="cert-line">여덟 갈래 길과 365계단을 지나,<br>1955년 봄의 사진 한 장을 되찾았습니다.</p>' +
      '<div class="cert-name"><input id="cert-name" maxlength="12" placeholder="이름" value="' + name.replace(/"/g, '&quot;') + '"><span>님의 기록</span></div>' +
      '<div class="stamps">' + stamps + '</div>' +
      '<div class="cert-date"><span>단서 ' + n + ' / ' + STAGES.length + '</span><span>' + today + '</span></div>' +
      '<div class="cert-quote">“중원광장은 진해의 시작 버튼.<br>그 버튼을 누른 봄을 기록했습니다.”</div>';

    const input = $('#cert-name');
    input.addEventListener('input', () => {
      state.name = input.value;
      save();
    });

    JM.Rewards.render('#reward-zone');
  }

  function shareCert() {
    const n = clearedCount();
    const text = '진해 중앙로 미스테리 산책 「벚꽃 아래, 팔거리의 편지」 — 단서 ' + n + '/6 완주! ' +
      (state.name ? state.name + ' 님의 기록. ' : '') + 'https://thaiming.github.io/jinhae-mystery/';
    if (navigator.share) {
      navigator.share({ title: '벚꽃 아래, 팔거리의 편지', text, url: 'https://thaiming.github.io/jinhae-mystery/' })
        .catch(() => {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => toast('인증 문구를 복사했어요')).catch(() => toast(text));
    } else {
      toast('스크린샷으로 인증 카드를 저장해 보세요');
    }
  }

  /* ───────── 바인딩 ───────── */
  function bind() {
    $('#btn-start').addEventListener('click', openLetter);
    $('#btn-metaverse').addEventListener('click', () => go('map'));
    $('#btn-resume').addEventListener('click', () => go('list'));
    $('#btn-testmode').addEventListener('click', () => {
      state.test = !state.test; save(); renderIntro();
      toast(state.test ? '테스트 모드: 힌트 전체 보기·정답 처리가 열립니다' : '테스트 모드를 껐어요');
    });
    $('#btn-sound').addEventListener('click', () => {
      Sound.setOn(!Sound.on);
      renderIntro();
      toast(Sound.on ? '바람 소리와 종소리를 켰어요' : '소리를 껐어요');
    });

    $('#stage-close').addEventListener('click', () => closeSheet('#sheet-stage'));
    $('#info-close').addEventListener('click', () => closeSheet('#sheet-info'));
    $('#sheet-stage').addEventListener('click', (e) => { if (e.target.id === 'sheet-stage') closeSheet('#sheet-stage'); });
    $('#sheet-info').addEventListener('click', (e) => { if (e.target.id === 'sheet-info') closeSheet('#sheet-info'); });

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-go]');
      if (btn) { go(btn.dataset.go); }
    });

    $('#btn-recenter').addEventListener('click', () => { if (mv) mv.recenter(); });
    $('#btn-share').addEventListener('click', shareCert);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeSheet('#sheet-stage'); closeSheet('#sheet-info'); }
    });
  }

  /* ───────── 시작 ───────── */
  load();
  JM.Rewards.setup({
    appId: META.passportId || 'jinhae',
    key: META.storageKey,
    rewards: JM.REWARDS,
    zone: '#reward-zone',
    done: isDone,
    cleared: clearedCount,
    total: () => STAGES.length,
    toast
  });
  bind();
  renderIntro();
  go('intro');

  window.JM.app = { state, go, openStage, openInfo, Sound };
})();
