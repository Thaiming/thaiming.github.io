/* 창원 미스테리 시리즈 — 완주 리워드 (공통)
   · 현지인 비밀 로컬 팁 해금
   · 로컬 제휴 쿠폰 슬롯(샘플) + 직원 확인/사용 처리
   · 4부작 마스터 패스포트 기록 (localStorage 공유 키)
   앱은 JM.Rewards.setup({...}) 후 JM.Rewards.render(zoneEl)을 호출합니다. */
(function () {
  'use strict';

  const PASSPORT_KEY = 'changwon-mystery:passport';
  const PASSPORT_ORDER = ['jinhae', 'masan', 'changwon', 'seongsan'];
  const PASSPORT_NAMES = {
    jinhae: '진해 · 벚꽃 아래, 팔거리의 편지',
    masan: '마산 · 불종거리, 새벽 두 시',
    changwon: '창원 · 호수에 비친 초록 편지',
    seongsan: '성산패총 · 조개더미 아래 2,000년'
  };

  let cfg = null;
  let coupon = null;

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const v = JSON.parse(raw);
      return v && typeof v === 'object' ? v : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function readPassport() {
    const p = readJSON(PASSPORT_KEY, {});
    return p && typeof p === 'object' ? p : {};
  }
  function passportCount(p) {
    const data = p || readPassport();
    return PASSPORT_ORDER.filter((id) => data[id] && data[id].at).length;
  }
  function markPassport(appId) {
    if (!appId) return;
    const p = readPassport();
    if (!p[appId] || !p[appId].at) {
      p[appId] = { at: new Date().toISOString() };
      p.v = 1;
      writeJSON(PASSPORT_KEY, p);
    }
  }
  function clearPassport(appId) {
    const p = readPassport();
    if (p[appId]) { delete p[appId]; writeJSON(PASSPORT_KEY, p); }
  }

  function couponKey() { return (cfg && cfg.key ? cfg.key : 'changwon-mystery') + ':coupon'; }
  function loadCoupon() {
    coupon = readJSON(couponKey(), null);
  }
  function saveCoupon(c) { coupon = c; writeJSON(couponKey(), c); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtDate(iso) {
    const d = iso ? new Date(iso) : new Date();
    return d.toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
  }
  function couponCode(iso) {
    const d = iso ? new Date(iso) : new Date();
    const yy = String(d.getFullYear()).slice(2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    let h = 0;
    const seed = cfg.appId + yy + mm + dd;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    let n = h;
    for (let i = 0; i < 4; i++) { out += chars[n % chars.length]; n = Math.floor(n / 7) + 13; }
    return 'SCOONA-' + yy + mm + dd + '-' + out;
  }

  function mapLinks(t) {
    let html = '<div class="rw-links">';
    if (t.kakao) html += '<a class="kakao" href="' + esc(t.kakao) + '" target="_blank" rel="noopener">카카오맵</a>';
    if (t.naver) html += '<a href="' + esc(t.naver) + '" target="_blank" rel="noopener">네이버 지도</a>';
    html += '</div>';
    return html;
  }

  function renderCoupon() {
    const c = (cfg.rewards && cfg.rewards.coupon) || {};
    loadCoupon();
    if (coupon && coupon.used) {
      return '<div class="coupon used">' +
        '<div class="cp-top"><span class="cp-brand">SCOONA MATATA</span><span class="cp-sample">사용 완료</span></div>' +
        '<div class="cp-store">' + esc(c.store) + '</div>' +
        '<div class="cp-benefit">' + esc(c.benefit) + '</div>' +
        '<div class="cp-used"><b>✓ 사용 완료</b><span>' + fmtDate(coupon.at) + ' · 코드 ' + esc(coupon.code) + '</span></div>' +
        '<div class="cp-terms">' + esc(c.terms || '') + '</div>' +
        '</div>';
    }
    return '<div class="coupon">' +
      '<div class="cp-top"><span class="cp-brand">SCOONA MATATA</span><span class="cp-sample">제휴 매장 협의용 샘플</span></div>' +
      '<div class="cp-store">' + esc(c.store) + '</div>' +
      '<div class="cp-benefit">' + esc(c.benefit) + '</div>' +
      '<div class="cp-terms">' + esc(c.terms || '') + '</div>' +
      '<button class="cp-btn" id="cp-use">직원 확인 / 사용 처리</button>' +
      '</div>';
  }

  function renderZone(zone) {
    if (!zone) return;
    const done = cfg.done ? cfg.done() : false;
    const n = cfg.cleared ? cfg.cleared() : 0;
    const total = cfg.total ? cfg.total() : 0;
    const rw = cfg.rewards || {};
    const tips = rw.tips || [];

    let html = '<section class="rw">' +
      '<div class="rw-head"><span class="rw-badge">완주 리워드</span>' +
      '<h3>현지인 비밀 로컬 팁</h3>' +
      '<p>단서를 모두 모으면 이 코스 근처에서만 알려 주는 숨은 맛집·포토스팟이 열립니다.</p></div>';

    if (!done) {
      html += '<div class="rw-locked"><span class="lock">🔒</span><div><b>아직 잠겨 있어요</b>' +
        '<p>단서 ' + n + ' / ' + total + ' · 모두 모으면 해금</p></div></div>' +
        '<div class="rw-teaser">' + tips.map((t) =>
          '<div class="teaser"><span>???</span><i>' + esc(t.teaser || '숨은 로컬 스팟') + '</i></div>').join('') + '</div>';
    } else {
      html += '<div class="rw-open">🎉 <b>리워드 해금!</b> 이 코스를 완주했으니 아래 로컬 팁을 쓸 수 있어요.</div>' +
        '<div class="rw-tips">' + tips.map((t, i) =>
          '<article class="tipcard">' +
          '<div class="tc-no">' + String(i + 1).padStart(2, '0') + '</div>' +
          '<div class="tc-body"><div class="tc-tag">' + esc(t.tag || '로컬 팁') + '</div>' +
          '<h4>' + esc(t.name) + '</h4>' +
          '<p>' + esc(t.desc) + '</p>' +
          (t.addr ? '<div class="tc-addr">' + esc(t.addr) + '</div>' : '') +
          mapLinks(t) + '</div></article>').join('') + '</div>' +
        '<div class="passport-line">🎟 창원 미스테리 패스포트 <b>' + passportCount() + ' / 4</b> 완주' +
        (passportCount() === 4 ? ' · 🏆 마스터 배지 해금!' : '') + '</div>' +
        renderCoupon() +
        '<p class="rw-note">쿠폰은 제휴 매장과 협의할 때 문구만 바꿔 쓰는 샘플 슬롯입니다. 실제 제휴 전에는 매장에서 사용할 수 없어요.</p>';
    }
    html += '</section>';
    zone.innerHTML = html;

    const btn = zone.querySelector('#cp-use');
    if (btn) btn.addEventListener('click', openCouponModal);
  }

  function openCouponModal() {
    const c = (cfg.rewards && cfg.rewards.coupon) || {};
    let m = document.getElementById('cp-modal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'cp-modal';
      m.className = 'cp-modal';
      document.body.appendChild(m);
    }
    m.innerHTML = '<div class="cp-modal-inner" role="dialog" aria-modal="true" aria-label="쿠폰 사용 확인">' +
      '<div class="cpm-grip"></div>' +
      '<h3>직원 확인 / 사용 처리</h3>' +
      '<p class="cpm-q">매장 직원이 완주 인증과 쿠폰을 확인했나요?<br>확인하면 <b>오늘 하루 유효</b>로 사용 처리되고, 되돌릴 수 없어요.</p>' +
      '<div class="cpm-box"><span>' + esc(c.store) + '</span><b>' + esc(c.benefit) + '</b>' +
      '<i>' + esc(c.terms || '') + '</i></div>' +
      '<div class="cpm-btns"><button class="cpm-cancel">취소</button><button class="cpm-ok">직원 확인 완료 · 사용 처리</button></div>' +
      '</div>';
    m.classList.add('open');
    const close = () => m.classList.remove('open');
    m.querySelector('.cpm-cancel').addEventListener('click', close);
    m.addEventListener('click', (e) => { if (e.target === m) close(); });
    m.querySelector('.cpm-ok').addEventListener('click', () => {
      const at = new Date().toISOString();
      saveCoupon({ used: true, at, code: couponCode(at), store: c.store, benefit: c.benefit });
      close();
      const zone = document.querySelector(cfg.zone || '#reward-zone');
      renderZone(zone);
      if (cfg.toast) cfg.toast('쿠폰을 사용 처리했어요 · 오늘 하루 유효');
    });
  }

  window.JM = window.JM || {};
  window.JM.Rewards = {
    setup(opts) { cfg = opts || {}; loadCoupon(); },
    render(sel) {
      const zone = typeof sel === 'string' ? document.querySelector(sel) : sel;
      renderZone(zone);
    },
    markIfDone() {
      if (!cfg) return;
      if (cfg.done && cfg.done()) markPassport(cfg.appId);
    },
    clearPassport() { if (cfg) clearPassport(cfg.appId); },
    passportCount,
    readPassport,
    PASSPORT_KEY,
    PASSPORT_ORDER,
    PASSPORT_NAMES
  };
})();
