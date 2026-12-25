/* =========================================================
   설정: 구글 시트 '웹에 게시(CSV)' 주소로 바꾸면 시트 수정이 바로 반영됩니다.
   ========================================================= */
const CONFIG = {
  productsUrl: 'data/verdantia_products.csv',
  criteriaUrl: 'data/verdantia_criteria.csv',
  imageDir: 'images/',          // 제품ID.jpg (예: images/TN001.jpg)
  imageExt: '.jpg',
  shippingFee: 3000,
};

/* ---------- 저장소 (브라우저 임시 저장, 실패 시 메모리) ---------- */
const mem = {};
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return k in mem ? mem[k] : d; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){ mem[k] = v; } }
};

/* ---------- 데이터 ---------- */
let PRODUCTS = [], CRIT = [], BYID = {};
let HARM = [], BIO = [], CERTS = [], VEGANS = [], CARBON = {}, CARBON_BANDS = [];

function loadCsv(url, embeddedId){
  return new Promise(resolve => {
    const el = document.getElementById(embeddedId);
    const fallback = () => resolve(el ? Papa.parse(el.textContent.trim(), {header:true, skipEmptyLines:true}).data : []);
    if (typeof Papa === 'undefined') return resolve([]);
    if (location.protocol === 'file:') return fallback();
    Papa.parse(url, {download:true, header:true, skipEmptyLines:true,
      complete: r => (r.data && r.data.length) ? resolve(r.data) : fallback(),
      error: fallback});
  });
}

/* 성분 나누기: 쉼표 뒤가 '숫자-'(1,2-Hexanediol)이면 나누지 않음, 괄호 안 쉼표도 유지 */
function splitIng(t){
  const out = []; let depth = 0, cur = '';
  t = t || '';
  for (let i = 0; i < t.length; i++){
    const ch = t[i];
    if ('(['.includes(ch)) depth++;
    if (')]'.includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0 && !/^\d+-/.test(t.slice(i + 1, i + 6))){ out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}
const list = s => (s || '').split(',').map(x => x.trim()).filter(Boolean);
const won = n => (Number(n) || 0).toLocaleString('ko-KR') + '원';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function splitMats(s){ return (s || '').split(/,\s*(?![^()]*\))/).map(x => x.trim()).filter(Boolean); }

function prepare(){
  HARM = CRIT.filter(c => c['기준'] === '환경 유해 우려 성분' && c['구분'] === '목록').map(c => ({name: c['항목명'].toLowerCase(), prefix: c['비교방식'] === '앞부분 일치'}));
  BIO = CRIT.filter(c => c['기준'] === '생분해성 원료' && c['구분'] === '목록').map(c => c['항목명'].toLowerCase());
  CERTS = CRIT.filter(c => c['기준'] === '원료 인증' && c['구분'] === '목록').map(c => c['항목명']);
  VEGANS = CRIT.filter(c => c['기준'] === '비건' && c['구분'] === '목록').map(c => c['항목명']);
  CRIT.filter(c => c['기준'] === '소재별 탄소발자국').forEach(c => { CARBON[c['항목명']] = c['값'] === '' ? null : Number(c['값']); });
  const vals = Object.values(CARBON).filter(v => v != null).sort((a, b) => a - b);
  CARBON_BANDS = [vals[Math.floor(vals.length / 3)], vals[Math.floor(vals.length * 2 / 3)]];
  PRODUCTS.forEach(p => {
    p.price = Number(p['가격']) || 0;
    p.unitPrice = Number(p['100단위당가격']) || 0;
    p.ingEn = splitIng(p['성분']);
    p.ingKo = splitIng(p['성분_한글']);
    p.J = judge(p);
    BYID[p['제품ID']] = p;
  });
}

/* ---------- 판정 (3장 판정 규칙) ---------- */
const CRITERIA = [
  {key:'harm', name:'환경 유해 우려 성분', short:'일치 성분 0개'},
  {key:'cert', name:'원료 인증', short:'원료 인증'},
  {key:'bio', name:'생분해성 원료', short:'생분해성 원료'},
  {key:'vegan', name:'비건', short:'비건 인증'},
  {key:'recycle', name:'재활용 용이성 등급', short:'재활용 등급'},
  {key:'pcr', name:'PCR(재생 플라스틱)', short:'PCR'},
  {key:'refill', name:'리필 판매', short:'리필'},
];
function judge(p){
  const J = {};
  const harmIdx = [], bioIdx = [];
  p.ingEn.forEach((t, i) => {
    const l = t.toLowerCase();
    if (HARM.some(h => l === h.name || (h.prefix && l.startsWith(h.name)))) harmIdx.push(i);
    if (BIO.includes(l)) bioIdx.push(i);
  });
  const ko = i => p.ingKo[i] || p.ingEn[i];
  const n = p.ingEn.length;
  J.harm = !n ? {st:'unk', label:'성분 정보 미공개', glance:'성분 정보 미공개', line:'전성분이 공개되지 않아 확인할 수 없습니다.'}
    : harmIdx.length ? {st:'no', label:`일치 성분 ${harmIdx.length}개`, glance:`확인 대상 성분 ${harmIdx.length}개 일치`, line:`전성분 ${n}개 중 ${harmIdx.length}개가 확인 대상 성분과 일치합니다.`, items: harmIdx.map(i => ({ko: ko(i), en: p.ingEn[i]}))}
    : {st:'ok', label:'일치 성분 0개', glance:'확인 대상 성분 0개', line:`전성분 ${n}개 중 확인 대상 성분과 일치하는 성분이 없습니다.`};
  J.harm.idx = harmIdx; J.bioIdx = bioIdx;
  const certs = list(p['인증']);
  J.cert = certs.length ? {st:'ok', label: certs.join(', '), glance:'원료 인증 ' + certs.join(', '), line:`이 제품은 ${certs.join(', ')} 인증을 보유하고 있습니다.`, items: certs}
    : {st:'no', label:'원료 인증 없음', glance:'원료 인증 없음', line:'VERDANTIA가 인정하는 원료 인증이 확인되지 않았습니다.'};
  J.bio = bioIdx.length ? {st:'ok', label:'포함', glance:'생분해성 원료 포함', line:`생분해성 원료 ${bioIdx.map(ko).join(', ')}을(를) 포함합니다.`}
    : {st:'no', label:'미포함', glance:'생분해성 원료 미포함', line:'기준으로 삼는 생분해성 원료 3종이 포함되어 있지 않습니다.'};
  const vg = list(p['비건']);
  J.vegan = vg.length ? {st:'ok', label: vg.join(', '), glance:'비건 인증 ' + vg.join(', '), line:`비건 인증(${vg.join(', ')})을 받은 제품입니다.`, items: vg}
    : {st:'no', label:'비건 인증 없음', glance:'비건 인증 없음', line:'VERDANTIA가 인정하는 비건 인증이 확인되지 않았습니다.'};
  if (p['비건자체표기']) { J.vegan.self = '자체 표기 있음(인증 아님) · 브랜드가 비건이라고 표시했지만, 외부 비건 인증은 확인되지 않았습니다.'; if (J.vegan.st !== 'ok') J.vegan.glance = '비건 인증 없음 · 자체 표기 있음'; }
  const g = p['재활용등급'];
  J.recycle = g && g !== '미확인' ? {st:'grade', label: g, glance: '재활용 ' + g.replace('재활용 ', ''), line:`포장에 표시된 재활용 용이성 등급은 '${g.replace('재활용 ', '')}'입니다.`}
    : {st:'unk', label:'미확인', glance:'재활용 등급 미확인', line:'포장의 재활용 용이성 등급 표시를 확인할 수 없습니다.'};
  J.pcr = p['PCR'] === '적용' ? {st:'ok', label:('적용 ' + (p['PCR함량'] || '')).trim(), glance:('PCR 적용 ' + (p['PCR함량'] || '')).trim(), line:`재생 플라스틱(PCR)을 ${p['PCR함량'] ? p['PCR함량'] + ' ' : ''}사용했습니다.`}
    : p['PCR'] === '미적용' ? {st:'no', label:'미적용', glance:'PCR 미적용', line:'재생 플라스틱(PCR)을 사용하지 않습니다.'}
    : {st:'unk', label:'미확인', glance:'PCR 미확인', line:'재생 플라스틱(PCR) 사용 여부를 판단할 정보가 부족합니다.'};
  J.refill = p['리필판매'] === '판매' ? {st:'ok', label:'판매', glance:'리필 판매', line:'리필 제품을 함께 판매합니다.'}
    : {st:'no', label:'미판매', glance:'리필 미판매', line:'리필 제품을 판매하지 않습니다.'};
  return J;
}
const ICON = {ok:'✓', no:'✕', unk:'?', grade:'♻'};
const STLABEL = {ok:'충족', no:'미충족', unk:'확인 불가'};
const stChip = (j) => `<span class="chip st-${j.st}">${ICON[j.st]} ${esc(j.label)}</span>`;
const LEGEND = () => `<div class="legend3">
  <div class="card">${dot('ok')}<span><b>확인됨</b> — 기준에 해당하는 사실이 자료로 확인되었습니다 (예: 포함, 적용, 판매, 인증 보유)</span></div>
  <div class="card">${dot('no')}<span><b>해당 없음</b> — 기준에 해당하지 않습니다 (예: 미포함, 미판매, 인증 없음)</span></div>
  <div class="card">${dot('unk')}<span><b>미확인</b> — 판단할 자료가 없습니다 · ♻ 는 포장에 표시된 재활용 등급</span></div>
</div>`;
const dot = (st) => `<span class="dot st-${st}">${ICON[st]}</span>`;

/* ---------- 필터 정의 ---------- */
const FILTERS = [
  {grp:'원료', key:'harm0', label:'유해 우려 성분 일치 0개', fn:p => p.J.harm.st === 'ok'},
  {grp:'원료', key:'bio', label:'생분해성 원료 포함', fn:p => p.J.bio.st === 'ok'},
  {grp:'인증', key:'ktr', label:'KTR 클린화장품 인증', fn:p => list(p['인증']).includes('KTR')},
  {grp:'인증', key:'cosmos', label:'COSMOS(ORGANIC·NATURAL)', fn:p => list(p['인증']).some(c => c.startsWith('COSMOS'))},
  {grp:'인증', key:'natrue', label:'NATRUE', fn:p => list(p['인증']).includes('NATRUE')},
  {grp:'인증', key:'othercert', label:'그 외 인정 인증(ICEA·BDIH·NATURE THANX)', fn:p => list(p['인증']).some(c => ['ICEA','BDIH','NATURE THANX'].includes(c))},
  {grp:'인증', key:'anycert', label:'원료 인증 보유(전체)', fn:p => p.J.cert.st === 'ok', hidden:true},
  {grp:'인증', key:'vegan', label:'비건 인증', fn:p => p.J.vegan.st === 'ok'},
  {grp:'포장재', key:'recycle', label:'재활용 용이성 최우수·우수', fn:p => ['재활용 최우수','재활용 우수'].includes(p['재활용등급'])},
  {grp:'포장재', key:'pcr', label:'PCR 사용', fn:p => p.J.pcr.st === 'ok'},
  {grp:'포장재', key:'refill', label:'리필 판매', fn:p => p.J.refill.st === 'ok'},
];
const TYPES = ['스킨·토너','에센스·세럼·앰플','크림','로션','클렌징','선크림'];

/* 관심 분야 (회원가입) */
const INTERESTS = [
  {key:'cert', mark:'C', title:'친환경 인증', desc:'KTR 클린화장품, COSMOS, NATRUE 등 원료 인증 제품', fn:p => p.J.cert.st === 'ok', filter:'cosmos'},
  {key:'vegan', mark:'V', title:'비건', desc:'제3자 기관의 비건 인증을 받은 제품', fn:p => p.J.vegan.st === 'ok', filter:'vegan'},
  {key:'bio', mark:'B', title:'생분해성 원료', desc:'생분해성 원료가 들어간 제품', fn:p => p.J.bio.st === 'ok', filter:'bio'},
  {key:'harm', mark:'0', title:'유해 성분', desc:'확인 대상 성분과 일치하는 성분이 없는 제품', fn:p => p.J.harm.st === 'ok', filter:'harm0'},
  {key:'recycle', mark:'R', title:'재활용성', desc:'재활용 용이성 등급이 우수 이상인 포장', fn:p => ['재활용 최우수','재활용 우수'].includes(p['재활용등급']), filter:'recycle'},
  {key:'pcr', mark:'P', title:'재생 플라스틱(PCR)', desc:'재생 플라스틱 용기를 쓴 제품', fn:p => p.J.pcr.st === 'ok', filter:'pcr'},
  {key:'refill', mark:'F', title:'리필', desc:'리필 제품을 함께 파는 제품', fn:p => p.J.refill.st === 'ok', filter:'refill'},
];

/* 이번 주 테마 */
const THEMES = [
  {key:'vegan', title:'비건 인증 제품', desc:'제3자 기관에서 동물 유래 원료와 동물실험 여부를 확인한 비건 인증 제품입니다.', filter:'vegan', fn:p => p.J.vegan.st === 'ok'},
  {key:'refill', title:'리필 판매 제품', desc:'다 쓴 용기를 다시 채워 쓸 수 있도록 리필 제품을 함께 판매하는 제품입니다.', filter:'refill', fn:p => p.J.refill.st === 'ok'},
  {key:'cert', title:'원료 인증 제품', desc:'COSMOS, NATRUE, KTR 클린화장품 등 VERDANTIA가 인정하는 원료 인증을 받은 제품입니다.', filter:'cosmos', fn:p => p.J.cert.st === 'ok'},
  {key:'bio', title:'생분해성 원료 포함 제품', desc:'자연에서 빠르게 분해되는 것으로 알려진 원료가 들어간 제품입니다.', filter:'bio', fn:p => p.J.bio.st === 'ok'},
  {key:'recycle', title:'재활용이 쉬운 포장 제품', desc:'포장에 재활용 용이성 등급 우수 이상이 표시된 제품입니다.', filter:'recycle', fn:p => ['재활용 최우수','재활용 우수'].includes(p['재활용등급'])},
];
function weekIndex(){ const d = new Date(); const start = new Date(d.getFullYear(), 0, 1); return Math.floor(((d - start) / 86400000 + start.getDay()) / 7); }
function currentTheme(){
  const prefs = (store.get('vd_user', null) || {}).interests || [];
  const mine = THEMES.filter(t => prefs.includes(t.key));
  const pool = mine.length ? mine : THEMES;
  return pool[weekIndex() % pool.length];
}

/* ---------- 공통 UI ---------- */
function toast(msg){ const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }
function img(p, label){
  const src = CONFIG.imageDir + p['제품ID'] + CONFIG.imageExt;
  const emb = (window.IMG_EMBED || {})[p['제품ID']];
  const first = location.protocol === 'file:' && emb ? emb : src;
  return `<div class="img-box"><img src="${first}" alt="${esc(p['제품명'])}" onerror="imgFail(this,'${p['제품ID']}')"><span>${esc(label || '제품 이미지')}</span></div>`;
}
function imgFail(el, id){ const emb = (window.IMG_EMBED || {})[id]; if (emb && el.src !== emb) el.src = emb; else el.remove(); }
function okTags(p, max){
  const out = [];
  CRITERIA.forEach(c => { const j = p.J[c.key]; if (j.st === 'ok') out.push(`<span class="chip st-ok">✓ ${esc(c.short)}</span>`); });
  return out.slice(0, max || 3).join('');
}
function pcard(p){
  const inCmp = store.get('vd_compare', []).includes(p['제품ID']);
  return `<article class="card pcard">
    <a href="#/product/${p['제품ID']}">${img(p)}</a>
    <div class="body">
      <span class="small muted">${esc(p['브랜드명'])} · ${esc(p['유형'])}</span>
      <a class="name" href="#/product/${p['제품ID']}">${esc(p['제품명'])}</a>
      <span><span class="price">${won(p.price)}</span> <span class="small muted">· ${p['용량']}${p['용량단위']}${p['추가용량'] ? '+' + p['추가용량'] + p['용량단위'] : ''}</span></span>
      <div class="tags">${okTags(p, 3) || '<span class="small muted">확인된 해당 기준 없음</span>'}</div>
      <div class="foot"><label class="small" style="display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" ${inCmp ? 'checked' : ''} onchange="toggleCompare('${p['제품ID']}', this)" style="accent-color:var(--green)"> 비교함에 담기</label></div>
    </div>
  </article>`;
}
function renderUtils(){
  const user = store.get('vd_user', null);
  const cart = store.get('vd_cart', []).reduce((a, b) => a + b.qty, 0);
  const cmp = store.get('vd_compare', []).length;
  document.getElementById('utils').innerHTML = `
    <a href="#/compare">비교함 <span class="count">${cmp}</span></a>
    <a href="#/cart">장바구니 <span class="count">${cart}</span></a>
    <a href="#/mypage">마이페이지</a>
    ${user ? `<button class="btn sm ghost" onclick="logout()">로그아웃</button>` : `<a class="btn sm" href="#/login">로그인</a>`}`;
}
function setNav(key){ document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.nav === key)); }
function logout(){ store.set('vd_user', null); toast('로그아웃되었습니다.'); renderUtils(); route(); }

/* 비교함, 장바구니 */
function toggleCompare(id, el){
  let c = store.get('vd_compare', []);
  if (c.includes(id)) c = c.filter(x => x !== id);
  else { if (c.length >= 3){ toast('비교함에는 최대 3개까지 담을 수 있습니다.'); if (el) el.checked = false; return; } c.push(id); }
  store.set('vd_compare', c); renderUtils();
  toast(c.includes(id) ? '비교함에 담았습니다.' : '비교함에서 뺐습니다.');
}
function addCart(id, qty, go){
  const cart = store.get('vd_cart', []);
  const it = cart.find(x => x.id === id);
  if (it) it.qty += qty; else cart.push({id, qty, sel:true});
  store.set('vd_cart', cart); renderUtils();
  if (go) location.hash = '#/cart'; else toast('장바구니에 담았습니다.');
}

/* ---------- 화면: 메인 ---------- */
function viewHome(){
  setNav('');
  const th = currentTheme();
  const picks = PRODUCTS.filter(th.fn).slice(0, 4);
  const sc = [
    {f:'vegan', mark:'V', label:'비건 인증', d:'인증기관이 확인한 비건 제품'},
    {f:'refill', mark:'R', label:'리필 판매', d:'리필 제품을 함께 파는 제품'},
    {f:'cosmos', mark:'C', label:'원료 인증', d:'COSMOS·NATRUE·KTR 클린화장품 등'},
    {f:'harm0', mark:'0', label:'유해 우려 성분 일치 0개', d:'확인 대상 성분과 일치하는 성분이 없는 제품'},
    {f:'bio', mark:'B', label:'생분해성 원료', d:'생분해성 원료가 들어간 제품'},
  ];
  return `<div class="wrap">
    <section class="hero">
      <div>
        <div class="eyebrow">친환경 화장품 정보 플랫폼</div>
        <h1>흩어진 친환경 정보,<br>한곳에서 확인하고 고르세요</h1>
        <p class="lead">인증, 성분, 포장재 정보를 제품마다 찾아다닐 필요 없이 한눈에 비교하세요. 내가 중요하게 생각하는 기준에 맞는 제품을 쉽게 고를 수 있습니다.</p>
        <form class="search" onsubmit="event.preventDefault();location.hash='#/products?q='+encodeURIComponent(this.q.value)">
          <input name="q" aria-label="제품명, 브랜드, 성분 검색" placeholder="제품명, 브랜드, 성분으로 검색 (예: 비건 선크림, 판테놀)">
          <button class="btn primary lg">검색</button>
        </form>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="row">${dot('ok')} 비건 인증 <span class="muted">The Vegan Society</span></div>
        <div class="row">${dot('ok')} 원료 인증 <span class="muted">COSMOS ORGANIC</span></div>
        <div class="row"><span class="dot st-grade">♻</span> 재활용 용이성 등급 <span class="muted">재활용 보통</span></div>
        <div class="row">${dot('unk')} PCR(재생 플라스틱) <span class="muted">미확인</span></div>
        <div class="small muted" style="padding:2px 4px">제품마다 7가지 친환경 기준의 확인 결과를 보여 드려요</div>
      </div>
    </section>

    <div class="sec-head"><h2>이런 불편, 겪어 보셨나요?</h2></div>
    <div class="pain">
      <div class="card"><div class="q">“</div><p>친환경·클린·비건 같은 표시가 무슨 뜻인지 이해하기 어려워요</p></div>
      <div class="card"><div class="q">“</div><p>광고·체험단 후기와 실제 후기를 구분하기 어려워요</p></div>
      <div class="card"><div class="q">“</div><p>브랜드가 실제로 환경을 위해 무엇을 하는지 알기 어려워요</p></div>
    </div>

    <div class="sec-head"><h2>VERDANTIA에서는</h2></div>
    <div class="values">
      <div class="card"><div class="ic">1</div><h3 style="font-size:17px">한곳에서 확인</h3><p class="muted" style="margin:6px 0 0">흩어진 인증·성분·포장재 정보를 제품 페이지 하나에 모았습니다.</p></div>
      <div class="card"><div class="ic">2</div><h3 style="font-size:17px">쉽게 이해</h3><p class="muted" style="margin:6px 0 0">어려운 인증과 성분 용어를 쉬운 말로 풀어 드립니다.</p></div>
      <div class="card"><div class="ic">3</div><h3 style="font-size:17px">내 기준으로 선택</h3><p class="muted" style="margin:6px 0 0">중요하게 생각하는 조건을 골라 비교하고 바로 구매하세요.</p></div>
    </div>

    <div class="sec-head"><h2>조건별 바로가기</h2></div>
    <div class="shortcuts">${sc.map(s => `<a class="card" href="#/products?f=${s.f}"><span class="dot st-ok" style="width:36px;height:36px;border-radius:18px;font-size:14px">${s.mark}</span><b>${s.label}</b><span class="small muted">${s.d}</span></a>`).join('')}</div>

    <div class="sec-head"><h2>이번 주 테마 추천</h2><a class="link small" href="#/products?f=${th.filter}">전체 보기 →</a></div>
    <div class="theme-box"><div><div class="small" style="color:var(--green);font-weight:700">이번 주 테마</div><div style="font-size:19px;font-weight:700">${th.title}</div><div class="small muted">${th.desc}</div></div><span class="small muted">테마에 해당하는 제품 ${PRODUCTS.filter(th.fn).length}개 중 일부</span></div>
    <div class="pgrid">${picks.map(pcard).join('')}</div>

    <div class="two" style="margin-top:40px">
      <a class="card box" href="#/criteria/harm"><h3 style="font-size:18px">7가지 확인 기준 알아보기</h3><p class="muted" style="margin:6px 0 10px">기준별 표시가 무슨 뜻인지, 무엇을 근거로 확인하는지 설명합니다.</p><span class="link">확인 기준 보기 →</span></a>
      <a class="card box" href="#/criteria/glossary"><h3 style="font-size:18px">이 용어는 무슨 뜻일까요?</h3><p class="muted" style="margin:6px 0 10px">PCR, 생분해성 원료, 재활용 용이성 등급 등 친환경 용어를 쉬운 말로 알려 드려요.</p><span class="link">용어 사전 열기 →</span></a>
    </div>
  </div>`;
}

/* ---------- 화면: 소개 ---------- */
function viewAbout(){
  setNav('about');
  return `<div class="wrap">
    <h1 class="page-title">VERDANTIA 소개</h1>
    <p class="muted" style="max-width:720px">VERDANTIA는 친환경 화장품을 고를 때 필요한 정보를 한곳에 모아, 소비자가 자신의 가치관에 맞는 제품을 쉽게 선택하도록 돕는 플랫폼입니다.</p>
    <div class="sec-head"><h2>소비자가 겪는 불편</h2></div>
    <div class="pain">
      <div class="card"><div class="q">“</div><p>친환경·비건 표시의 의미를 이해하기 어려워요</p></div>
      <div class="card"><div class="q">“</div><p>친환경·비건 여부를 확인할 정보가 부족해요</p></div>
      <div class="card"><div class="q">“</div><p>제품 정보가 너무 많아 필요한 내용을 찾기 어려워요</p></div>
    </div>
    <div class="sec-head"><h2>VERDANTIA가 드리는 가치</h2></div>
    <div class="values">
      <div class="card"><div class="ic">1</div><h3 style="font-size:17px">흩어진 정보를 한곳에</h3><p class="muted" style="margin:6px 0 0">브랜드 페이지, 인증기관, 포장 표기에 흩어진 정보를 제품별로 모았습니다.</p></div>
      <div class="card"><div class="ic">2</div><h3 style="font-size:17px">비교하기 쉽게</h3><p class="muted" style="margin:6px 0 0">7가지 기준을 같은 방식으로 표시해 제품끼리 나란히 비교할 수 있습니다.</p></div>
      <div class="card"><div class="ic">3</div><h3 style="font-size:17px">내 가치관에 맞게</h3><p class="muted" style="margin:6px 0 0">비건, 리필, 성분 등 내가 중요하게 생각하는 기준으로 고르고 바로 구매하세요.</p></div>
    </div>
    <div class="sec-head"><h2>이렇게 이용하세요</h2></div>
    <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="card box"><b>1. 조건으로 찾기</b><p class="muted small" style="margin:6px 0 0">검색하거나 원하는 조건을 골라 제품을 거릅니다.</p></div>
      <div class="card box"><b>2. 기준 확인하기</b><p class="muted small" style="margin:6px 0 0">제품 상세에서 7가지 기준의 확인 결과와 설명을 봅니다.</p></div>
      <div class="card box"><b>3. 비교하고 구매하기</b><p class="muted small" style="margin:6px 0 0">비교함에서 차이를 확인하고 VERDANTIA에서 바로 구매합니다.</p></div>
    </div>
    <div class="sec-head"><h2>정보 제공 원칙</h2></div>
    <div class="card box">
      <p style="margin:0 0 10px">VERDANTIA는 제품에 점수나 순위를 매기지 않습니다. 기준마다 확인된 사실을 기준에 맞는 이름(포함, 적용, 판매, 인증명 등)으로 보여 드리고, 색으로 구분합니다. 어떤 기준이 중요한지는 소비자마다 다르기 때문입니다.</p>
      ${LEGEND()}
      <p class="small muted" style="margin:12px 0 0">'미확인'은 친환경성이 낮다는 뜻이 아니라, 확인할 수 있는 자료가 없다는 뜻입니다.</p>
    </div>
  </div>`;
}

/* ---------- 화면: 제품 목록 ---------- */
function parseQuery(){ const q = (location.hash.split('?')[1] || ''); return Object.fromEntries(new URLSearchParams(q)); }
function setQuery(obj){
  const cur = parseQuery(); Object.assign(cur, obj);
  Object.keys(cur).forEach(k => { if (!cur[k]) delete cur[k]; });
  location.hash = '#/products' + (Object.keys(cur).length ? '?' + new URLSearchParams(cur).toString() : '');
}
function toggleFilter(key){ const q = parseQuery(); let f = list(q.f); f = f.includes(key) ? f.filter(x => x !== key) : [...f, key]; setQuery({f: f.join(',')}); }
function toggleType(t){ const q = parseQuery(); let f = list(q.type); f = f.includes(t) ? f.filter(x => x !== t) : [...f, t]; setQuery({type: f.join(',')}); }
function viewProducts(){
  setNav('products');
  const q = parseQuery(), fs = list(q.f), ts = list(q.type), kw = (q.q || '').trim().toLowerCase();
  const user = store.get('vd_user', null);
  const prefs = (user && user.interests) || [];
  let items = PRODUCTS.filter(p => fs.every(k => (FILTERS.find(f => f.key === k) || {fn:() => true}).fn(p)));
  if (ts.length) items = items.filter(p => ts.includes(p['유형']));
  if (kw) items = items.filter(p => [p['제품명'], p['브랜드명'], p['성분'], p['성분_한글'], p['유형']].join(' ').toLowerCase().includes(kw));
  const sort = q.sort || (prefs.length ? 'pref' : 'base');
  const prefScore = p => INTERESTS.filter(i => prefs.includes(i.key) && i.fn(p)).length;
  if (sort === 'low') items.sort((a, b) => a.price - b.price);
  if (sort === 'high') items.sort((a, b) => b.price - a.price);
  if (sort === 'pref') items.sort((a, b) => prefScore(b) - prefScore(a));
  const grp = {}; FILTERS.filter(f => !f.hidden || fs.includes(f.key)).forEach(f => (grp[f.grp] = grp[f.grp] || []).push(f));
  const applied = [...fs.map(k => ({k, label:(FILTERS.find(f => f.key === k) || {}).label, fn:`toggleFilter('${k}')`})), ...ts.map(t => ({label:t, fn:`toggleType('${t}')`}))];
  return `<div class="wrap"><div class="list-layout">
    <aside class="card filters" aria-label="조건 필터">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b>조건 필터</b><button class="small" style="border:none;background:none;text-decoration:underline;color:var(--ink-3)" onclick="location.hash='#/products'">초기화</button></div>
      ${Object.entries(grp).map(([g, fl]) => `<fieldset><legend>${g}</legend>${fl.map(f => `<label><input type="checkbox" ${fs.includes(f.key) ? 'checked' : ''} onchange="toggleFilter('${f.key}')"> ${f.label}</label>`).join('')}</fieldset>`).join('')}
      <fieldset style="border:none;margin:0;padding:0"><legend>제품 유형</legend>${TYPES.map(t => `<label><input type="checkbox" ${ts.includes(t) ? 'checked' : ''} onchange="toggleType('${t}')"> ${t}</label>`).join('')}</fieldset>
    </aside>
    <section class="list-main">
      ${kw ? `<h1 style="font-size:22px;margin-bottom:12px">'${esc(q.q)}' 검색 결과</h1>` : ''}
      <div class="toolbar">
        <div class="applied">${applied.length ? '<span class="small muted">적용된 조건</span>' : ''}${applied.map(a => `<button onclick="${a.fn}">${esc(a.label)} ✕</button>`).join('')}<span style="margin-left:6px"><b>${items.length}</b>개 제품</span></div>
        <label class="small" style="display:flex;gap:8px;align-items:center">정렬
          <select onchange="setQuery({sort:this.value})">
            <option value="base" ${sort === 'base' ? 'selected' : ''}>기본순</option>
            <option value="pref" ${sort === 'pref' ? 'selected' : ''}>내 관심 분야에 맞는 순</option>
            <option value="low" ${sort === 'low' ? 'selected' : ''}>가격 낮은순</option>
            <option value="high" ${sort === 'high' ? 'selected' : ''}>가격 높은순</option>
          </select></label>
      </div>
      ${sort === 'pref' && !prefs.length ? `<div class="placeholder" style="margin-bottom:14px">로그인 후 관심 분야를 선택하면 관심 분야에 맞는 제품부터 보여 드려요. <a class="link" href="#/signup">회원가입</a></div>` : ''}
      ${items.length ? `<div class="pgrid">${items.map(pcard).join('')}</div>` : `<div class="card box" style="text-align:center">조건을 모두 충족하는 제품이 없습니다.</div>`}
      <div style="display:flex;justify-content:flex-end;margin-top:20px"><a class="btn" href="#/compare">비교함 보기 (${store.get('vd_compare', []).length}개)</a></div>
    </section>
  </div></div>`;
}

/* ---------- 화면: 제품 상세 ---------- */
const CRIT_SOURCE = {harm:'전성분 · ECHA 규제·규제 후보 목록', cert:'제품 인증 정보', bio:'전성분 · Dow EcoSense 자료', vegan:'제품 인증 정보', recycle:'제품 포장 표기', pcr:'제품 포장·공식 자료', refill:'브랜드 판매 정보'};
let ingLang = 'ko', rvState = {exclude:true, skin:'전체', photo:false, eco:false, re:false, sort:'help'};
function carbonBand(v){ if (v == null) return null; return v <= CARBON_BANDS[0] ? '낮은 편' : v <= CARBON_BANDS[1] ? '중간' : '높은 편'; }
function carbonLabel(m){ return m.replace(/\s*\(.*\)/, ''); }
function viewDetail(id){
  const p = BYID[id];
  if (!p) return `<div class="wrap section">제품을 찾을 수 없습니다. <a class="link" href="#/products">제품 목록으로</a></div>`;
  setNav('products');
  const rec = store.get('vd_recent', []).filter(x => x !== id); rec.unshift(id); store.set('vd_recent', rec.slice(0, 12));
  const J = p.J;
  const mats = splitMats(p['포장소재']);
  const maxC = Math.max(...Object.values(CARBON).filter(v => v != null));
  const known = mats.filter(m => CARBON[m] != null);
  const reqs = store.get('vd_refillreq', {});
  const baseReq = (parseInt(id.slice(2), 10) * 37) % 140 + 12;
  const inCmp = store.get('vd_compare', []).includes(id);
  const wish = store.get('vd_wish', []).includes(id);
  const highest = known.slice().sort((a, b) => CARBON[b] - CARBON[a])[0];

  const critCards = CRITERIA.map(c => {
    const j = J[c.key];
    let extra = '';
    if (c.key === 'harm' && j.items) extra = `<ul style="margin:6px 0 0;padding-left:18px;font-size:14px">${j.items.map(it => `<li><b style="color:var(--red)">${esc(it.ko)}</b> <span class="muted small">(${esc(it.en)})</span> </li>`).join('')}</ul><p class="small muted" style="margin:8px 0 0">${esc(CRIT_TEXT.harm.note)}</p>`;
    if ((c.key === 'cert' || c.key === 'vegan') && j.items) extra = `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">${j.items.map(n => `<div class="card" style="padding:8px 12px;display:flex;gap:8px;align-items:center"><span class="dot st-ok">✓</span><span><b style="font-size:14px">${esc(n)}</b>${certDesc(n) ? `<br><span class="small muted">${esc(certDesc(n))}</span>` : ''}</span></div>`).join('')}</div>${c.key === 'vegan' ? `<p class="small muted" style="margin:8px 0 0">${esc(GLOSS[6].def)} ${esc(GLOSS[6].warn)}</p>` : ''}`;
    if (c.key === 'vegan' && j.self) extra += `<p class="small" style="margin:8px 0 0;color:var(--unk-ink);background:var(--unk);padding:6px 10px;border-radius:6px;display:inline-block">${esc(j.self)}</p>`;
    if (c.key === 'refill') extra = j.st === 'ok'
      ? `<p class="small muted" style="margin:6px 0 0">리필 상품 정보는 준비 중입니다.</p>`
      : `<div style="display:flex;gap:10px;align-items:center;margin-top:8px;flex-wrap:wrap"><button class="btn sm primary" onclick="refillReq('${id}')">리필 판매 요청하기</button><span class="small muted">지금까지 <b id="rq-${id}">${baseReq + (reqs[id] || 0)}</b>명이 요청했어요 · 모인 요청은 브랜드에 전달됩니다</span></div>`;
    if (c.key === 'vegan' && p['기타표시']) extra += `<p class="small muted" style="margin:8px 0 0">기타 표시: ${esc(p['기타표시'])} — 비건 인증이 아니므로 확인 기준에는 반영하지 않습니다.</p>`;
    if (c.key === 'refill' && p['비고']) extra += `<p class="small muted" style="margin:8px 0 0">참고: ${esc(p['비고'])}</p>`;
    if (c.key === 'pcr' && j.st === 'unk') extra = `<p class="small muted" style="margin:6px 0 0">PCR 적용 여부와 재활용 용이성은 서로 다른 개념입니다.</p>`;
    return `<article class="card crit-card">
      <div style="display:flex;flex-direction:column;gap:8px"><h3>${c.name} <a class="qmark" href="#/criteria/${c.key}" aria-label="${c.name} 설명 보기">?</a></h3>${stChip(j)}</div>
      <div><p class="line">${esc(j.line)}</p>${extra}<p class="small muted" style="margin:10px 0 0;padding-top:8px;border-top:1px dashed var(--line)">${esc(CRIT_TEXT[c.key].summary)}</p></div>
      <div class="meta"><span>출처: <b style="color:var(--ink-2)">${CRIT_SOURCE[c.key]}</b></span><a class="link small" href="#/criteria/${c.key}">기준 보기 →</a></div>
    </article>`;
  }).join('');

  return `<div class="wrap">
    <div class="crumb"><a href="#/products">제품</a> › <a href="#/products?type=${encodeURIComponent(p['유형'])}">${esc(p['유형'])}</a> › ${esc(p['제품명'])}</div>
    <section class="d-top">
      ${img(p)}
      <div class="d-info">
        <span class="muted">${esc(p['브랜드명'])}</span>
        <h1>${esc(p['제품명'])}</h1>
        <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><span style="font-size:26px;font-weight:700">${won(p.price)}</span><span class="muted small">${p['용량']}${p['용량단위']}${p['추가용량'] ? ' + ' + p['추가용량'] + p['용량단위'] : ''} · 100${p['용량단위']}당 ${won(p.unitPrice)}</span></div>
        <div class="card glance">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px"><b>한눈에 보기</b><span class="small muted">✓ 확인됨 · ✕ 해당 없음 · ? 미확인 · ♻ 포장 표시 등급</span></div>
          <div class="gl">${CRITERIA.map(c => `<div class="gi">${dot(J[c.key].st)}<span>${esc(J[c.key].glance)}</span></div>`).join('')}</div>
        </div>
        <label class="small muted" for="qty">수량</label>
        <div class="buy-row">
          <input id="qty" class="qty" type="number" min="1" value="1">
          <button class="btn lg" onclick="addCart('${id}', Math.max(1, +document.getElementById('qty').value || 1))">장바구니 담기</button>
          <button class="btn lg" onclick="toggleCompare('${id}');route()">${inCmp ? '비교함에서 빼기' : '비교함에 담기'}</button>
          <button class="btn lg primary" onclick="addCart('${id}', Math.max(1, +document.getElementById('qty').value || 1), true)">바로 구매</button>
        </div>
        <div style="display:flex;gap:16px;font-size:14px">
          <button style="border:none;background:none;padding:0;color:var(--ink-2);text-decoration:underline" onclick="toggleWish('${id}')">${wish ? '♥ 관심 제품에서 빼기' : '♡ 관심 제품에 담기'}</button>
          ${J.refill.st === 'ok' ? `<span class="link">리필 판매 중</span>` : ''}
        </div>
      </div>
    </section>

    <div class="sec-head"><div><h2>기준별 상세</h2><p class="small muted" style="margin:4px 0 0">'?'를 누르면 기준 설명을, '기준 보기'를 누르면 확인 기준 안내를 볼 수 있습니다.</p></div></div>
    <div class="grid">${critCards}</div>
    <div class="info-line">
      <span class="small muted">정보가 실제와 다르면 알려 주세요.${linkLine('제품 정보 출처', p['정보출처'])}${linkLine('인증 정보 출처', p['인증출처'])}</span>
      <button class="btn sm" onclick="toast('정보 수정 요청이 접수되었습니다. (시연용)')">정보 수정 요청</button>
    </div>

    <div class="card box" style="margin-top:16px">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap"><h2 style="font-size:18px">포장 소재 탄소발자국 <span class="small muted" style="font-weight:400">참고 정보</span></h2><a class="link small" href="#/criteria/carbon">탄소발자국이란? →</a></div>
        <p style="margin:10px 0 6px"><b>확인된 포장 소재</b>: ${mats.length && !(mats.length === 1 && mats[0] === '미확인') ? mats.map(m => esc(carbonLabel(m))).join(', ') : '확인 불가'}</p>
        ${highest ? `<p style="margin:0 0 10px">이 제품의 포장에 쓰인 ${esc(carbonLabel(highest))}는 1kg당 ${CARBON[highest]}kg CO₂e로, 다른 포장 소재보다 <b>${carbonBand(CARBON[highest])}</b>입니다.</p>` : `<p class="muted" style="margin:0 0 10px">탄소발자국 수치가 있는 소재가 확인되지 않았습니다.</p>`}
        ${mats.filter(m => m !== '미확인').map(m => {
          const v = CARBON[m];
          return `<div class="bar-row"><span>${esc(carbonLabel(m))}</span>${v == null ? `<span class="small muted">수치 없음</span><span class="chip st-unk">? 확인 불가</span>` : `<div class="bar" role="img" aria-label="${esc(m)} 1kg당 ${v}kg CO2e"><span class="mine" style="width:${(v / maxC * 100).toFixed(1)}%"></span></div><span class="small">${v} kg CO₂e · ${carbonBand(v)}</span>`}</div>`;
        }).join('')}
        <p class="small muted" style="margin:12px 0 0">소재 1kg당 값입니다. 용기 무게를 알 수 없어 실제 제품의 탄소발자국이 아닌, 소재를 비교하는 참고 정보입니다. (출처: 한국환경산업기술원 환경성적표지 평가계수)</p>
      </div>

    <div class="card box" style="margin-top:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <h2 style="font-size:18px">전성분 <span class="small muted" style="font-weight:400">${p.ingEn.length}개</span></h2>
        <div class="seg"><button class="${ingLang === 'ko' ? 'on' : ''}" onclick="ingLang='ko';route()">한글</button><button class="${ingLang === 'en' ? 'on' : ''}" onclick="ingLang='en';route()">영문</button></div>
      </div>
      <div class="legend" style="margin:8px 0"><span><span class="ing"><span class="harm">빨간색</span></span> 환경 유해 우려 성분</span><span><span class="ing"><span class="bio">초록 밑줄</span></span> 생분해성 원료</span></div>
      <p class="ing" style="margin:0">${(ingLang === 'ko' ? p.ingKo : p.ingEn).map((t, i) => J.harm.idx.includes(i) ? `<span class="harm">${esc(t)}</span>` : J.bioIdx.includes(i) ? `<span class="bio">${esc(t)}</span>` : esc(t)).join(', ')}</p>
    </div>

    ${reviewSection(p)}

    <div class="card box" style="margin-top:16px;border-style:dashed">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h2 style="font-size:18px">조건이 다른 비슷한 제품</h2><span class="chip st-no">부가 기능</span></div>
      <p class="small muted" style="margin:6px 0 14px">같은 유형의 제품 중 이 제품과 확인 결과가 다른 제품입니다. 더 친환경적이라고 단정하지 않고 다른 점만 보여 드려요.</p>
      <div class="pgrid">${similar(p).map(s => `<a class="card" href="#/product/${s.p['제품ID']}" style="padding:12px;display:flex;flex-direction:column;gap:6px"><span class="small muted">${esc(s.p['브랜드명'])}</span><b style="font-size:14px">${esc(s.p['제품명'])}</b><span class="small" style="color:var(--green-dark)">${esc(s.diff)}</span></a>`).join('') || '<span class="small muted">비교할 제품이 없습니다.</span>'}</div>
    </div>
  </div>`;
}
function linkLine(label, url){ return url && /^https?:\/\//.test(url) ? ` · <a class="link" href="${esc(url)}" target="_blank" rel="noopener">${label} ↗</a>` : ''; }
function certDesc(n){ if (n.startsWith('COSMOS')) return GLOSS[3].def; if (n === 'NATRUE') return GLOSS[4].def; if (n === 'KTR') return GLOSS[5].def; return ''; }
function similar(p){
  return PRODUCTS.filter(x => x !== p && x['유형'] === p['유형']).map(x => {
    const diffs = CRITERIA.filter(c => x.J[c.key].st === 'ok' && p.J[c.key].st !== 'ok').map(c => c.key === 'harm' ? '유해 우려 성분 일치 0개' : c.name + ' ' + x.J[c.key].label);
    return {p:x, diff:diffs.slice(0, 2).join(' · '), n:diffs.length, gap:Math.abs(x.price - p.price)};
  }).filter(s => s.n).sort((a, b) => a.gap - b.gap).slice(0, 4);
}
function refillReq(id){ const r = store.get('vd_refillreq', {}); r[id] = (r[id] || 0) + 1; store.set('vd_refillreq', r); const el = document.getElementById('rq-' + id); if (el) el.textContent = +el.textContent + 1; toast('리필 판매 요청이 접수되었습니다.'); }
function toggleWish(id){ let w = store.get('vd_wish', []); w = w.includes(id) ? w.filter(x => x !== id) : [...w, id]; store.set('vd_wish', w); toast(w.includes(id) ? '관심 제품에 담았습니다.' : '관심 제품에서 뺐습니다.'); route(); }

/* ---------- 후기 (시연용 예시 데이터) ---------- */
function seeded(id){ let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return () => (h = (h * 1103515245 + 12345) >>> 0) / 4294967296; }
const RV_POOL = {
  good:['순해서 매일 써도 자극이 없어요.','흡수가 빨라서 끈적임이 없어요.','촉촉함이 오래가요.','향이 은은해서 부담이 없어요.','민감한 날에도 따갑지 않았어요.','발림성이 좋아서 손이 자주 가요.','세안 후 당김이 거의 없어요.','가볍게 발려서 아침에 쓰기 좋아요.'],
  bad:['용량 대비 가격이 조금 있어요.','향이 거의 없어서 아쉬워요.','건성에게는 조금 가벼울 수 있어요.','펌프가 가끔 뻑뻑해요.','특별히 아쉬운 점은 없어요.','양 조절이 조금 어려워요.'],
  eco:['용기를 헹궈서 분리배출하기 편했어요.','리필을 같이 사서 용기를 다시 쓰고 있어요.','라벨이 잘 떨어지지 않아 분리배출이 조금 번거로웠어요.','과대포장 없이 와서 좋았어요.','튜브라 남은 내용물을 끝까지 쓰기 어려웠어요.'],
  skins:['건성','지성','복합성','민감성','트러블'], ages:['20대','30대','40대'],
  ids:['eco','gre','lea','min','sol','hae','dew','moa','yun','bom'],
  pros:['순해요','촉촉해요','흡수가 빨라요','자극 없어요','향이 은은해요','분리배출 쉬워요'],
  cons:['가격이 있어요','향이 약해요','양 조절 어려워요','라벨 제거 어려워요'],
};
function reviewsFor(p){
  const r = seeded(p['제품ID']); const pick = a => a[Math.floor(r() * a.length)];
  const n = 5 + Math.floor(r() * 3);
  const out = [];
  for (let i = 0; i < n; i++){
    const sponsored = i === 1 || (i === 4 && r() > .5);
    const hasEco = r() > .5;
    out.push({user: pick(RV_POOL.ids) + '*****', age: pick(RV_POOL.ages), skin: pick(RV_POOL.skins), rate: sponsored ? 5 : 3 + Math.floor(r() * 3),
      date: `2026.12.${String(22 - i * 3 - Math.floor(r() * 2)).padStart(2, '0')}`, sponsored, re: !sponsored && r() > .65, photo: r() > .6,
      good: pick(RV_POOL.good), bad: sponsored ? '특별히 아쉬운 점은 없어요.' : pick(RV_POOL.bad), eco: hasEco ? pick(RV_POOL.eco) : '', help: sponsored ? Math.floor(r() * 4) : 3 + Math.floor(r() * 30)});
  }
  return out;
}
function reviewSection(p){
  const all = reviewsFor(p), s = rvState, r = seeded(p['제품ID'] + 'k');
  let shown = all.filter(x => (!s.exclude || !x.sponsored) && (s.skin === '전체' || x.skin === s.skin) && (!s.photo || x.photo) && (!s.eco || x.eco) && (!s.re || x.re));
  if (s.sort === 'new') shown.sort((a, b) => b.date.localeCompare(a.date));
  if (s.sort === 'help') shown.sort((a, b) => b.help - a.help);
  if (s.sort === 'high') shown.sort((a, b) => b.rate - a.rate);
  if (s.sort === 'low') shown.sort((a, b) => a.rate - b.rate);
  const real = all.filter(x => !x.sponsored);
  const avg = (real.reduce((a, b) => a + b.rate, 0) / real.length).toFixed(1);
  const total = 40 + Math.floor(r() * 120), spon = Math.floor(total * (.12 + r() * .1));
  const pros = RV_POOL.pros.slice().sort(() => r() - .5).slice(0, 4).map(k => `${k} ${5 + Math.floor(r() * 30)}`);
  const cons = RV_POOL.cons.slice().sort(() => r() - .5).slice(0, 2).map(k => `${k} ${2 + Math.floor(r() * 8)}`);
  const stars = n => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);
  return `<div class="card box" style="margin-top:16px" id="reviews">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><h2 style="font-size:20px">후기 <span class="muted" style="font-size:15px;font-weight:400">${total}</span></h2><button class="btn sm" onclick="toast('구매한 회원만 후기를 쓸 수 있습니다. (시연용)')">후기 쓰기</button></div>
    <div class="rv-summary" style="margin-top:14px">
      <div><div class="small muted">사용 만족도 평균</div><div style="font-size:28px;font-weight:700">${avg} <span class="stars" style="font-size:15px">${stars(Math.round(avg))}</span></div><div class="small muted">실제 구매 후기 기준 · 친환경성 평가 아님</div></div>
      <div><div class="small" style="font-weight:700;margin-bottom:8px">자주 언급된 좋은 점</div>${pros.map(k => `<span class="kw st-ok">${k}</span>`).join('')}</div>
      <div><div class="small" style="font-weight:700;margin-bottom:8px">자주 언급된 아쉬운 점</div>${cons.map(k => `<span class="kw st-no">${k}</span>`).join('')}</div>
    </div>
    <div class="rv-bar">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <button class="toggle ${s.exclude ? 'on' : ''}" aria-pressed="${s.exclude}" onclick="rvState.exclude=!rvState.exclude;route()">${s.exclude ? '☑' : '☐'} 체험단 · 협찬 후기 제외하고 보기</button>
        <label class="small" style="display:flex;gap:8px;align-items:center">정렬 <select onchange="rvState.sort=this.value;route()">${[['help','도움이 돼요 순'],['new','최신순'],['high','별점 높은 순'],['low','별점 낮은 순']].map(([v, l]) => `<option value="${v}" ${s.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:13px">
        <span class="muted">피부 타입</span>${['전체', ...RV_POOL.skins].map(k => `<button class="pill ${s.skin === k ? 'on' : ''}" onclick="rvState.skin='${k}';route()">${k}</button>`).join('')}
        <span style="width:1px;height:18px;background:var(--line);margin:0 4px"></span>
        <label style="display:flex;gap:5px;align-items:center"><input type="checkbox" ${s.photo ? 'checked' : ''} onchange="rvState.photo=this.checked;route()" style="accent-color:var(--green)"> 사진 후기만</label>
        <label style="display:flex;gap:5px;align-items:center"><input type="checkbox" ${s.eco ? 'checked' : ''} onchange="rvState.eco=this.checked;route()" style="accent-color:var(--green)"> 친환경 후기 있는 것만</label>
        <label style="display:flex;gap:5px;align-items:center"><input type="checkbox" ${s.re ? 'checked' : ''} onchange="rvState.re=this.checked;route()" style="accent-color:var(--green)"> 재구매 후기만</label>
      </div>
      <span class="small muted">${s.exclude ? `체험단 · 협찬 후기 ${spon}개를 제외한 실제 구매 후기 ${total - spon}개` : `전체 후기 ${total}개 (체험단 · 협찬 ${spon}개 포함)`}</span>
    </div>
    ${shown.length ? shown.map(x => `<article class="review">
      <div class="small" style="display:flex;flex-direction:column;gap:4px"><b style="font-size:14px">${x.user}</b><span class="muted">${x.age} · ${x.skin}</span><span class="chip ${x.sponsored ? 'st-unk' : 'st-ok'}" style="align-self:flex-start">${x.sponsored ? '체험단 · 제품 제공' : x.re ? '구매 인증 · 재구매' : '구매 인증'}</span></div>
      <div style="display:flex;flex-direction:column;gap:6px">
        <div class="small"><span class="stars">${stars(x.rate)}</span> <span class="muted">${x.date}</span>${x.photo ? ' <span class="chip st-no">사진</span>' : ''}</div>
        ${x.sponsored ? `<span class="small" style="background:var(--unk);color:var(--unk-ink);padding:5px 10px;border-radius:6px;align-self:flex-start">브랜드에서 제품을 무상으로 받아 작성한 후기입니다.</span>` : ''}
        <p style="margin:0;font-size:14px"><b>좋았던 점</b> ${x.good}</p>
        <p style="margin:0;font-size:14px;color:var(--ink-2)"><b style="color:var(--ink)">아쉬운 점</b> ${x.bad}</p>
        ${x.eco ? `<div class="eco"><b style="color:var(--green-dark)">친환경 후기</b> ${x.eco}</div>` : ''}
        <button class="btn sm ghost" style="align-self:flex-start;height:32px" onclick="toast('도움이 돼요를 눌렀습니다.')">도움이 돼요 ${x.help}</button>
      </div></article>`).join('') : `<p class="muted" style="padding:20px 0;text-align:center">조건에 맞는 후기가 없습니다.</p>`}
    <p class="small muted" style="margin:14px 0 0">후기는 구매한 회원만 쓸 수 있고, 체험단·협찬 여부는 작성할 때 반드시 선택합니다. 후기 내용으로 인증·소재 정보를 바꾸지 않습니다. (현재 후기는 시연용 예시입니다)</p>
  </div>`;
}

/* ---------- 팀 작성 문구 (확인 기준 안내 · 용어 사전 · 탄소발자국) ---------- */
const CRIT_TEXT = {
  harm: {
    summary: '환경 유해 우려 등으로 관리되는 확인 대상 성분이 제품에 포함되어 있는지 확인해요.',
    why: '화장품에 사용된 일부 성분은 사용 후 하수 등을 통해 환경으로 유입될 수 있습니다. 환경에 영향을 줄 우려가 있는 성분에 관한 정보는 소비자가 보다 신중하게 제품을 선택하는 데 도움이 됩니다.',
    how: () => `유럽화학물질청(ECHA)의 규제 및 규제 후보 목록을 바탕으로 선정한 ${HARM.length}개 성분을 제품의 영문 전성분과 비교합니다. 성분명이 정확히 일치하는 경우를 확인하며, 여러 형태로 쓰이는 Nonoxynol, Octoxynol, Polyurethane 3개 성분은 이름이 같은 계열로 시작하는 경우까지 확인합니다. 일치한 성분 수를 제공합니다.`,
    read: [['일치 성분 0개', 'ok', '확인 대상 성분과 일치하는 성분이 없는 경우'], ['일치 성분 N개', 'no', '확인 대상 성분과 일치하는 성분이 N개 있는 경우 (제품 상세 전성분에서 빨간색으로 표시)'], ['성분 정보 미공개', 'unk', '전성분이 공개되지 않아 비교할 수 없는 경우']],
    note: '확인 대상 성분이 포함되어 있다고 해서 반드시 인체 또는 환경에 유해하거나 법적으로 사용이 금지된 것은 아닙니다. 실제 규제 적용 여부와 환경 영향은 물질의 특성, 함량, 사용 및 노출 조건 등에 따라 달라질 수 있습니다. 또한 일치 성분이 없다고 해서 제품의 환경적 안전성이 보장된 것은 아닙니다.',
  },
  cert: {
    summary: '원료 구성과 제조 방식 등에 관한 외부 인증을 받은 제품인지 확인해요.',
    why: '천연, 유기농, 친환경이라는 표현만으로는 제품이 어떤 기준을 충족하는지 알기 어렵습니다. 외부 인증은 제품의 원료 구성과 제조 방식 등이 정해진 기준에 부합하는지 이해하는 데 도움이 됩니다.',
    how: () => '수집한 제품의 인증 정보를 바탕으로 VERDANTIA에서 인정하는 원료 관련 인증의 보유 여부를 확인합니다.',
    listLabel: '인정 대상', list: () => CERTS.join(', '),
    read: [['인증명 (예: COSMOS ORGANIC)', 'ok', '제품이 보유한 인증명을 표시'], ['원료 인증 없음', 'no', 'VERDANTIA가 인정하는 원료 인증이 확인되지 않은 경우']],
    note: '인증마다 검증 대상 및 세부 기준이 다릅니다. 화장품 완제품에 대한 인증과 개별 원료에 대한 인증은 상이하며, 인증 보유 여부만으로 제품의 전체적인 환경 영향을 판단할 수는 없습니다.',
  },
  bio: {
    summary: 'VERDANTIA에서 선정한 생분해성 기준 원료가 사용되었는지 확인해요.',
    why: '생분해성이 있는 원료는 적절한 환경 조건에서 미생물에 의해 분해될 수 있습니다. 이러한 원료를 사용하면 성분으로 인한 환경 부담을 줄이는 데 도움이 될 수 있습니다.',
    how: () => 'VERDANTIA는 화학 소재 기업 Dow의 원료 제품 자료를 참고하여 세 가지 계면활성제를 확인 대상 원료로 선정하고, 제품의 영문 전성분에서 해당 원료의 포함 여부를 확인합니다.',
    listLabel: '기준 원료', list: () => 'Decyl Glucoside (데실글루코사이드), Coco-Glucoside (코코-글루코사이드), Lauryl Glucoside (라우릴글루코사이드)',
    read: [['포함', 'ok', '기준 원료가 하나 이상 포함된 경우'], ['미포함', 'no', '기준 원료가 포함되어 있지 않은 경우']],
    note: '특정 원료의 포함 여부를 확인하는 기준으로, 제품 전체의 생분해성을 평가하는 것은 아닙니다. 기준 원료가 포함되어 있지 않더라도 다른 생분해성 원료가 사용되었을 수 있습니다.',
  },
  vegan: {
    summary: '제품의 비건 관련 인증 또는 외부 검증 내역을 확인해요.',
    why: '비건 제품에 대한 정보는 동물 유래 원료의 사용을 지양하고 동물복지를 고려하는 소비자들의 소비 활동에 도움이 됩니다. 브랜드 자체 비건 표기와 독립적인 기관의 검증 여부를 구분하여 확인하는 것이 중요합니다.',
    how: () => '수집한 제품 정보를 바탕으로 VERDANTIA에서 인정하는 비건 관련 인증 또는 검증 내역을 확인합니다. 브랜드 자체 비건 표기는 외부 인증과 구분합니다.',
    listLabel: '인정 대상', list: () => VEGANS.join(', '),
    read: [['인증명 (예: The Vegan Society)', 'ok', '제품이 보유한 비건 인증명을 표시'], ['비건 인증 없음', 'no', 'VERDANTIA가 인정하는 비건 인증이 확인되지 않은 경우'], ['자체 표기 있음(인증 아님)', 'unk', '브랜드가 비건이라고 표시했지만 외부 인증은 확인되지 않은 경우 (함께 안내)']],
    note: '비건 인증이 확인되지 않았다고 해서 반드시 동물 유래 원료를 사용한 제품이라는 의미는 아닙니다. 또한 동물실험을 하지 않았다는 표시만으로 동물 유래 원료를 사용하지 않았다고 판단하기는 어렵습니다.',
  },
  recycle: {
    summary: '화장품 포장재가 얼마나 재활용하기 쉬운 재질과 구조로 이루어져 있는지 확인해요.',
    why: '같은 소재라도 포장재의 색상, 라벨, 부착물 및 재질 구성에 따라 재활용의 용이성이 달라질 수 있습니다. 재활용하기 쉬운 포장재를 선택하는 것은 자원순환에 도움이 될 수 있습니다.',
    how: () => '제품에 공개된 포장재 재활용 용이성 등급 정보를 바탕으로, 환경부 고시 제2025-165호에 따른 등급을 확인합니다.',
    read: [['재활용 최우수', 'grade', '재활용이 가장 용이한 등급'], ['재활용 우수', 'grade', '재활용에 유리한 등급'], ['재활용 보통', 'grade', '중간 수준의 재활용 용이성을 나타내는 등급'], ['재활용 어려움', 'grade', '재활용 과정에서 어려움이 있는 등급'], ['미확인', 'unk', '재활용 용이성 등급 정보가 확인되지 않은 상태']],
    note: '재활용 용이성 등급은 포장재의 재질과 구조 등에 관한 평가입니다. 실제 재활용 여부는 올바른 분리배출, 내용물 제거 및 지역별 수거·처리 환경 등에 따라 달라질 수 있습니다.',
  },
  pcr: {
    summary: '소비 후 재활용된 플라스틱(PCR)이 제품 포장재에 사용되었는지 확인해요.',
    why: 'PCR(Post-Consumer Recycled) 플라스틱은 사용 후 배출된 플라스틱을 재활용한 소재입니다. 새로운 플라스틱 원료의 사용을 줄이고 기존 자원을 다시 활용하는 데 도움이 될 수 있습니다.',
    how: () => '수집한 제품의 포장재 정보를 바탕으로 PCR 플라스틱 적용 여부를 확인하며, 함량 정보가 있는 경우 함께 제공합니다.',
    read: [['적용', 'ok', 'PCR 플라스틱을 사용한 사실이 확인된 경우'], ['미적용', 'no', 'PCR 플라스틱을 사용하지 않은 사실이 확인된 경우'], ['미확인', 'unk', 'PCR 플라스틱 사용 여부를 판단할 정보가 부족한 경우']],
    note: 'PCR이 적용되었다고 해서 포장재 전체가 재생 플라스틱으로 만들어졌다는 의미는 아닙니다. 적용 부위와 함량은 제품마다 다를 수 있으며, PCR 적용 여부와 재활용 용이성은 서로 다른 개념입니다.',
  },
  refill: {
    summary: '기존 용기를 다시 사용할 수 있는 리필 제품이 판매되고 있는지 확인해요.',
    why: '기존 화장품 용기를 반복적으로 사용하면 새로운 용기 생산에 필요한 자원과 포장 폐기물을 줄이는 데 도움이 될 수 있습니다.',
    how: () => '수집한 제품 판매 정보를 바탕으로 해당 제품의 리필 제품 판매 여부를 확인합니다.',
    read: [['판매', 'ok', '리필 제품이 판매되는 것으로 확인된 경우'], ['미판매', 'no', '제품 데이터에 리필 미판매로 기록된 경우']],
    note: '리필 제품에도 별도의 포장재가 사용될 수 있습니다. 리필을 통한 환경 부담 감소 효과는 기존 용기의 재사용 횟수와 리필 포장재의 재질, 중량 등에 따라 달라질 수 있습니다.',
  },
};
const GLOSS = [
  {t:'PCR(재생 플라스틱)', def:'일상에서 사용한 뒤 버려진 플라스틱을 재활용하여 만든 소재입니다.', why:'새로운 플라스틱 원료의 사용을 줄이고 자원순환에 기여할 수 있습니다.', how:'제품 포장이나 공식 제품 정보에서 PCR 표시와 적용 함량을 확인해 보세요.', warn:'PCR 적용 여부와 재활용 용이성은 서로 다른 개념입니다.', rel:['PCR 적용 제품 보기', '#/products?f=pcr']},
  {t:'생분해성 원료', def:'적절한 환경 조건에서 미생물에 의해 분해될 수 있는 원료입니다.', why:'성분으로 인한 환경 부담을 줄이는 데 도움이 될 수 있습니다.', how:'제품의 전성분에서 VERDANTIA의 확인 대상 원료를 확인해 보세요.', warn:'특정 원료의 생분해성이 제품 전체의 생분해성을 의미하지는 않습니다.', rel:['생분해성 기준 원료 포함 제품 보기', '#/products?f=bio']},
  {t:'재활용 용이성 등급', def:'포장재의 재질과 구조 등이 얼마나 재활용하기 쉬운지 나타내는 등급입니다.', why:'재활용이 가능한 포장재의 재질 및 구조를 이해할 수 있습니다.', how:'제품 포장 또는 공식 제품 정보에서 재활용 용이성 등급을 확인해 보세요.', warn:'재활용 용이성 등급이 높더라도 올바른 분리배출이 필요합니다.', rel:['재활용 최우수·우수 제품 보기', '#/products?f=recycle']},
  {t:'COSMOS', def:'천연·유기농 화장품 및 원료에 관한 국제적인 인증 기준입니다.', why:'원료 구성 및 제조 방식 등에 관한 기준의 충족 여부를 확인할 수 있습니다.', how:'화장품에 표시된 COSMOS ORGANIC 또는 COSMOS NATURAL 인증 마크를 확인해 보세요.', warn:'ORGANIC과 NATURAL은 유기농 원료 함량 등 세부 요구 기준에서 차이가 있습니다.', rel:['COSMOS 인증 제품 보기', '#/products?f=cosmos']},
  {t:'NATRUE', def:'천연·유기농 화장품 및 원료 등에 관한 인증제도입니다.', why:'천연·유기농 화장품의 독립적인 기준을 충족했는지 확인할 수 있습니다.', how:'NATRUE 인증 마크 또는 공식 인증 제품 정보를 확인해 보세요.', warn:'천연 화장품이라고 해서 모든 원료가 유기농이거나 환경에 미치는 영향이 없는 것은 아닙니다.', rel:['NATRUE 인증 제품 보기', '#/products?f=natrue']},
  {t:'KTR 클린화장품 인증', def:'한국화학융합시험연구원(KTR)이 운영하는 클린화장품 단체표준 인증제도입니다.', why:'클린화장품에 관한 정해진 표준의 충족 여부를 확인할 수 있습니다.', how:'클린화장품 인증 마크와 공식 인증 정보를 확인해 보세요.', warn:'KTR의 타 인증 또는 시험성적서와 클린화장품 인증을 구분해야 합니다.', rel:['KTR 클린화장품 인증 제품 보기', '#/products?f=ktr']},
  {t:'비건 인증', def:'동물 유래 원료 사용 여부 등을 인증기관별 기준에 따라 검증하는 제도입니다.', why:'동물 유래 원료 사용을 지양하려는 소비자의 소비 활동에 도움이 됩니다.', how:'제품의 비건 인증 마크와 공식 인증 정보를 확인해 보세요.', warn:'브랜드 자체 비건 표기와 외부 인증은 구분되며, 인증마다 검증 범위가 다릅니다.', rel:['비건 인증 제품 보기', '#/products?f=vegan']},
  {t:'INCI(성분 국제 표기명)', def:'화장품 원료를 국제적으로 일관되게 표기하기 위한 명칭 체계입니다.', why:'국가나 언어가 다른 화장품 성분 정보를 비교하는 데 도움이 됩니다.', how:'제품의 영문 전성분 정보에서 원료 명칭을 확인해 보세요.', warn:'INCI 명칭 자체는 원료의 안전성이나 친환경성을 보증하지 않습니다.', rel:['전체 제품의 전성분 확인하기', '#/products']},
  {t:'탄소발자국', def:'산정 범위에서 발생하는 온실가스 배출량을 이산화탄소 환산량(CO₂e)으로 나타낸 지표입니다.', why:'제품, 소재의 기후변화 관련 환경 영향을 이해하는 데 도움이 됩니다.', how:'탄소발자국 정보와 함께 단위 및 산정 범위를 확인해 보세요.', warn:'소재별 탄소발자국과 제품 전체의 탄소발자국은 구분해야 합니다.', rel:['소재별 탄소발자국 보기', '#/criteria/carbon'], relHead:'관련 정보'},
];
const CARBON_TEXT = [
  ['탄소발자국이란?', '제품이나 소재의 생산, 사용, 폐기 등 정해진 산정 범위에서 발생하는 온실가스 배출량을 이산화탄소 환산량(CO₂e)으로 나타낸 지표입니다.'],
  ['왜 참고 정보인가요?', '동일한 무게를 기준으로 소재별 탄소발자국 정보를 비교할 수 있지만, 실제 제품의 환경 영향은 사용된 포장재의 중량과 구성 등에 따라 달라집니다. 따라서 VERDANTIA는 소재별 탄소발자국을 제품의 기준 충족 여부를 판단하는 항목이 아닌 참고 정보로 제공합니다.'],
  ['주의할 점', '소재 1kg당 탄소발자국이 낮다고 해서 해당 소재를 사용한 제품의 전체 탄소발자국이 반드시 낮은 것은 아닙니다. 데이터의 산정 범위와 조건, 실제 사용된 소재의 중량과 구성을 함께 고려해야 합니다.'],
];
/* ---------- 화면: 확인 기준 안내 ---------- */
const CRIT_DATA_NOTE = {
  harm: () => `ECHA(유럽화학물질청) 규제 목록과 규제 후보 목록의 성분 ${HARM.length}개를 제품 영문 전성분과 비교합니다.`,
  cert: () => `인정하는 원료 인증: ${CERTS.join(', ')}`,
  bio: () => `기준 원료 ${BIO.length}종: Decyl Glucoside(데실글루코사이드), Coco-Glucoside(코코-글루코사이드), Lauryl Glucoside(라우릴글루코사이드)`,
  vegan: () => `인정하는 비건 인증: ${VEGANS.join(', ')}`,
  recycle: () => '표시 값: 재활용 최우수 · 우수 · 보통 · 어려움 · 미확인 (환경부 고시 제2025-165호)',
  pcr: () => '표시 값: 적용 · 미적용 · 미확인',
  refill: () => '표시 값: 판매 · 미판매',
};
const CRIT_FILTER = {harm:'harm0', cert:'anycert', bio:'bio', vegan:'vegan', recycle:'recycle', pcr:'pcr', refill:'refill'};
const GLOSSARY = ['PCR(재생 플라스틱)', '생분해성 원료', '재활용 용이성 등급', 'COSMOS', 'NATRUE', 'KTR 클린화장품 인증', '비건 인증', 'INCI(성분 국제 표기명)', '탄소발자국'];
function viewCriteria(key){
  key = key || 'harm';
  setNav(key === 'glossary' ? 'guide' : key === 'carbon' ? 'guide' : 'criteria');
  const idx = CRITERIA.findIndex(c => c.key === key);
  const nav = `<nav class="card crit-nav" aria-label="기준 목록"><span class="grp">확인 기준</span>${CRITERIA.map(c => `<a href="#/criteria/${c.key}" class="${c.key === key ? 'on' : ''}">${c.name}</a>`).join('')}<span class="grp">환경 정보 가이드</span><a href="#/criteria/glossary" class="${key === 'glossary' ? 'on' : ''}">친환경 용어 사전</a><a href="#/criteria/carbon" class="${key === 'carbon' ? 'on' : ''}">소재별 탄소발자국(참고)</a></nav>`;
  let body = '';
  if (idx >= 0){
    const c = CRITERIA[idx];
    const cnt = PRODUCTS.filter(p => ['ok', 'grade'].includes(p.J[key].st)).length;
    const T = CRIT_TEXT[key];
    const nFit = key === 'recycle' ? PRODUCTS.filter(FILTERS.find(f => f.key === 'recycle').fn).length : cnt;
    body = `<article class="card box" style="display:flex;flex-direction:column;gap:16px">
      <div><span class="small muted">기준 ${idx + 1} / 7</span><h2 style="font-size:24px;margin-top:4px">${c.name}</h2></div>
      <p class="summary">${esc(T.summary)}</p>
      <div class="blocks">
        <div class="blk"><h4>왜 중요한가요?</h4><p>${esc(T.why)}</p></div>
        <div class="blk"><h4>VERDANTIA는 이렇게 확인해요</h4><p>${esc(T.how())}</p>${T.list ? `<p style="margin-top:8px"><b>${T.listLabel}</b><br>${esc(T.list())}</p>` : ''}</div>
        <div class="blk"><h4>표시 읽는 법</h4><ul class="readlist">${T.read.map(([l, st, d]) => `<li><span class="chip st-${st}">${ICON[st]} ${esc(l)}</span><span>${esc(d)}</span></li>`).join('')}</ul></div>
        <div class="blk"><h4>알아두면 좋은 점</h4><p>${esc(T.note)}</p></div>
      </div>
      <a class="btn primary" style="align-self:flex-start" href="#/products?f=${CRIT_FILTER[key]}">${key === 'recycle' ? '재활용 최우수·우수 제품 보기' : key === 'harm' ? '일치 성분 0개 제품 보기' : key === 'cert' ? '원료 인증 제품 보기' : '이 조건에 해당하는 제품 보기'} (${key === 'cert' ? PRODUCTS.filter(p => p.J.cert.st === 'ok').length : nFit}개) →</a>
    </article>`;
  } else if (key === 'glossary'){
    body = `<article class="card box" style="display:flex;flex-direction:column;gap:16px"><h2 style="font-size:24px">친환경 용어 사전</h2>
      <p class="small muted" style="margin:0">제품 정보에 자주 나오는 친환경 용어를 쉬운 말로 풀었습니다. 용어를 누르면 설명이 펼쳐집니다.</p>
      ${GLOSS.map((g, gi) => `<details class="card" style="padding:14px 16px" ${gi === 0 ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">${esc(g.t)} <span class="small muted" style="font-weight:400">— ${esc(g.def)}</span></summary>
        <div class="blocks gl5" style="margin-top:12px">${[['왜 중요한가', g.why], ['확인하는 법', g.how], ['주의할 점', g.warn]].map(([h, v]) => `<div class="blk"><h4 style="font-size:13px">${h}</h4><p>${esc(v)}</p></div>`).join('')}<div class="blk"><h4 style="font-size:13px">${g.relHead || '관련 제품'}</h4><a class="link" href="${g.rel[1]}">${esc(g.rel[0])} →</a></div></div></details>`).join('')}
    </article>`;
  } else if (key === 'carbon'){
    const rows = Object.entries(CARBON).filter(([, v]) => v != null).sort((a, b) => a[1] - b[1]);
    const maxC = Math.max(...rows.map(r => r[1]));
    body = `<article class="card box" style="display:flex;flex-direction:column;gap:16px"><h2 style="font-size:24px">소재별 탄소발자국 <span class="small muted" style="font-weight:400">참고 정보</span></h2>
      <div class="blocks" style="grid-template-columns:repeat(3,minmax(0,1fr))">${CARBON_TEXT.map(([h, v]) => `<div class="blk"><h4>${h}</h4><p>${esc(v)}</p></div>`).join('')}</div>
      <div><b>소재 1kg당 탄소발자국 (kg CO₂e)</b>
        ${rows.map(([m, v]) => `<div class="bar-row"><span class="small">${esc(m)}</span><div class="bar"><span class="${carbonBand(v) === '높은 편' ? 'mine' : ''}" style="width:${(v / maxC * 100).toFixed(1)}%"></span></div><span class="small">${v} · ${carbonBand(v)}</span></div>`).join('')}
        <div class="bar-row"><span class="small">OTHER</span><span class="small muted">수치 없음</span><span class="chip st-unk">? 확인 불가</span></div>
      </div>
      <p class="small muted" style="margin:0"><b>상대적 범위 구분 안내</b> '낮은 편', '중간', '높은 편'은 VERDANTIA에서 수치가 제공된 ${rows.length}개 소재를 값의 순서에 따라 구분한 상대적인 범위이며, 공식적인 환경성 등급을 의미하지 않습니다.</p>
      <p class="small muted" style="margin:0">출처: 한국환경산업기술원 환경성적표지 평가계수 (소재 1kg당 kg CO₂e)</p>
    </article>`;
  }
  return `<div class="wrap"><h1 class="page-title">${key === 'glossary' || key === 'carbon' ? '환경 정보 가이드' : '확인 기준 안내'}</h1>
    <p class="muted" style="margin:0 0 16px">VERDANTIA는 점수 대신, 7가지 기준마다 확인된 사실을 기준에 맞는 표시로 보여 드립니다.</p>
    <div style="margin-bottom:20px">${LEGEND()}</div>
    <div class="crit-layout">${nav}<div style="flex:1;min-width:0">${body}</div></div></div>`;
}

/* ---------- 화면: 비교 ---------- */
function viewCompare(){
  setNav('');
  const ids = store.get('vd_compare', []).filter(id => BYID[id]);
  const ps = ids.map(id => BYID[id]);
  const cols = [...ps, ...Array(Math.max(0, 3 - ps.length)).fill(null)];
  const cell = (p, fn) => p ? `<td>${fn(p)}</td>` : '<td class="muted">—</td>';
  return `<div class="wrap"><h1 class="page-title">제품 비교</h1>
    <p class="muted">기준별 상태와 차이만 보여 줍니다. 제품을 누르면 상세 페이지로 이동해 구매할 수 있습니다.</p>
    <div class="card scroll" style="margin-top:16px"><table class="t">
      <thead><tr><th style="width:200px">항목</th>${cols.map(p => p ? `<th><a href="#/product/${p['제품ID']}" style="display:flex;flex-direction:column;gap:6px;color:var(--ink)">${img(p).replace('class="img-box"', 'class="img-box" style="height:110px;border-radius:8px"')}<b style="font-size:14px">${esc(p['제품명'])}</b><span class="small muted" style="font-weight:400">${won(p.price)} · 100${p['용량단위']}당 ${won(p.unitPrice)}</span><span class="link small">구매하러 가기 →</span></a><button class="small" style="border:none;background:none;color:var(--ink-3);text-decoration:underline;padding:4px 0" onclick="toggleCompare('${p['제품ID']}');route()">빼기</button></th>` : `<th><a href="#/products" class="img-box" style="height:110px;border-radius:8px;border:1px dashed #B9BEB9;background:#FAFAF8">+ 제품 추가</a></th>`).join('')}</tr></thead>
      <tbody>
        ${CRITERIA.map(c => `<tr><td><b>${c.name}</b></td>${cols.map(p => cell(p, x => `${stChip(x.J[c.key])}${x.J[c.key].self ? '<div class="small muted" style="margin-top:4px">자체 표기 있음(인증 아님)</div>' : ''}`)).join('')}</tr>`).join('')}
        <tr><td><b>포장 소재</b></td>${cols.map(p => cell(p, x => esc(splitMats(x['포장소재']).map(carbonLabel).join(', ')))).join('')}</tr>
      </tbody></table></div>
    ${!ps.length ? `<p class="muted" style="margin-top:16px">비교함이 비어 있습니다. 제품 목록에서 '비교함에 담기'를 눌러 주세요.</p>` : ''}
  </div>`;
}

/* ---------- 화면: 장바구니 · 주문 ---------- */
function cartTotals(){
  const cart = store.get('vd_cart', []).filter(x => BYID[x.id]);
  const sel = cart.filter(x => x.sel !== false);
  const sum = sel.reduce((a, x) => a + BYID[x.id].price * x.qty, 0);
  const ship = sel.length ? CONFIG.shippingFee : 0;
  return {cart, sel, sum, ship, total: sum + ship};
}
function cartUpdate(id, field, val){
  const cart = store.get('vd_cart', []);
  const it = cart.find(x => x.id === id); if (!it) return;
  if (field === 'del') cart.splice(cart.indexOf(it), 1); else it[field] = val;
  store.set('vd_cart', cart); renderUtils(); route();
}
function steps(n){ return `<div class="steps">${['장바구니','주문서 작성','결제','주문 완료'].map((s, i) => i + 1 === n ? `<b>${i + 1} ${s}</b>` : `<span>${i + 1} ${s}</span>`).join('<span>›</span>')}</div>`; }
function viewCart(){
  setNav('');
  const {cart, sum, ship, total, sel} = cartTotals();
  const refillHint = cart.find(x => BYID[x.id].J.refill.st === 'ok');
  return `<div class="wrap">${steps(1)}<h1 class="page-title" style="margin-top:12px">장바구니</h1>
    ${cart.length ? `<div class="cart-layout"><div class="cart-items">
      ${cart.map(x => { const p = BYID[x.id]; return `<div class="card cart-item">
        <input type="checkbox" aria-label="선택" ${x.sel !== false ? 'checked' : ''} onchange="cartUpdate('${x.id}','sel',this.checked)" style="width:18px;height:18px;accent-color:var(--green)">
        <a href="#/product/${x.id}">${img(p, '이미지')}</a>
        <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px"><span class="small muted">${esc(p['브랜드명'])}</span><a href="#/product/${x.id}"><b>${esc(p['제품명'])}</b></a><div style="display:flex;gap:5px;flex-wrap:wrap">${okTags(p, 4)}</div></div>
        <input type="number" min="1" value="${x.qty}" aria-label="수량" onchange="cartUpdate('${x.id}','qty',Math.max(1,+this.value||1))" style="width:64px;height:40px;border:1px solid #A9AEA9;border-radius:6px;padding:0 8px;font:inherit">
        <b style="width:100px;text-align:right">${won(p.price * x.qty)}</b>
        <button class="btn sm ghost" aria-label="삭제" onclick="cartUpdate('${x.id}','del')">✕</button>
      </div>`; }).join('')}
      ${refillHint ? `<div class="placeholder" style="font-size:14px">리필 안내 — 장바구니의 '${esc(BYID[refillHint.id]['제품명'])}'은(는) 리필 제품도 판매합니다. 다 쓴 용기는 리필로 다시 채워 보세요.</div>` : ''}
    </div>
    <aside class="card summary"><b style="font-size:18px">결제 예정 금액</b>
      <div class="row"><span>상품 금액</span><span>${won(sum)}</span></div>
      <div class="row"><span>배송비</span><span>${won(ship)}</span></div>
      <div class="row" style="border-top:1px solid var(--line);padding-top:12px;font-size:18px;font-weight:700"><span>합계</span><span>${won(total)}</span></div>
      <button class="btn primary lg" ${sel.length ? '' : 'disabled'} onclick="location.hash='#/checkout'">주문하기</button>
      <p class="small muted" style="margin:0">VERDANTIA에서 직접 판매·배송합니다.</p>
    </aside></div>` : `<div class="card box" style="text-align:center">장바구니가 비어 있습니다. <a class="link" href="#/products">제품 보러 가기</a></div>`}
  </div>`;
}
function viewCheckout(){
  setNav('');
  const {sel, sum, ship, total} = cartTotals();
  if (!sel.length) return `<div class="wrap section">주문할 제품이 없습니다. <a class="link" href="#/products">제품 보러 가기</a></div>`;
  const user = store.get('vd_user', null) || {};
  return `<div class="wrap">${steps(2)}<h1 class="page-title" style="margin-top:12px">주문서 작성</h1>
    <div class="cart-layout">
      <form class="form card box" style="flex:1;max-width:none" onsubmit="event.preventDefault();placeOrder(this)">
        <label>받는 분<input name="name" required value="${esc(user.name || '')}" placeholder="이름"></label>
        <label>연락처<input name="phone" required placeholder="010-0000-0000"></label>
        <label>주소<textarea name="addr" required placeholder="배송 받을 주소"></textarea></label>
        <fieldset style="border:none;padding:0;margin:0"><legend style="font-size:14px;font-weight:500;margin-bottom:6px">결제 수단 (시연용)</legend>
          <label style="flex-direction:row;align-items:center;font-weight:400"><input type="radio" name="pay" value="카드" checked style="height:auto;accent-color:var(--green)"> 신용·체크카드</label>
          <label style="flex-direction:row;align-items:center;font-weight:400"><input type="radio" name="pay" value="계좌이체" style="height:auto;accent-color:var(--green)"> 계좌이체</label>
        </fieldset>
        <button class="btn primary lg">${won(total)} 결제하기</button>
        <p class="small muted" style="margin:0">시연용 프로토타입으로 실제 결제는 이루어지지 않습니다.</p>
      </form>
      <aside class="card summary"><b>주문 상품 ${sel.length}종</b>
        ${sel.map(x => `<div class="row"><span style="max-width:200px">${esc(BYID[x.id]['제품명'])} × ${x.qty}</span><span>${won(BYID[x.id].price * x.qty)}</span></div>`).join('')}
        <div class="row" style="border-top:1px solid var(--line);padding-top:10px"><span>배송비</span><span>${won(ship)}</span></div>
        <div class="row" style="font-weight:700;font-size:17px"><span>합계</span><span>${won(total)}</span></div>
      </aside>
    </div></div>`;
}
function placeOrder(form){
  const {sel, total} = cartTotals();
  const d = new Date();
  const no = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(Math.floor(Math.random() * 9000) + 1000)}`;
  const orders = store.get('vd_orders', []);
  orders.unshift({no, date:`${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`, state:'결제 완료', items: sel.map(x => ({id:x.id, qty:x.qty})), total});
  store.set('vd_orders', orders);
  store.set('vd_cart', store.get('vd_cart', []).filter(x => x.sel === false));
  store.set('vd_last', no); renderUtils(); location.hash = '#/complete';
}
function viewComplete(){
  return `<div class="wrap">${steps(4)}<div class="card box" style="margin-top:24px;text-align:center;padding:48px 24px">
    <div class="dot st-ok" style="width:56px;height:56px;border-radius:28px;font-size:24px;margin:0 auto 14px">✓</div>
    <h1 style="font-size:26px">주문이 완료되었습니다</h1>
    <p class="muted">주문번호 ${esc(store.get('vd_last', ''))} · 마이페이지에서 주문 내역을 확인할 수 있습니다.</p>
    <div style="display:flex;gap:10px;justify-content:center;margin-top:16px"><a class="btn" href="#/mypage">주문 내역 보기</a><a class="btn primary" href="#/products">쇼핑 계속하기</a></div>
  </div></div>`;
}

/* ---------- 화면: 로그인 · 회원가입 · 관심 분야 ---------- */
function viewLogin(){
  return `<div class="wrap"><h1 class="page-title">로그인</h1>
    <form class="form card box" onsubmit="event.preventDefault();const u=store.get('vd_user',null)||{};store.set('vd_user',Object.assign(u,{email:this.email.value,name:u.name||this.email.value.split('@')[0]}));renderUtils();location.hash='#/'">
      <label>이메일<input name="email" type="email" required placeholder="you@example.com"></label>
      <label>비밀번호<input name="pw" type="password" required></label>
      <button class="btn primary lg">로그인</button>
      <p class="small muted" style="margin:0">아직 회원이 아니신가요? <a class="link" href="#/signup">회원가입</a> (시연용: 아무 이메일로나 로그인됩니다)</p>
    </form></div>`;
}
function viewSignup(){
  return `<div class="wrap">${signSteps(1)}<h1 class="page-title" style="margin-top:12px">회원가입</h1>
    <form class="form card box" onsubmit="event.preventDefault();store.set('vd_user',{name:this.name.value,email:this.email.value,interests:[]});renderUtils();location.hash='#/interest'">
      <label>이름<input name="name" required></label>
      <label>이메일<input name="email" type="email" required></label>
      <label>비밀번호<input name="pw" type="password" required minlength="4"></label>
      <button class="btn primary lg">다음</button>
    </form></div>`;
}
function signSteps(n){ return `<div class="steps">${['정보 입력','관심 분야 선택','시작하기'].map((s, i) => i + 1 === n ? `<b>${i + 1} ${s}</b>` : `<span>${i + 1} ${s}</span>`).join('<span>›</span>')}</div>`; }
let pickBuf = null;
function viewInterest(fromMy){
  const user = store.get('vd_user', null) || {interests:[]};
  if (pickBuf === null) pickBuf = (user.interests || []).slice();
  return `<div class="wrap">${fromMy ? '' : signSteps(2)}
    <div style="text-align:center;margin:28px 0 22px"><h1 style="font-size:28px">어떤 친환경 정보가 가장 궁금하세요?</h1><p class="muted" style="margin:8px 0 0">관심 있는 분야를 모두 골라 주세요. 이번 주 테마 추천과 제품 목록을 보여 드릴 때 먼저 반영합니다.</p></div>
    <div class="int-grid">${INTERESTS.map(i => `<button class="int-card ${pickBuf.includes(i.key) ? 'on' : ''}" aria-pressed="${pickBuf.includes(i.key)}" onclick="pickBuf=pickBuf.includes('${i.key}')?pickBuf.filter(x=>x!=='${i.key}'):[...pickBuf,'${i.key}'];route()"><span class="ic">${i.mark}</span><b>${i.title}</b><span class="small muted">${i.desc}</span></button>`).join('')}</div>
    <p style="text-align:center;margin:18px 0"><b>${pickBuf.length}</b>개 선택됨 · 마이페이지에서 언제든 바꿀 수 있습니다.</p>
    <div style="display:flex;gap:10px;justify-content:center"><button class="btn lg" onclick="pickBuf=null;location.hash='${fromMy ? '#/mypage' : '#/'}'">${fromMy ? '취소' : '나중에 할게요'}</button><button class="btn primary lg" onclick="saveInterests(${fromMy ? 'true' : 'false'})">${fromMy ? '저장하기' : '선택 완료하고 시작하기'}</button></div>
  </div>`;
}
function saveInterests(fromMy){ const u = store.get('vd_user', null) || {}; u.interests = pickBuf; store.set('vd_user', u); pickBuf = null; toast('관심 분야를 저장했습니다.'); location.hash = fromMy ? '#/mypage' : '#/'; }

/* ---------- 화면: 마이페이지 ---------- */
const SAMPLE_ORDERS = [
  {no:'20261218-0012', date:'2026.12.18', state:'배송 중', items:[{id:'CL007', qty:1}], total:0},
  {no:'20261202-0031', date:'2026.12.02', state:'배송 완료', items:[{id:'SE006', qty:1}, {id:'SU001', qty:2}], total:0},
];
let myTab = 'order';
function viewMy(){
  setNav('');
  const user = store.get('vd_user', null);
  if (!user) return `<div class="wrap"><h1 class="page-title">마이페이지</h1><div class="card box">로그인이 필요합니다. <a class="link" href="#/login">로그인</a> · <a class="link" href="#/signup">회원가입</a></div></div>`;
  const orders = [...store.get('vd_orders', []), ...SAMPLE_ORDERS.filter(o => o.items.every(i => BYID[i.id]))].map(o => ({...o, total: o.total || o.items.reduce((a, i) => a + BYID[i.id].price * i.qty, 0) + CONFIG.shippingFee}));
  const tabs = [['order','주문 · 배송'],['wish','관심 제품'],['recent','최근 본 제품'],['interest','관심 분야'],['info','회원 정보']];
  let body = '';
  if (myTab === 'order') body = `<h2 style="font-size:24px;margin-bottom:14px">주문 · 배송</h2>${orders.map(o => `<div class="card box" style="margin-bottom:12px">
      <div class="small" style="display:flex;justify-content:space-between;margin-bottom:10px"><span class="muted">주문일 ${o.date} · 주문번호 ${o.no}</span><b style="color:var(--green)">${o.state}</b></div>
      ${o.items.map(i => { const p = BYID[i.id]; return `<div style="display:flex;gap:14px;align-items:center;padding:6px 0"><a class="thumb" href="#/product/${i.id}" style="width:64px;height:64px;flex-shrink:0;display:block">${img(p, '')}</a><div style="flex:1"><a href="#/product/${i.id}"><b>${esc(p['제품명'])}</b></a><div class="small muted">${won(p.price)} × ${i.qty}</div></div></div>`; }).join('')}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px"><span class="small">결제 금액 <b>${won(o.total)}</b> (배송비 포함)</span><button class="btn sm" onclick="toast('배송 조회는 시연용입니다.')">배송 조회</button></div></div>`).join('')}`;
  if (myTab === 'wish'){ const w = store.get('vd_wish', []).filter(id => BYID[id]); body = `<h2 style="font-size:24px;margin-bottom:14px">관심 제품</h2>${w.length ? `<div class="pgrid">${w.map(id => pcard(BYID[id])).join('')}</div>` : '<p class="muted">관심 제품이 없습니다. 제품 상세에서 ♡를 눌러 담아 보세요.</p>'}`; }
  if (myTab === 'recent'){ const r = store.get('vd_recent', []).filter(id => BYID[id]); body = `<h2 style="font-size:24px;margin-bottom:14px">최근 본 제품</h2>${r.length ? `<div class="pgrid">${r.map(id => pcard(BYID[id])).join('')}</div>` : '<p class="muted">최근 본 제품이 없습니다.</p>'}`; }
  if (myTab === 'interest') body = `<h2 style="font-size:24px;margin-bottom:14px">관심 분야</h2><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">${(user.interests || []).length ? user.interests.map(k => `<span class="chip st-ok" style="font-size:14px;padding:6px 12px">${(INTERESTS.find(i => i.key === k) || {}).title}</span>`).join('') : '<span class="muted">선택한 관심 분야가 없습니다.</span>'}</div><a class="btn primary" href="#/interest-edit">관심 분야 수정하기</a>`;
  if (myTab === 'info') body = `<h2 style="font-size:24px;margin-bottom:14px">회원 정보</h2><div class="card box"><p style="margin:0">이름: ${esc(user.name || '-')}</p><p style="margin:6px 0 0">이메일: ${esc(user.email || '-')}</p></div>`;
  return `<div class="wrap"><div class="my-layout">
    <nav class="card my-nav" aria-label="마이페이지 메뉴"><span class="small muted" style="padding:4px 10px">마이페이지</span>${tabs.map(([k, l]) => `<button class="${myTab === k ? 'on' : ''}" onclick="myTab='${k}';route()">${l}</button>`).join('')}</nav>
    <section style="flex:1;min-width:0">${body}</section></div></div>`;
}

/* ---------- 라우터 ---------- */
function route(){
  const h = location.hash.replace(/^#\/?/, '').split('?')[0];
  const [page, arg] = h.split('/');
  const views = {'':viewHome, about:viewAbout, products:viewProducts, product:() => viewDetail(arg), criteria:() => viewCriteria(arg),
    compare:viewCompare, cart:viewCart, checkout:viewCheckout, complete:viewComplete, login:viewLogin, signup:viewSignup,
    interest:() => viewInterest(false), 'interest-edit':() => viewInterest(true), mypage:viewMy};
  const y = window.scrollY;
  document.getElementById('app').innerHTML = (views[page] || viewHome)();
  renderUtils();
  window.scrollTo(0, y);
}
let lastPage = '';
window.addEventListener('hashchange', () => {
  const page = location.hash.split('?')[0];
  const same = page === lastPage && page.startsWith('#/products');
  lastPage = page;
  route();
  if (!same) window.scrollTo(0, 0);
});

(async function init(){
  [PRODUCTS, CRIT] = await Promise.all([loadCsv(CONFIG.productsUrl, 'csv-products'), loadCsv(CONFIG.criteriaUrl, 'csv-criteria')]);
  if (!PRODUCTS.length){
    document.getElementById('app').innerHTML = location.protocol === 'file:'
      ? '<div class="wrap section"><h2>이 파일은 웹 주소(배포된 사이트)로 열어야 합니다</h2><p class="muted">index.html은 data 폴더의 CSV를 불러와서 화면을 만듭니다. 내 컴퓨터에서 파일을 더블클릭하면 브라우저가 CSV를 막기 때문에 화면이 나오지 않습니다.</p><p class="muted">바로 보려면 같은 폴더의 <b>preview.html</b>을 여세요. 데이터와 사진이 모두 들어 있는 미리보기용 파일입니다.</p></div>'
      : '<div class="wrap section">데이터를 불러오지 못했습니다. data 폴더의 CSV 파일 이름과 위치를 확인해 주세요.</div>';
    return;
  }
  prepare();
  lastPage = location.hash.split('?')[0];
  route();
})();
