/* 창원 미스테리 산책 — 4부작 허브 + 마스터 패스포트 */
(function () {
  'use strict';

  const PASSPORT_KEY = 'changwon-mystery:passport';

  const COURSES = [
    {
      id: 'jinhae', cls: 'c1', folder: '../jinhae-mystery/',
      kick: 'EP.01 · JINHAE 1955',
      title: '벚꽃 아래, 팔거리의 편지',
      sub: '진해 중앙로 · 벚꽃과 근대 골목',
      meta: ['6곳', '도보 1.5km', '약 29분', '벚꽃 시즌'],
      desc: '중원로터리 여덟 갈래 길, 1912년 우체국, 흑백다방, 365계단.'
    },
    {
      id: 'masan', cls: 'c2', folder: '../masan-mystery/',
      kick: 'EP.02 · MASAN 1982',
      title: '불종거리, 새벽 두 시',
      sub: '마산 창동·오동동 · 250년 골목',
      meta: ['6곳', '도보 2.0km', '약 32분', '네온 골목'],
      desc: '불종거리와 코아양과, 창동예술촌, 고려당·복희집, 3·15의거, 몽고정.'
    },
    {
      id: 'changwon', cls: 'c3', folder: '../changwon-mystery/',
      kick: 'EP.03 · CHANGWON 1982',
      title: '호수에 비친 초록 편지',
      sub: '용지호수·가로수길·창원의 집',
      meta: ['5곳', '도보 2.6km', '약 44분', '메타세쿼이아'],
      desc: '용지호수와 대종각, 가로수길, 200년 한옥 창원의 집, 역사민속관.'
    },
    {
      id: 'seongsan', cls: 'c4', folder: '../seongsan-mystery/',
      kick: 'EP.04 · SEONGSAN 1974',
      title: '조개더미 아래, 2,000년',
      sub: '성산패총 · 미니 코스',
      meta: ['3곳', '직선 230m', '30~40분', '고대 유적'],
      desc: '패각층 5m와 야철지, 삼국시대 성곽, 석조여래좌상.'
    }
  ];

  const NAMES = {
    jinhae: '진해', masan: '마산', changwon: '창원', seongsan: '성산'
  };

  function readPassport() {
    try {
      const raw = localStorage.getItem(PASSPORT_KEY);
      const v = raw ? JSON.parse(raw) : {};
      return v && typeof v === 'object' ? v : {};
    } catch (e) { return {}; }
  }
  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return d.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' });
  }

  function render() {
    const p = readPassport();
    const doneIds = COURSES.filter((c) => p[c.id] && p[c.id].at).map((c) => c.id);
    const n = doneIds.length;

    document.getElementById('pp-num').textContent = n;
    document.getElementById('pp-bar').style.width = (n / 4 * 100) + '%';

    document.getElementById('pp-stamps').innerHTML = COURSES.map((c) => {
      const at = p[c.id] && p[c.id].at;
      return '<a class="stamp' + (at ? ' on' : '') + '" href="' + c.folder + '" aria-label="' + c.title + '">' +
        '<div class="ico">' + (at ? '✿' : '🔒') + '</div>' +
        '<div class="nm">' + NAMES[c.id] + '</div>' +
        '<span class="dt">' + (at ? fmtDate(at) + ' 완주' : '미완주') + '</span></a>';
    }).join('');

    const master = document.getElementById('master');
    if (n === 4) {
      master.className = 'master unlocked';
      master.innerHTML =
        '<div class="tro">🏆</div>' +
        '<h3>창원 마스터 배지 해금</h3>' +
        '<p>네 편의 편지를 모두 걸었습니다. 창원의 지도가 완성되었어요.</p>' +
        '<div class="sp">스페셜 리워드 · 마스터 인증 카드 + 로컬 제휴 쿠폰 2매 (제휴 협의용 샘플)</div>';
      document.getElementById('pp-note').innerHTML = '모든 스탬프를 모았습니다. <b>🏆 창원 마스터</b>가 되었어요!';
    } else {
      master.className = 'master locked';
      master.innerHTML = '<div class="tro">🔒</div><div>4편을 모두 완주하면 <b>창원 마스터 배지</b>와 스페셜 리워드가 열립니다 · ' + n + '/4</div>';
      document.getElementById('pp-note').innerHTML = '네 편을 모두 완주하면 <b>🏆 창원 마스터 배지</b>와 스페셜 리워드가 열립니다.';
    }

    document.getElementById('course-grid').innerHTML = COURSES.map((c) => {
      const done = p[c.id] && p[c.id].at;
      return '<a class="course ' + c.cls + (done ? ' done' : '') + '" href="' + c.folder + '">' +
        (done ? '<span class="done-badge">✿ 완주</span>' : '') +
        '<div class="art"><div class="sun"></div><div class="row"></div></div>' +
        '<div class="body"><div class="kick">' + c.kick + '</div>' +
        '<h3>' + c.title + '</h3><div class="sub">' + c.sub + '</div>' +
        '<div class="meta">' + c.meta.map((m) => '<span>' + m + '</span>').join('') + '</div>' +
        '<div class="go"><span style="font-size:10.5px;color:#9d8fb8">' + c.desc + '</span></div>' +
        '<div class="go"><span style="font-size:10.5px;color:#9d8fb8">' + (done ? '다시 걷기' : '시작하기') + '</span>' +
        '<span class="cta">' + (done ? '완주함 · 다시 보기' : '코스 열기 →') + '</span></div>' +
        '</div></a>';
    }).join('');
  }

  render();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  window.addEventListener('focus', render);
  window.addEventListener('pageshow', render);
})();
