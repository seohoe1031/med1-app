/* 본과 1학년 앱 — 껍데기
   1) GitHub 로 로그인 (Supabase Auth)  2) 회원인지 확인 (members 표)
   3) 비공개 저장소에서 앱 본체(_자동관리/app/app.html)와 기출 현황을 받아 화면에 올림
   4) 본체가 쓰는 window.claude.use("db"|"user") 를 Supabase 로 이어 줌 (Claude 아티팩트와 같은 코드가 그대로 돈다) */
(function(){
  const CFG = window.APP_CONFIG;
  const msgEl = document.getElementById('bootmsg');
  // 모든 앱의 화면 배포 번호(한국 시간 YYMMDDHHmm). 자료별 갱신 시각과 분리한다.
  const RELEASE = '2701022226';
  const pageVersion = document.createElement('span');
  pageVersion.id = 'pageVersion';
  pageVersion.textContent = '앱 ver. ' + RELEASE.slice(2);
  pageVersion.title = RELEASE.replace(/^(..)(..)(..)(..)(..)$/, '20$1-$2-$3 $4:$5 KST');
  msgEl?.after(pageVersion);
  const h = s => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const show = html => { if (msgEl) msgEl.innerHTML = html; };
  const busy = t => show(`<div class="spin" aria-hidden="true"></div><p>${h(t)}</p>`);

  /* 기능별 앱: knu1/<path>/index.html 이 window.APP_PATH 를 정해 두면 그 앱(apps.js)의 화면만 연다. 없으면 전체 허브 */
  const APPS = window.KNU1_APPS || [];
  const ME = window.APP_PATH ? (APPS.find(a => a.path === window.APP_PATH) || null) : null;
  const BASE = window.APP_PATH ? '../'.repeat(window.APP_PATH.split('/').length) : '';
  const HUB_URL = new URL(BASE || './', location.href).href;           // 로그인은 늘 허브 주소로 돌아온 뒤 원래 앱으로
  const appUrl = a => new URL(a.path + '/', HUB_URL).href;
  const APP_NAME = ME ? ME.name : '본과 1학년';
  const NEED_IDX = !ME || ME.views.some(v => v === 'gichul' || v === 'knuts');   // 기출 현황은 쓰는 앱만 받음
  const QUIZ = !!ME && ME.views.includes('quiz');      // 기출 풀이 앱: 본체 대신 _자동관리/quiz/app.html 을 연다

  if ('serviceWorker' in navigator) navigator.serviceWorker.register(BASE + 'sw.js?v=' + RELEASE, { scope: HUB_URL }).catch(() => {});

  if (!window.supabase || !CFG || /YOUR-/.test(CFG.supabaseUrl)) {
    show(`<p class="err">앱 설정이 아직 안 됐습니다.</p><p><code>config.js</code> 에 Supabase 주소와 키를 넣어 주세요.</p>`);
    return;
  }
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
  const TOKEN_KEY = 'knu1.gh_token';
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
    del: k => { try { localStorage.removeItem(k); } catch (e) {} },
  };
  sb.auth.onAuthStateChange((ev, session) => {
    if (session && session.provider_token) store.set(TOKEN_KEY, session.provider_token);
  });

  /* ── GitHub API ── */
  let GH_TOKEN = null;
  async function gh(path, opts = {}) {
    const res = await fetch('https://api.github.com/' + path, {
      method: opts.method || 'GET',
      headers: Object.assign({
        'Authorization': 'Bearer ' + GH_TOKEN,
        'Accept': opts.accept || 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      }, opts.body ? { 'Content-Type': 'application/json' } : {}),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      cache: opts.cache || 'default',
    });
    if (!res.ok) {
      const e = new Error('GitHub ' + res.status + ' ' + (await res.text().catch(() => '')).slice(0, 200));
      e.status = res.status; throw e;
    }
    if (opts.as === 'blob') return res.blob();
    if (opts.as === 'text') return res.text();
    return res.status === 204 ? null : res.json();
  }
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  /* ref: 특정 커밋에서 받기(새 버전 확인용 — 브라우저·GitHub 저장본이 옛 것을 줘도 그 커밋 내용 그대로). 없으면 main */
  const rawApi = (path, as = 'text', signal, ref) =>
    gh(`repos/${CFG.repo}/contents/${enc(path)}?ref=${ref || 'main'}`, { accept: 'application/vnd.github.raw+json', as, signal, cache: ref ? 'default' : 'no-cache' });
  async function rawPublic(path, as = 'text', signal, ref) {       // 손님: 공개 저장소에서 바로
    const res = await fetch(`https://raw.githubusercontent.com/${CFG.repo}/${ref || 'main'}/${enc(path)}`, { signal });
    if (!res.ok) { const e = new Error('GitHub ' + res.status); e.status = res.status; throw e; }
    return as === 'blob' ? res.blob() : res.text();
  }
  /* 공유용 앱(apps.js 의 qdata): 원본 저장소 대신 knu1 안 복사본(share/<이름>/data/)만 읽는다 — 원본 저장소 주소를 쓰지 않음.
     복사본은 원본 저장소의 _자동관리/tools/build_share.py 가 만든다 */
  const SHARE = ME && ME.qdata ? new URL(ME.qdata, location.href).href : null;
  async function rawShare(path, as = 'text', signal) {
    const res = await fetch(new URL(path.replace(/^_자동관리\/quiz\//, ''), SHARE), { signal });
    if (!res.ok) { const e = new Error('share ' + res.status); e.status = res.status; throw e; }
    return as === 'blob' ? res.blob() : res.text();
  }
  let raw = SHARE ? rawShare : rawApi;
  const APP_DIR = '_자동관리/app/';   // 저장소에서 앱 본체가 있는 폴더

  /* ── 저장 공간: 아티팩트의 db 를 흉내 낸 Supabase 연결 ── */
  let LOGIN = '', ROLE = '';
  const PRIVATE = new Set(['memos', 'quiz']);   // 사람마다 따로 (시간표 날짜별 메모, 기출 풀이 기록)
  function makeDB(guest) {
    const scope = c => PRIVATE.has(c) ? LOGIN : '';
    const subs = {};
    const mapErr = e => {
      const x = new Error(e.message || String(e));
      x.code = (e.code === '42501' || /row-level security|permission/i.test(e.message || '')) ? 'invalid_argument' : (e.code || 'unknown');
      return x;
    };
    async function load(c) {
      const { data, error } = await sb.from('docs').select('id,data').eq('collection', c).eq('scope', scope(c));
      if (error) throw mapErr(error);
      return data || [];
    }
    async function emit(c) {
      const list = subs[c]; if (!list || !list.length) return;
      try {
        const rows = await load(c);
        const snap = { size: rows.length, docs: rows.map(r => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)) })) };
        list.forEach(s => { try { s.cb(snap); } catch (e) { console.error(e); } });
      } catch (e) { list.forEach(s => s.err && s.err(e)); }
    }
    async function upsert(c, id, data) {
      const { error } = await sb.from('docs').upsert({ collection: c, scope: scope(c), id, data, updated_by: LOGIN, updated_at: new Date().toISOString() });
      if (error) throw mapErr(error);
      emit(c);
    }
    async function del(c, id) {
      const { error } = await sb.from('docs').delete().eq('collection', c).eq('scope', scope(c)).eq('id', id);
      if (error) throw mapErr(error);
      emit(c);
    }
    function collection(c) {
      if (ACCT_ME && c === 'quiz') return acctCollection();   // 공유용 계정(qacct): 풀이 기록은 이름+비밀번호 계정에
      if (guest && PRIVATE.has(c)) {             // 손님: 메모는 이 기기에만
        const no = () => Promise.reject(Object.assign(new Error('guest'), { code: 'not_granted' }));
        return { onSnapshot(cb, err) { setTimeout(() => err && err(new Error('guest')), 0); return () => {}; },
                 doc() { return { set: no, update: no, delete: no, get: no }; }, add: no };
      }
      return {
        onSnapshot(cb, err) {
          const s = { cb, err }; (subs[c] = subs[c] || []).push(s);
          load(c).then(rows => cb({ size: rows.length, docs: rows.map(r => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)) })) }))
                 .catch(e => err && err(e));
          return () => { subs[c] = (subs[c] || []).filter(x => x !== s); };
        },
        doc(id) {
          return {
            set: v => upsert(c, id, v),
            update: async v => {
              const { data } = await sb.from('docs').select('data').eq('collection', c).eq('scope', scope(c)).eq('id', id).maybeSingle();
              return upsert(c, id, Object.assign({}, data && data.data, v));
            },
            delete: () => del(c, id),
            get: async () => {
              const { data, error } = await sb.from('docs').select('data').eq('collection', c).eq('scope', scope(c)).eq('id', id).maybeSingle();
              if (error) throw mapErr(error);
              return { id, exists: !!data, data: () => data && data.data };
            },
          };
        },
        add: async v => {
          const id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, '').slice(0, 20);
          await upsert(c, id, v); return { id };
        },
      };
    }
    const refreshAll = () => { if (!document.hidden) Object.keys(subs).forEach(emit); };
    setInterval(refreshAll, 60000);
    document.addEventListener('visibilitychange', refreshAll);
    return { collection, doc: p => { const i = p.indexOf('/'); return collection(p.slice(0, i)).doc(p.slice(i + 1)); } };
  }

  /* ── 둘러보기 비밀번호 ── 관리자가 「앱 링크」 창에서 정한다. Supabase docs(settings/guest…)에 salt 와 해시만 둔다(비밀번호 자체는 어디에도 없음).
     공통 비밀번호는 id 'guest', 앱마다 따로 정한 것은 id 'guest@<앱 path>'(예: guest@2/quiz). 따로 정한 앱은 그것을, 아니면 공통을 묻는다.
     로그인 없이 들어오려면 이 비밀번호가 필요하고, 비밀번호가 바뀌면 전에 들어왔던 기기도 다시 물어본다.
     화면을 가리는 장치다: 저장소가 공개인 동안은 GitHub 에서 파일을 직접 여는 것까지 막지는 못한다.
     허브(knu1/, knu1/1/, knu1/2/)에 같이 보이는 화면은 그 허브의 비밀번호를 따른다. */
  const LOCK_ID = ME ? 'guest@' + ME.path : null;          // 이 앱만의 비밀번호 칸 (전체 허브는 공통만)
  const LOCK_KEY = 'knu1.lock' + (ME ? '@' + ME.path : '');
  const GKEY = 'knu1.guest' + (ME ? '@' + ME.path : '');   // 이 앱에 둘러보기로 들어왔음(비밀번호 해시 또는 '1')
  const GALL = 'knu1.guest';                               // 공통 비밀번호로 들어왔음 — 공통을 쓰는 다른 앱도 다시 묻지 않음
  const clearGuest = () => { store.del(GKEY); store.del(GALL); };
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  async function pwHash(pw, salt, iter) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: iter }, key, 256));
  }
  async function allLocks() {                    // { 'guest': {salt,hash,iter}, 'guest@2/quiz': {...}, … }
    const q = sb.from('docs').select('id,data').eq('collection', 'settings').eq('scope', '').like('id', 'guest%');
    const { data, error } = await withTimeout(q, 6000);
    if (error) throw error;
    const out = {};
    for (const r of data || []) { const d = r.data; if (d && d.hash && d.salt && (r.id === 'guest' || r.id.startsWith('guest@'))) out[r.id] = { salt: d.salt, hash: d.hash, iter: d.iter || 150000 }; }
    return out;
  }
  let lockMemo;
  async function guestLock(force) {              // 이 앱에서 물어볼 비밀번호 {salt, hash, iter, own} 또는 null(없음)
    if (lockMemo !== undefined && !force) return lockMemo;
    try {
      const L = await allLocks();
      lockMemo = LOCK_ID && L[LOCK_ID] ? Object.assign(L[LOCK_ID], { own: true }) : (ME && ME.open ? null : L.guest || null);   // 공유용(open) 앱은 공통 비밀번호를 안 따름
      if (lockMemo) store.set(LOCK_KEY, JSON.stringify(lockMemo)); else store.del(LOCK_KEY);
    } catch (e) {
      try { lockMemo = JSON.parse(store.get(LOCK_KEY) || 'null'); } catch (x) { lockMemo = null; }   // 연결이 안 되면 지난번에 본 것으로
    }
    return lockMemo;
  }
  async function setGuestLock(pw, id = 'guest') {  // 관리자: 정하기(pw) · 없애기(빈 값). id: 'guest'(공통) 또는 'guest@<앱>'
    if (!pw) {
      const { error } = await sb.from('docs').delete().eq('collection', 'settings').eq('scope', '').eq('id', id);
      if (error) throw error;
    } else {
      const salt = hex(crypto.getRandomValues(new Uint8Array(16))), iter = 150000;
      const data = { salt, iter, hash: await pwHash(pw, salt, iter) };
      const { error } = await sb.from('docs').upsert({ collection: 'settings', scope: '', id, data, updated_by: LOGIN, updated_at: new Date().toISOString() });
      if (error) throw error;
    }
    return guestLock(true);
  }
  /* 공유용(open) 앱: 들어올 때 이름(한글 2~4자)을 받아 관리자가 「앱 링크」에서 누가 쓰는지 본다(Supabase visits 표, 5_visits.sql).
     들어올 때마다 log_visit 로 확인: 차단된 이름(visit_blocks, 6_visit_blocks.sql)은 못 들어옴. 차단은 이름으로만(기기 X), hidden 은 목록에서만 숨김. 30분 안에 다시 연 것은 서버가 한 번으로 셈 */
  const ASK_NAME = !!(ME && ME.open);
  const NAME_KEY = 'knu1.name', DEV_KEY = 'knu1.device';
  const NAME_RE = /^[가-힣]{2,4}$/;
  const goodName = n => NAME_RE.test(String(n || '').trim());
  async function logVisit() {                       // → 'ok' | 'bad_name' | 'blocked' (연결이 안 되면 'ok')
    const name = (store.get(NAME_KEY) || '').trim(); if (!ASK_NAME) return 'ok';
    if (!goodName(name)) return 'bad_name';
    let dev = store.get(DEV_KEY);
    if (!dev) { dev = hex(crypto.getRandomValues(new Uint8Array(12))); store.set(DEV_KEY, dev); }
    try { const { data, error } = await withTimeout(sb.rpc('log_visit', { p_app: ME.path, p_device: dev, p_name: name }), 6000); return !error && data ? data : 'ok'; }
    catch (e) { return 'ok'; }
  }
  function blockedScreen() {
    show(`<p>이 링크로는 들어올 수 없습니다.</p><p style="margin-top:12px;font-size:13px">링크를 공유한 사람에게 물어봐 주세요.</p>`);
  }
  async function enterGuest() {
    if (ASK_NAME) {
      busy('확인하는 중…');
      const r = await logVisit();
      if (r === 'blocked') return blockedScreen();
      if (r === 'bad_name') { store.del(NAME_KEY); return loginScreen('이름을 한글로 다시 적어 주세요.', null); }
    }
    return enter({ guest: true });
  }
  async function guestStart() {                   // 「둘러보기」를 눌렀을 때: 비밀번호가 있으면 물어보고, 없으면 바로
    busy('여는 중…');
    const lock = await guestLock();
    const named = !ASK_NAME || goodName(store.get(NAME_KEY));
    if (!lock) { store.set(GKEY, '1'); if (!store.get(GALL)) store.set(GALL, '1'); return named ? enterGuest() : loginScreen(null, null); }
    if ((store.get(GKEY) === lock.hash || (!lock.own && store.get(GALL) === lock.hash)) && named) return enterGuest();
    store.del(GKEY);
    loginScreen(null, lock);
  }

  /* ── 공유용 계정 (apps.js 의 qacct) ── 이름 + 내 비밀번호로 들어오면 어느 기기에서든 풀이 기록이 이어진다.
     Supabase share_* 함수(7_share_accounts.sql). 처음 적은 이름이면 그 비밀번호로 계정이 생김. 링크 비밀번호(🔒)를 정했으면 그것도 물음 */
  const ACCT = !!(ME && ME.qacct);
  const ACCT_KEY = 'knu1.acct@' + (ME ? ME.path : '');
  /* qid: true 인 앱은 이름(한글) 대신 ID(영어 소문자·숫자·_ 3~16자) + PW(영어·숫자·기호). ID 는 앱마다 따로 저장(knu1.id@경로) */
  const QID = !!(ME && ME.qid);
  const ID_KEY = 'knu1.id@' + (ME ? ME.path : '');
  const ID_RE = /^[a-z0-9_]{3,16}$/, goodId = n => ID_RE.test(String(n || ''));
  const acctNm = () => store.get(QID ? ID_KEY : NAME_KEY);
  const acctNmSet = v => store.set(QID ? ID_KEY : NAME_KEY, v);
  const acctNmOk = n => QID ? goodId(n) : goodName(n);
  let ACCT_ME = null;                                   // { name, token }
  const devId = () => { let dev = store.get(DEV_KEY); if (!dev) { dev = hex(crypto.getRandomValues(new Uint8Array(12))); store.set(DEV_KEY, dev); } return dev; };
  function acctLost() {
    store.del(ACCT_KEY);
    toast('로그인이 풀렸어요. 다시 로그인해 주세요', '로그인', () => location.replace(location.pathname));
  }
  function acctCollection() {
    const call = async (fn, args) => {
      const { data, error } = await sb.rpc(fn, Object.assign({ p_token: ACCT_ME.token }, args));
      if (error) {
        const x = new Error(error.message || 'error');
        x.code = /quota/.test(error.message || '') ? 'quota_exceeded' : /not_signed_in/.test(error.message || '') ? 'not_granted' : 'unknown';
        if (x.code === 'not_granted') acctLost();
        throw x;
      }
      return data;
    };
    const no = () => Promise.reject(Object.assign(new Error('acct'), { code: 'not_granted' }));
    return {
      onSnapshot(cb, err) { setTimeout(() => err && err(new Error('acct')), 0); return () => {}; },
      doc: id => ({
        get: async () => { const d = await call('share_get', { p_key: id }); return { id, exists: !!(d && d.exists), data: () => d && d.v }; },
        set: v => call('share_set', { p_key: id, p_val: v }),
        update: async v => { const d = await call('share_get', { p_key: id }); return call('share_set', { p_key: id, p_val: Object.assign({}, d && d.v, v) }); },
        delete: () => call('share_set', { p_key: id, p_val: null }),
      }),
      add: no,
    };
  }
  async function acctOut() {
    const t = ACCT_ME && ACCT_ME.token;
    store.del(ACCT_KEY);
    if (t) await withTimeout(sb.rpc('share_logout', { p_token: t }), 5000).catch(() => {});
    location.replace(location.pathname);
  }
  const lockOpen = lock => !lock || store.get(GKEY) === lock.hash || (!lock.own && store.get(GALL) === lock.hash);
  async function acctStart() {
    busy('여는 중…');
    const tok = store.get(ACCT_KEY);
    let lock = null; try { lock = await guestLock(); } catch (e) { lock = null; }
    if (tok && !lockOpen(lock)) return acctScreen(null, lock);   // 링크 비밀번호가 새로 생기거나 바뀌면 다시 묻는다
    if (tok) {
      try {
        const { data, error } = await withTimeout(sb.rpc('share_whoami', { p_token: tok, p_device: devId() }), 8000);
        if (!error && data && data.status === 'ok') { ACCT_ME = { name: data.name, token: tok }; acctNmSet(data.name); return enter({ guest: true }); }
        if (!error) store.del(ACCT_KEY);                 // 오래됐거나 막힌 이름, 관리자가 비밀번호를 초기화함
      } catch (e) {                                      // 연결이 안 되면 지난번 이름으로 열고(이 기기 기록), 동기화는 다음에
        const nm = acctNm();
        if (acctNmOk(nm)) { ACCT_ME = { name: nm, token: tok }; return enter({ guest: true }); }
      }
    }
    acctScreen(null, lock);
  }
  /* 로그인 화면 색 고르기 — 기출 풀이 앱 「색상」과 같은 값(knu1.quiz.color: 강조 색 c + 화면 m)을 미리 정한다 */
  const QUIZ_PAPER = ['clay', '노을', '#855747', '#dcae97', '#ece2da', '#443832'];
  const QCOLS = [QUIZ_PAPER, ['em', '에메랄드', '#0a9e72', '#38d9a9'], ['tl', '청록', '#0b7285', '#3bc9db'], ['vl', '보라', '#6741d9', '#b197fc'], ['or', '주황', '#d9480f', '#ffa94d'], ['gr', '먹색', '#495057', '#ced4da']];
  const colGet = () => { try { return Object.assign({ c: QUIZ_PAPER[0], m: 'auto' }, JSON.parse(localStorage.getItem('knu1.quiz.color') || '{}')); } catch (e) { return { c: QUIZ_PAPER[0], m: 'auto' }; } };
  function colApply(v) {
    const c = QCOLS.find(x => x[0] === v.c) || QCOLS[0], r = document.documentElement;
    const dark = v.m === 'dark' || (v.m !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    r.style.colorScheme = v.m === 'light' || v.m === 'dark' ? v.m : '';
    const P = dark ? { paper: '#272725', sheet: '#292523', ink: '#e0dcd3', muted: '#bfbab1', rule: '#484742' } : { paper: '#f3f1eb', sheet: '#f3f1eb', ink: '#393835', muted: '#615e58', rule: '#dddad1' };
    for (const k in P) r.style.setProperty('--' + k, P[k]);
    let st = document.getElementById('qcol-login'); if (!st) { st = document.createElement('style'); st.id = 'qcol-login'; document.head.appendChild(st); }
    const a = dark ? c[3] : c[2];
    st.textContent = `#f-ac .btn{background:${a};border-color:${a};color:${dark ? '#0b1220' : '#fff'}}`;
  }
  const colorPick = () => `<label style="${LABEL}">색 고르기 <span style="font-size:12px">(나중에 앱 위 「색상」에서 바꿀 수 있어요)</span></label>
        <div id="cpick" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;justify-content:space-between;margin:0 0 10px">${QCOLS.map(c => `<button type="button" data-c="${c[0]}" aria-label="${c[1]}" style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;border:0;background:none;padding:2px;font:inherit;font-size:12px;color:var(--muted);cursor:pointer"><i style="width:32px;height:32px;border-radius:50%;background:light-dark(${c[2]},${c[3]})"></i>${c[1]}</button>`).join('')}</div>
        <div id="cmode2" style="display:flex;gap:6px;margin:0 0 14px">${[['auto', '기기 설정'], ['light', '밝게'], ['dark', '어둡게']].map(m => `<button type="button" data-m="${m[0]}" style="flex:1;font:inherit;font-size:13px;font-weight:600;min-height:38px;border-radius:10px;border:1px solid var(--rule);background:transparent;color:var(--ink);cursor:pointer">${m[1]}</button>`).join('')}</div>`;
  function bindColorPick() {
    const cp = document.getElementById('cpick'), cm = document.getElementById('cmode2'); if (!cp) return;
    const paint = () => { const v = colGet(); colApply(v);
      cp.querySelectorAll('[data-c]').forEach(b => { const on = b.dataset.c === v.c; b.setAttribute('aria-pressed', on); b.style.color = on ? 'var(--ink)' : 'var(--muted)'; b.style.fontWeight = on ? '700' : '500';
        b.firstChild.style.boxShadow = on ? '0 0 0 2px var(--paper),0 0 0 4px var(--ink)' : 'none'; });
      cm.querySelectorAll('[data-m]').forEach(b => { const on = b.dataset.m === v.m; b.setAttribute('aria-pressed', on); b.style.borderColor = on ? 'var(--ink)' : 'var(--rule)'; }); };
    const set = (k, x) => { const v = colGet(); v[k] = x; try { localStorage.setItem('knu1.quiz.color', JSON.stringify(v)); } catch (e) {} paint(); };
    cp.onclick = e => { const b = e.target.closest('[data-c]'); if (b) set('c', b.dataset.c); };
    cm.onclick = e => { const b = e.target.closest('[data-m]'); if (b) set('m', b.dataset.m); };
    paint();
  }
  async function acctScreen(note, lock) {
    const needLock = !lockOpen(lock);
    show(`<p>${note || h(ME.desc)}</p>
      <form id="f-ac" style="margin:0 0 10px">${QID ? `<label for="i-id" style="${LABEL}">ID (영어 소문자·숫자 3~16자)</label>
        <input id="i-id" type="text" inputmode="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" required maxlength="16" value="${h(goodId(store.get(ID_KEY)) ? store.get(ID_KEY) : '')}" style="${FIELD}">
        <p class="err" id="e-name" role="alert" style="margin:-4px 0 10px;font-size:14px" hidden>ID는 영어 소문자·숫자·_ 로 3~16자로 적어 주세요.</p>` : nameField()}
        <label for="i-mypw" style="${LABEL}">${QID ? 'PW (영어·숫자·기호 4자 이상)' : '내 비밀번호 (4자 이상)'}</label>
        <input id="i-mypw" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required minlength="4" maxlength="64" style="${FIELD}">
        ${QID ? colorPick() : ''}
        ${needLock ? `<label for="i-pw" style="${LABEL}">링크 비밀번호</label>
        <input id="i-pw" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required style="${FIELD}">` : ''}
        <p class="err" id="e-ac" role="alert" style="margin:0 0 10px;font-size:14px" hidden></p>
        <button class="btn" id="b-ac" type="submit">들어가기</button>
      </form>
      ${QID ? `<p style="margin-top:12px;font-size:13px">처음이면 적은 ID와 PW로 계정이 만들어져요. 휴대폰·아이패드·노트북 어디서든 같은 ID와 PW로 들어오면 풀이 기록·스크랩·메모가 이어집니다.</p>
      <p style="margin-top:6px;font-size:13px">PW를 잊으면 링크를 공유한 사람에게 초기화를 부탁해 주세요.</p>` : `<p style="margin-top:12px;font-size:13px">처음이면 적은 이름과 비밀번호로 계정이 만들어져요. 휴대폰·아이패드·노트북 어디서든 같은 이름과 비밀번호로 들어오면 풀이 기록·스크랩·메모가 이어집니다.</p>
      <p style="margin-top:6px;font-size:13px">적은 이름은 이 링크를 공유한 사람만 볼 수 있어요. 비밀번호를 잊으면 링크를 공유한 사람에게 초기화를 부탁해 주세요.</p>`}`);
    if (QID) bindColorPick();
    const f = document.getElementById('f-ac'), my = document.getElementById('i-mypw'), lp = document.getElementById('i-pw'),
      er = document.getElementById('e-ac'), bt = document.getElementById('b-ac');
    const nm = document.getElementById('i-name'); if (nm) nm.setAttribute('autocomplete', 'username');
    const idEl = document.getElementById('i-id');
    if (QID) {                                         // 영어만: 한글 등은 적는 즉시 지움, ID 는 소문자로
      idEl.addEventListener('input', () => { const v = idEl.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); if (v !== idEl.value) idEl.value = v; });
      my.addEventListener('input', () => { const v = my.value.replace(/[^!-~]/g, ''); if (v !== my.value) { my.value = v; er.hidden = false; er.textContent = 'PW는 영어·숫자·기호만 쓸 수 있어요.'; } });
    }
    const fail = (t, el) => { bt.disabled = false; bt.textContent = '들어가기'; er.hidden = false; er.textContent = t; if (el) { el.value = ''; el.focus(); } };
    let tries = 0;
    f.onsubmit = async e => {
      e.preventDefault();
      if (QID) { const ok = goodId(idEl.value); document.getElementById('e-name').hidden = ok; if (!ok) { idEl.focus(); return; } }
      else if (!nameOk()) return;
      if (my.value.length < 4) return fail(QID ? 'PW는 4자 이상으로 적어 주세요.' : '비밀번호는 4자 이상으로 적어 주세요.', my);
      if (QID && !/^[!-~]+$/.test(my.value)) return fail('PW는 영어·숫자·기호만 쓸 수 있어요.', my);
      bt.disabled = true; bt.textContent = '확인 중…'; er.hidden = true;
      if (needLock) {
        let ok = false; try { ok = (await pwHash(lp.value, lock.salt, lock.iter)) === lock.hash; } catch (x) { ok = false; }
        if (!ok) { tries++; await new Promise(r => setTimeout(r, Math.min(4000, 400 * tries))); return fail('링크 비밀번호가 맞지 않습니다.', lp); }
        store.set(GKEY, lock.hash);
      }
      if (QID) store.set(ID_KEY, idEl.value); else saveName();
      let r;
      try {
        const { data, error } = await withTimeout(sb.rpc('share_login', { p_app: ME.path, p_name: acctNm(), p_pw: my.value, p_device: devId() }), 12000);
        if (error) return fail(/function|schema cache|not find/i.test(error.message || '') ? '로그인을 준비하고 있어요. 잠시 뒤 다시 열어 주세요.' : '들어가지 못했어요: ' + error.message);
        r = data || {};
      } catch (x) { return fail('인터넷 연결을 확인해 주세요.'); }
      if (r.status === 'ok') { store.set(ACCT_KEY, r.token); ACCT_ME = { name: r.name, token: r.token }; acctNmSet(r.name); return enter({ guest: true }); }
      if (r.status === 'blocked') return QID ? fail('쓸 수 없는 ID예요. 다른 ID를 적어 주세요.', idEl) : blockedScreen();
      if (r.status === 'bad_name') { const en = document.getElementById('e-name'); if (en) en.hidden = false; return fail(QID ? 'ID는 영어 소문자·숫자·_ 로 3~16자로 적어 주세요.' : '이름은 한글 2~4자로만 적어 주세요.'); }
      if (r.status === 'bad_pw') return fail(QID ? 'PW는 영어·숫자·기호 4~64자로 적어 주세요.' : '비밀번호는 4~64자로 적어 주세요.', my);
      if (r.status === 'locked') return fail(QID ? 'PW를 여러 번 틀려서 10분 동안 이 ID로 들어올 수 없어요.' : '비밀번호를 여러 번 틀려서 10분 동안 이 이름으로 들어올 수 없어요.', my);
      if (r.status === 'wrong_pw') { tries++; await new Promise(res => setTimeout(res, Math.min(4000, 400 * tries)));
        return fail(QID ? '이미 있는 ID이고 PW가 맞지 않습니다. 처음 들어오는 거라면 다른 사람이 이 ID를 쓰고 있어요. 다른 ID를 골라 주세요.' : '이미 있는 이름이고 비밀번호가 맞지 않습니다. 처음 들어오는 거라면 다른 사람이 이 이름을 쓰고 있을 수 있어요.', my); }
      fail('들어가지 못했어요. 다시 시도해 주세요.');
    };
  }

  /* ── 화면 ── */
  async function login() {
    busy('GitHub 로 이동하는 중…');
    if (ME) store.set('knu1.return', location.origin + location.pathname); else store.del('knu1.return');
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'github',
      options: { scopes: 'repo read:user', redirectTo: HUB_URL },
    });
    if (error) show(`<p class="err">로그인을 시작하지 못했습니다: ${h(error.message)}</p>`);
  }
  async function signOut() {
    await sb.auth.signOut().catch(() => {});
    store.del(TOKEN_KEY);
    location.replace(location.pathname);
  }
  const GH_ICON = '<svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
  const FIELD = 'font:inherit;font-size:16px;width:100%;min-height:52px;box-sizing:border-box;padding:0 14px;border-radius:6px;border:1px solid var(--rule);background:var(--sheet);color:var(--ink);margin:0 0 16px';
  const LABEL = 'display:block;text-align:left;font-size:13px;color:var(--muted);margin:0 0 6px';
  const nameField = () => ASK_NAME ? `<label for="i-name" style="${LABEL}">이름 (실명, 한글)</label>
          <input id="i-name" type="text" maxlength="10" autocomplete="name" spellcheck="false" required value="${h(goodName(store.get(NAME_KEY)) ? store.get(NAME_KEY) : '')}" placeholder="예: 홍길동" style="${FIELD}">
          <p class="err" id="e-name" role="alert" style="margin:-4px 0 10px;font-size:14px" hidden>이름은 한글 2~4자로만 적어 주세요. 닉네임·영어·띄어쓰기는 안 됩니다.</p>` : '';
  const saveName = () => { const el = document.getElementById('i-name'); if (el) store.set(NAME_KEY, el.value.trim()); };
  const nameOk = () => { const el = document.getElementById('i-name'), er = document.getElementById('e-name'); if (!el) return true;
    const ok = goodName(el.value); if (er) er.hidden = ok; if (!ok) el.focus(); return ok; };
  async function loginScreen(note, lock) {
    if (lock === undefined) { busy('여는 중…'); lock = await guestLock(); }
    const intro = note ? `<p>${note}</p>` : ME ? `<p>${h(ME.desc)}</p>` : '';
    if (ASK_NAME && !lock) {                     // 비밀번호 없는 공유 앱: 이름만 받고 들어감
      show(`${intro}
        <form id="f-nm" autocomplete="off" style="margin:0 0 10px">${nameField()}
          <button class="btn" type="submit">들어가기</button>
        </form>
        <p style="margin-top:12px;font-size:13px">적은 이름은 이 링크를 공유한 사람만 볼 수 있습니다.</p>`);
      document.getElementById('f-nm').onsubmit = e => { e.preventDefault(); if (!nameOk()) return; saveName(); enterGuest(); };
      return;
    }
    if (lock) {
      show(`${intro}
        <form id="f-pw" autocomplete="off">${nameField()}
          <label for="i-pw">공유 비밀번호</label>
          <div class="passbox">
            <input id="i-pw" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required
              aria-describedby="e-pw">
            <button type="button" id="show-pass" aria-label="비밀번호 표시" aria-pressed="false">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12q10-15 20 0-10 15-20 0z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3l18 18"/></svg>
            </button>
          </div>
          <p class="err" id="e-pw" role="alert" hidden></p>
          <button class="btn" id="b-pw" type="submit">들어가기</button>
        </form>
        ${ASK_NAME ? '<p class="hint">적은 이름은 이 링크를 공유한 사람만 볼 수 있습니다.</p>' :
        `<div class="entry-links">
           <button id="b-login" type="button">${GH_ICON}GitHub로 로그인</button>
           <details class="permissions">
             <summary>이용 안내</summary>
             <div>
               <p>공유 비밀번호로 자료를 열람하고 PDF를 내려받을 수 있습니다.</p>
               <p>초대 회원은 GitHub로 로그인하면 수업 후기를 쓰고 필기본을 올리거나 학습자료를 만들 수 있습니다.</p>
             </div>
           </details>
         </div>`}`);
      const f = document.getElementById('f-pw'), inp = document.getElementById('i-pw'), er = document.getElementById('e-pw'), bt = document.getElementById('b-pw');
      const eye = document.getElementById('show-pass');
      eye.onclick = () => {
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        eye.setAttribute('aria-pressed', String(show));
      };
      let tries = 0;
      f.onsubmit = async e => {
        e.preventDefault();
        if (!inp.value || (ASK_NAME && !nameOk())) return;
        bt.disabled = true; bt.textContent = '확인 중…'; er.hidden = true;
        let ok = false;
        try { ok = (await pwHash(inp.value, lock.salt, lock.iter)) === lock.hash; } catch (x) { ok = false; }
        if (ok) { store.set(GKEY, lock.hash); if (!lock.own) store.set(GALL, lock.hash); saveName(); return enterGuest(); }
        tries++;
        await new Promise(r => setTimeout(r, Math.min(4000, 400 * tries)));        // 틀릴수록 조금씩 기다리게
        bt.disabled = false; bt.textContent = '들어가기'; er.hidden = false; er.textContent = '비밀번호가 맞지 않습니다.';
        inp.value = ''; inp.focus();
      };
      const bl = document.getElementById('b-login'); if (bl) bl.onclick = () => { clearGuest(); login(); };
      return;
    }
    show(`${intro}
      <button class="btn" id="b-login" type="button">${GH_ICON}GitHub로 로그인</button>
      <button class="btn ghost" id="b-guest" type="button">로그인 없이 둘러보기</button>
      <p style="margin-top:16px;font-size:13px">둘러보기는 보기와 PDF 내려받기만 됩니다. 후기 쓰기·필기본 올리기·학습자료 만들기는 초대받은 회원이 GitHub로 로그인해야 합니다(저장소 권한을 요청합니다).</p>`);
    document.getElementById('b-login').onclick = () => { clearGuest(); login(); };
    document.getElementById('b-guest').onclick = guestStart;
  }

  function inject(html) {
    // 로컬에 저장된 본체도 iframe과 새 창에 같은 버전의 압축 페이지를 사용한다.
    if (!QUIZ) html = html.replaceAll("TOOL_HOST+'/pdf-compress/'",
      "TOOL_HOST+'/pdf-compress/index.html?v=" + RELEASE + "'");
    const doc = new DOMParser().parseFromString(html, 'text/html');
    document.getElementById('boot').remove();
    document.title = APP_NAME;
    for (const n of [...doc.head.childNodes]) {
      if (n.nodeName === 'STYLE' || n.nodeName === 'LINK') document.head.appendChild(document.importNode(n, true));
    }
    for (const n of [...doc.body.childNodes]) {
      if (n.nodeName === 'SCRIPT') {
        const s = document.createElement('script'); s.textContent = n.textContent;
        document.body.appendChild(s);                      // 차례대로 바로 실행됨
      } else if (n.nodeName === 'TITLE' || (n.nodeName === 'META' && /^claude:/.test(n.getAttribute('name') || ''))) {
        /* 건너뜀 */
      } else {
        document.body.appendChild(document.importNode(n, true));
      }
    }
  }

  async function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { status: 0 })), ms))]);
  }

  /* ── 저장해 둔 앱 ── 열 때는 저장해 둔 것을 바로 보여 주고, 새 버전은 뒤에서 받아 「새로 고침」으로 알린다 */
  const C = { app: QUIZ ? (SHARE ? 'knu1.quizapp@' + ME.path : 'knu1.quizapp') : 'knu1.app', idx: 'knu1.idx', sha2: QUIZ ? (SHARE ? 'knu1.quizsha2@' + ME.path : 'knu1.quizsha2') : 'knu1.sha2', me: 'knu1.me', checked: QUIZ ? 'knu1.quizchecked' : 'knu1.checked' };
  const readJSON = k => { try { return JSON.parse(store.get(k) || 'null'); } catch (e) { return null; } };

  /* 「새 내용이 있어요」 알림을 × 로 닫아도 나중에 받을 수 있게, 화면 맨 위에 「새로 고침」 버튼을 남긴다 (2026-12-26) */
  function keepReload() {
    if (document.querySelector('.knu1-reload')) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'knu1-reload'; b.textContent = '새로 고침';
    b.title = '새 내용이 있어요. 누르면 최신판으로 다시 엽니다';
    b.style.cssText = 'font:600 12.5px/1.3 "IBM Plex Sans KR","Apple SD Gothic Neo",sans-serif;border:0;border-radius:999px;padding:6px 12px;background:#1C2433;color:#fff;cursor:pointer;white-space:nowrap;z-index:60';
    b.onclick = () => location.reload();
    const top = document.querySelector('header.top'), qv = document.getElementById('qver');
    if (top) { const row = document.createElement('div'); row.style.cssText = 'text-align:right;padding:6px 0'; row.appendChild(b); top.before(row); }   // 앱: 머리 위 한 줄(다른 버튼과 겹치지 않게)
    else if (qv) { qv.style.display = 'none'; b.style.marginRight = '10px'; qv.after(b); }                       // 기출 풀이: 「ver.」 자리
    else { b.style.cssText += ';position:fixed;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 18px)'; document.body.appendChild(b); }
  }

  function toast(text, label, act, onClose) {
    let t = document.querySelector('.knu1-toast');
    if (!t) {
      t = document.createElement('div'); t.className = 'knu1-toast'; t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 18px);z-index:70;display:flex;align-items:center;gap:12px;max-width:calc(100vw - 24px);padding:10px 10px 10px 16px;border-radius:14px;background:#1C2433;color:#fff;font:600 14.5px/1.4 "IBM Plex Sans KR","Apple SD Gothic Neo",sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.25)';
      document.body.appendChild(t);
    }
    t.innerHTML = `<span>${h(text)}</span>`;
    if (label) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.style.cssText = 'font:inherit;border:0;border-radius:10px;padding:8px 14px;background:#7FA0CF;color:#0F1726;cursor:pointer;white-space:nowrap';
      b.onclick = act; t.appendChild(b);
    }
    const x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.textContent = '×';
    x.style.cssText = 'font:inherit;font-size:20px;line-height:1;border:0;background:none;color:#fff;opacity:.7;padding:4px 6px;cursor:pointer';
    x.onclick = () => { t.remove(); if (onClose) onClose(); }; t.appendChild(x);
  }

  async function download(guest, signal, ref) {
    const [html, idx] = await Promise.all([
      raw(QUIZ ? '_자동관리/quiz/app.html' : APP_DIR + 'app.html', 'text', signal, ref),
      NEED_IDX ? raw(APP_DIR + 'gichul_index.json', 'text', signal, ref).then(t => (JSON.parse(t), t)).catch(() => null) : null,
    ]);
    store.set(C.app, html); if (idx) store.set(C.idx, idx);
    return { html, idx: idx || store.get(C.idx), idxFail: NEED_IDX && !idx };
  }

  let refreshing = false;
  /* 뒤에서 새 버전 확인 (로그인: main 커밋만 먼저 물어봐서 같으면 끝).
     2026-12-21 고침: 예전엔 main 커밋은 새것인데 앱 파일은 브라우저·GitHub 저장본(옛 것)을 받아 「같다」로 보고 커밋만 적어 두는 일이 있었다
     → 다음 커밋이 올라올 때까지 새 전사본·기출이 안 보이고 「새로 고침」도 안 떴다. 이제 그 커밋에서 바로 받아 비교한다(옛 것이 섞일 수 없음) */
  async function refresh(guest) {
    if (refreshing) return; refreshing = true;
    try {
      const oldHtml = store.get(C.app), oldIdx = store.get(C.idx);
      let sha = null;
      if (!guest && !SHARE) {
        sha = String(await gh(`repos/${CFG.repo}/commits/main`, { accept: 'application/vnd.github.sha', as: 'text', cache: 'no-store' })).trim();
        if (!/^[0-9a-f]{40}$/.test(sha)) sha = null;
      } else if (guest && !SHARE) {                // 손님: 공개 API(로그인 없이)로 main 커밋 — 막히면(시간당 60번) 예전처럼 통째로 받아 비교
        sha = await fetch(`https://api.github.com/repos/${CFG.repo}/commits/main`, { headers: { Accept: 'application/vnd.github.sha' }, cache: 'no-store' })
          .then(r => r.ok ? r.text() : null).then(t => /^[0-9a-f]{40}$/.test(String(t).trim()) ? String(t).trim() : null).catch(() => null);
      }
      if (sha && sha === store.get(C.sha2)) { store.set(C.checked, String(Date.now())); return; }
      const got = await download(guest, undefined, sha);
      if (sha && !got.idxFail) store.set(C.sha2, sha);     // 기출 현황을 못 받았으면 커밋을 적지 않음(다음에 다시)
      store.set(C.checked, String(Date.now()));
      if (got.html !== oldHtml || (NEED_IDX && got.idx && got.idx !== oldIdx)) toast('새 내용이 있어요', '새로 고침', () => location.reload(), keepReload);
    } catch (e) {
      if (!guest && e.status === 401) toast('GitHub 로그인이 만료됐어요', '다시 로그인', () => { store.del(TOKEN_KEY); store.del(C.me); login(); });
    } finally { refreshing = false; }
  }

  async function member() {                       // 회원인지 확인 → {login, role} 또는 null
    const who = await sb.rpc('my_login');
    const login = (who.data || '').toLowerCase();
    const { data: me, error } = await sb.from('members').select('login,role').eq('login', login).maybeSingle();
    if (error) throw error;
    return me ? { login, role: me.role } : { login, role: null };
  }
  function notMember(login) {
    store.del(C.me);
    show(`<p><b>${h(login || '이 계정')}</b> 은(는) 아직 회원이 아닙니다.</p><p>관리자에게 GitHub 아이디를 알려 주세요. 그동안은 둘러보기로 볼 수 있습니다.</p>
      <button class="btn" id="b-guest" type="button">둘러보기로 계속</button>
      <button class="btn ghost" id="b-out" type="button">다른 계정으로 로그인</button>`);
    document.getElementById('b-guest').onclick = async () => { await sb.auth.signOut().catch(() => {}); store.del(TOKEN_KEY); guestStart(); };
    document.getElementById('b-out').onclick = signOut;
  }

  async function main() {
    const q = new URLSearchParams(location.search);
    if (q.get('error_description')) { loginScreen(`<span class="err">${h(q.get('error_description'))}</span>`); history.replaceState(null, '', location.pathname + location.hash); return; }
    const { data: { session } } = await sb.auth.getSession();
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    if (!session) { store.del(C.me); if (ACCT) return acctStart(); if ((ME && ME.open) || store.get(GKEY) || store.get(GALL)) return guestStart(); loginScreen(); return; }
    if (session.provider_token) store.set(TOKEN_KEY, session.provider_token);
    const back = store.get('knu1.return');               // 기능별 앱에서 로그인했으면 그 앱으로 돌려보냄
    if (back) { store.del('knu1.return'); if (!ME && back !== location.origin + location.pathname) { location.replace(back); return; } }
    GH_TOKEN = store.get(TOKEN_KEY);
    if (!GH_TOKEN) { loginScreen('GitHub 연결을 다시 해 주세요.'); return; }

    const known = readJSON(C.me);
    if (known && known.role && store.get(C.app)) {
      // 빠른 길: 지난번 회원 정보로 바로 열고, 회원 확인은 뒤에서
      LOGIN = known.login; ROLE = known.role; clearGuest();
      enter({ guest: false });
      member().then(m => {
        if (!m.role) { store.del(C.me); toast('회원 정보가 바뀌었어요', '다시 열기', () => location.reload()); }
        else if (m.role !== known.role || m.login !== known.login) { store.set(C.me, JSON.stringify(m)); toast('권한이 바뀌었어요', '새로 고침', () => location.reload()); }
      }).catch(() => {});
      return;
    }
    busy('계정 확인 중…');
    const fetching = download(false).catch(e => e);      // 회원 확인과 동시에 앱도 받기
    let m;
    try { m = await member(); } catch (e) { show(`<p class="err">계정을 확인하지 못했습니다. 인터넷 연결을 확인해 주세요.</p><button class="btn" type="button" onclick="location.reload()">다시 시도</button>`); return; }
    if (!m.role) { notMember(m.login); return; }
    LOGIN = m.login; ROLE = m.role; store.set(C.me, JSON.stringify(m));
    clearGuest();
    return enter({ guest: false, fetching });
  }

  /* 앱 이름을 머리에, 허브에는 「앱 링크」(각 앱 주소 열기·복사) */
  // 통합 앱과 2학기 허브만 정리한다. 기존 탭은 학기 전환과 자료 링크의 대상이다.
  function studyNav() {
    if (ME && !(ME.hub && ME.sem === 2)) return;
    const tabs = document.getElementById('ptabs');
    const quiz = document.getElementById('ptab-quiz');
    const tools = document.getElementById('ptab-tools');
    if (!tabs || !quiz || !tools) return;
    tabs.classList.add('study-nav');
    quiz.classList.remove('plink');
    tools.before(quiz);
    if (ME && !ME.views.includes('tools')) {
      const pdf = APPS.find(a => a.path === 'pdf');
      if (pdf) {
        const link = document.createElement('button');
        link.type = 'button';
        link.innerHTML = tools.innerHTML;
        link.setAttribute('aria-label', pdf.name);
        link.onclick = () => location.assign(appUrl(pdf));
        tools.after(link);
      }
    }
    const more = document.createElement('button');
    more.type = 'button';
    more.id = 'study-more';
    more.setAttribute('aria-haspopup', 'dialog');
    more.setAttribute('aria-controls', 'study-extra');
    more.setAttribute('aria-expanded', 'false');
    more.innerHTML = '<span class="ti" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></span><span>더보기</span>';
    tabs.append(more);
    const menu = document.createElement('dialog');
    menu.id = 'study-extra';
    menu.setAttribute('aria-label', '더보기');
    document.body.append(menu);
    const extras = ['gichul', 'prof', 'sem1'].map(id => {
      const tab = document.getElementById('ptab-' + id);
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = id === 'gichul' ? '기출·학습자료' : '수업 후기';
      item.onclick = () => {
        menu.close();
        tab.click();
        window.scrollTo(0, 0);
      };
      menu.append(item);
      return {tab, item};
    });
    function sync() {
      let current = '';
      for (const {tab, item} of extras) {
        item.hidden = tab.hidden;
        const selected = !tab.hidden && tab.getAttribute('aria-selected') === 'true';
        item.setAttribute('aria-current', String(selected));
        if (selected) current = item.textContent;
      }
      more.classList.toggle('active', !!current);
      more.setAttribute('aria-label', current ? '더보기, 현재 ' + current : '더보기');
      // 보조 메뉴가 선택된 동안에도 탭 키로 기본 메뉴에 진입할 수 있게 한다.
      const visible = [...tabs.querySelectorAll('[role=tab]')].filter(t => t.offsetWidth);
      if (visible.length && !visible.some(t => t.tabIndex === 0)) visible[0].tabIndex = 0;
    }
    document.addEventListener('knu1:sem', sync);
    sync();
    more.onclick = () => {
      const r = more.getBoundingClientRect();
      menu.style.right = Math.max(12, innerWidth - r.right) + 'px';
      menu.style.top = r.bottom + 5 + 'px';
      menu.style.bottom = Math.max(0, innerHeight - r.top) + 8 + 'px';
      more.setAttribute('aria-expanded', 'true');
      menu.showModal();
    };
    menu.onclose = () => more.setAttribute('aria-expanded', 'false');
    menu.onclick = e => { if (e.target === menu) menu.close(); };
    window.addEventListener('resize', () => { if (menu.open) menu.close(); });
    // 본체의 방향키 탐색에 숨은 탭이 끼지 않도록 한다.
    tabs.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
      const visible = [...tabs.querySelectorAll('button')].filter(t => t.offsetWidth);
      const i = visible.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const next = visible[(i + (e.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length];
      next.focus();
      if (next.matches('[role=tab]')) next.click();
    }, true);
  }

  function initCompression() {
    const panel = document.getElementById('panel-tools');
    if (!panel) return;
    if (ME?.path !== 'pdf') {
      const title = document.createElement('h2');
      title.textContent = 'PDF 압축';
      panel.querySelector('.tl-bar')?.prepend(title);
    }
    // #tools나 /pdf/는 본체의 탭 감시가 시작되기 전에 이미 열려 있다.
    if (!panel.hidden && !panel.querySelector('.tl-frame')) {
      panel.querySelector('.tl-seg [data-t="compress"]')?.click();
    }
    // 격리된 변환 도구도 부모와 함께 스크롤되도록 실제 콘텐츠 높이를 사용한다.
    window.addEventListener('message', event => {
      if (event.origin !== location.origin || event.data?.type !== 'pdfc-size') return;
      const frame = panel.querySelector('#tl-f-compress');
      const height = event.data.height;
      if (frame && frame.contentWindow === event.source && Number.isFinite(height) && height > 0) {
        frame.style.setProperty('--pdf-height', Math.min(50000, Math.ceil(height)) + 'px');
      }
    });
  }

  function decorate() {
    if (!QUIZ) initCompression();
    const palette = window.QCOL;
    if (QUIZ && Array.isArray(palette?.list) && typeof palette.apply === 'function') {
      if (!palette.list.some(([id]) => id === QUIZ_PAPER[0])) palette.list.unshift(QUIZ_PAPER);
      palette.get = colGet;
      palette.apply(colGet());
    }
    // 기존 본체가 과목을 바꿀 때마다 쓰는 버전 표시는 자료용으로만 남긴다.
    const legacy = document.getElementById(QUIZ ? 'qver' : 'appVer');
    if (legacy) legacy.style.display = 'none';
    const container = document.querySelector(QUIZ ? '#home main.wrap' : 'header.top')?.closest('.wrap');
    (container || document.body).appendChild(pageVersion);
    const hdr = document.querySelector('header.top'); if (!hdr) return;
    const h1 = hdr.querySelector('h1'), eb = hdr.querySelector('.eyebrow');
    if (ME && h1) h1.textContent = ME.name;
    else if (h1 && h1.textContent.trim() === '본과 1학년') {
      const year = document.createElement('span');
      year.textContent = '1학년';
      h1.replaceChildren('본과 ', year);
    }
    const query = document.getElementById('tt-search');
    const exams = document.getElementById('g-q');
    if (query || exams) {
      const narrow = matchMedia('(max-width:640px)');
      const examHint = exams?.placeholder;
      const hint = () => {
        if (query) query.placeholder = narrow.matches ? '수업 검색' : '과목, 교수님, 필야, 날짜 검색';
        if (exams) exams.placeholder = narrow.matches ? '수업 번호 또는 강의명 검색' : examHint;
      };
      hint();
      narrow.addEventListener?.('change', hint);
    }
    const mic = document.querySelector('#ptab-knuts svg');
    if (mic) mic.innerHTML = '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-3 0h6"/>';
    const pdfLabel = document.querySelector('#ptab-tools .ts');
    if (pdfLabel) {
      const compact = matchMedia('(max-width:380px)');
      const label = () => { pdfLabel.textContent = compact.matches ? 'PDF' : 'PDF 압축'; };
      label();
      compact.addEventListener?.('change', label);
    }
    studyNav();
    const acct = hdr.querySelector('.ax-acct');
    if (acct) acct.title = acct.textContent;
    // Collapse the longer instructions so search and filters stay in reach.
    for (const p of document.querySelectorAll('.rvw .s1-head .subtitle')) {
      const info = document.createElement('details');
      info.className = 'guide';
      const summary = document.createElement('summary');
      summary.textContent = '이용 안내';
      p.before(info);
      info.append(summary, p);
    }
    const list = !ME ? APPS : ME.hub ? APPS.filter(a => a.sem === ME.sem && a !== ME) : [];
    if (!list.length) return;
    const right = hdr.querySelector('.hd-right');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ax-acct knu1-linkbtn'; b.setAttribute('aria-label', '앱 링크');
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg><span>앱 링크</span>';
    if (!document.getElementById('knu1-linkcss')) {
      const st = document.createElement('style'); st.id = 'knu1-linkcss';
      st.textContent = '.knu1-linkbtn{display:inline-flex;align-items:center;gap:6px}@media (max-width:640px){.knu1-linkbtn span{display:none}.knu1-linkbtn{padding:4px 9px}}';
      document.head.appendChild(st);
    }
    if (right) right.insertBefore(b, right.querySelector('.ax-acct')); else if (eb) eb.appendChild(b); else return;
    b.onclick = () => openLinks(list);
  }
  function openLinks(list) {
    let d = document.getElementById('knu1-links');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'knu1-links';
      d.style.cssText = 'width:min(460px,calc(100vw - 24px));max-height:calc(100dvh - 48px);padding:0;border:1px solid var(--rule,#D9DDE3);border-radius:16px;background:var(--sheet,#fff);color:var(--ink,#1C2433)';
      document.body.appendChild(d);
      d.addEventListener('click', async e => {
        if (e.target === d || e.target.closest('[data-x]')) return d.close();
        if (e.target.closest('[data-pw-save],[data-pw-off]')) return pwAct(d, !!e.target.closest('[data-pw-off]'));
        const fv = e.target.closest('[data-fav]'); if (fv) { d._more = d._more || !favs().length; favToggle(fv.dataset.fav); return renderLinks(d, d._list); }  // 고르는 중에는 펼친 채로
        const mo = e.target.closest('[data-more]'); if (mo) { d._more = !d._more; return renderLinks(d, d._list); }
        const ap = e.target.closest('[data-pw-app]'); if (ap) return appPwToggle(d, ap.dataset.pwApp);
        const vb = e.target.closest('[data-visits]'); if (vb) return visitsToggle(d, vb.dataset.visits);
        const kb = e.target.closest('[data-kick]'); if (kb) return visitKickAsk(kb);
        const kc = e.target.closest('[data-kick-do]'); if (kc) return kc.dataset.kickDo === 'no' ? visitKickCancel(kc) : visitKick(d, kc, kc.dataset.kickDo === 'ban');
        const ub = e.target.closest('[data-unblock]'); if (ub) return visitUnblock(d, ub);
        const bh = e.target.closest('[data-bhide]'); if (bh) return visitHideBlock(d, bh);
        const ar = e.target.closest('[data-acreset]'); if (ar) return acctReset(d, ar);
        const rb = e.target.closest('[data-rpts]'); if (rb) return reportsToggle(d, rb.dataset.rpts);
        const rd = e.target.closest('[data-rdone],[data-rdel]'); if (rd) return reportAct(d, rd);
        const as = e.target.closest('[data-apw-save],[data-apw-off]'); if (as) return appPwAct(d, as.dataset.path, !!as.dataset.apwOff);
        const c = e.target.closest('[data-copy]'); if (!c) return;
        const url = c.dataset.copy, name = c.dataset.name;
        if (navigator.share && matchMedia('(pointer:coarse)').matches) { navigator.share({ title: name, url }).catch(() => {}); return; }
        try { await navigator.clipboard.writeText(url); c.textContent = '복사됨'; setTimeout(() => c.textContent = '링크 복사', 1500); }
        catch (err) { prompt('이 주소를 복사해 주세요', url); }
      });
    }
    d._list = list; d._more = false;
    renderLinks(d, list);
    d.showModal();
  }
  /* 즐겨찾기(☆): 이 기기에만 저장. 하나라도 있으면 즐겨찾기만 보이고 나머지(둘러보기 비밀번호 포함)는 「다른 링크」를 눌러야 펼쳐짐 */
  const FAV_KEY = 'knu1.link_favs';
  const favs = () => { try { const v = JSON.parse(store.get(FAV_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  function favToggle(path) { const f = favs(), i = f.indexOf(path); if (i < 0) f.push(path); else f.splice(i, 1); store.set(FAV_KEY, JSON.stringify(f)); }
  function renderLinks(d, list) {
    const F = favs(), favList = list.filter(a => F.includes(a.path)), hasFav = favList.length > 0, more = !hasFav || d._more;
    const rest = hasFav ? list.filter(a => !F.includes(a.path)) : list;
    const groups = (hasFav ? [['즐겨찾기', favList]] : []).concat(more ? [[1, '1학기'], [2, '2학기'], [null, '공통']].map(([sem, label]) => [label, rest.filter(a => (a.sem || null) === sem)]) : []).filter(g => g[1].length);
    const share = !!navigator.share && matchMedia('(pointer:coarse)').matches;
    const btn = 'font:inherit;font-size:13px;font-weight:600;padding:6px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap;text-decoration:none';
    const star = a => { const on = F.includes(a.path); return `<button type="button" data-fav="${h(a.path)}" aria-pressed="${on}" aria-label="${h(a.name)} 즐겨찾기${on ? ' 빼기' : ''}" title="${on ? '즐겨찾기에서 빼기' : '즐겨찾기'}" style="${btn};border:0;padding:4px 6px;font-size:19px;line-height:1;color:${on ? '#E0A100' : 'var(--muted,#9AA1AC)'}">${on ? '★' : '☆'}</button>`; };
    const moreBtn = hasFav ? `<button type="button" data-more aria-expanded="${more}" style="${btn};display:block;width:100%;margin:14px 0 0;padding:9px 12px;color:var(--muted,#5B6473)">${more ? '다른 링크 접기 ▲' : `다른 링크 ${rest.length}개${ROLE === 'owner' ? ' · 비밀번호 설정' : ''} 보기 ▼`}</button>` : '';
    d.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;padding:16px 18px 6px"><strong style="font-size:17px">앱 링크</strong><button type="button" data-x aria-label="닫기" style="${btn};border:0;font-size:20px;padding:2px 8px">×</button></div>
      <p style="margin:0 18px 8px;font-size:13px;color:var(--muted,#5B6473);line-height:1.6">${hasFav ? '★ 즐겨찾기한 링크만 보여요. ★ 를 다시 누르면 빠져요.' : '링크를 받은 사람은 그 앱 화면만 봐요. 자주 쓰는 링크는 ☆ 를 누르면 그것만 보여요.'}</p>
      <div style="padding:0 18px 18px;overflow:auto">${hasFav ? '' : '<div id="knu1-pw"></div>'}${groups.map(([label, items]) => `<p style="margin:14px 0 6px;font-size:12px;font-weight:700;color:var(--muted,#5B6473)">${h(label)}</p>` + items.map(a => `
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--rule,#D9DDE3)">
          ${star(a)}<div style="flex:1 1 150px;min-width:0"><div style="font-weight:600">${h(a.name)}</div><div style="font-size:12.5px;color:var(--muted,#5B6473);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(appUrl(a).replace(/^https?:\/\//, ''))}</div></div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-left:auto">
          <a href="${h(appUrl(a))}" target="_blank" rel="noopener" style="${btn}">열기</a>
          <button type="button" data-copy="${h(appUrl(a))}" data-name="${h(a.name)}" style="${btn}">${share ? '공유' : '링크 복사'}</button>
          ${ROLE === 'owner' && a.open ? `<button type="button" data-visits="${h(a.path)}" aria-label="${h(a.name)} 사용자" title="이 링크로 들어온 사람" style="${btn}">👥</button>` : ''}
          ${ROLE === 'owner' && a.qacct ? `<button type="button" data-rpts="${h(a.path)}" aria-label="${h(a.name)} 오류 제보" title="오류 제보" style="${btn}">📮</button>` : ''}
          ${ROLE === 'owner' ? `<button type="button" data-pw-app="${h(a.path)}" aria-label="${h(a.name)} 비밀번호" title="이 앱 비밀번호" style="${btn}">🔒</button>` : ''}
          </div>
        </div>${ROLE === 'owner' && a.qacct ? `<div data-rbox="${h(a.path)}" hidden style="margin:0 0 10px;padding:10px 12px;border:1px solid var(--rule,#D9DDE3);border-radius:12px;font-size:13.5px"></div>` : ''}${ROLE === 'owner' && a.open ? `<div data-vbox="${h(a.path)}" hidden style="margin:0 0 10px;padding:10px 12px;border:1px solid var(--rule,#D9DDE3);border-radius:12px;font-size:13.5px"></div>` : ''}${ROLE === 'owner' ? `<div data-apw="${h(a.path)}" hidden style="margin:0 0 10px;padding:10px 12px;border:1px solid var(--rule,#D9DDE3);border-radius:12px"></div>` : ''}`).join('')).join('')}${moreBtn}${hasFav && more ? '<div id="knu1-pw" style="margin-top:14px"></div>' : ''}</div>`;
    if (ROLE === 'owner') { if (more) pwBox(d); appPwMarks(d); rptMarks(d); }
  }
  /* 관리자만: 공유용(open) 앱에 이름을 적고 들어온 사람 (👥 → 그 앱 줄 아래에 목록) */
  async function visitsToggle(d, path, keep) {
    const box = d.querySelector(`[data-vbox="${CSS.escape(path)}"]`); if (!box) return;
    if (!box.hidden && !keep) { box.hidden = true; return; }
    box.hidden = false; if (!keep) box.innerHTML = '<p style="margin:0;color:var(--muted,#5B6473)">불러오는 중…</p>';
    const [{ data, error }, bl] = await Promise.all([
      sb.from('visits').select('device,name,first_at,last_at,n').eq('app', path).order('last_at', { ascending: false }).limit(300),
      sb.from('visit_blocks').select('id,app,name,contains,device,note,created_at,hidden').in('app', [path, '*']).order('created_at', { ascending: false })]);
    if (error) { box.innerHTML = `<p class="err" style="margin:0">불러오지 못했어요: ${h(error.message)}</p>`; return; }
    const day = t => { const x = new Date(t); return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
    const people = new Set((data || []).map(r => r.name)).size;
    const sbtn = 'font:inherit;font-size:12px;font-weight:600;padding:3px 9px;border-radius:8px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    const allBlocks = bl && !bl.error ? bl.data || [] : [], blocks = allBlocks.filter(b => !b.hidden), hiddenN = allBlocks.length - blocks.length;
    box.innerHTML = (!data || !data.length ? '<p style="margin:0;color:var(--muted,#5B6473)">아직 들어온 사람이 없어요.</p>'
      : `<div style="font-weight:600;margin:0 0 6px">들어온 사람 ${people}명 <span style="font-weight:500;color:var(--muted,#5B6473)">· 기기 ${data.length}대 · 최근 순</span></div>`
        + data.map(r => `<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--rule,#D9DDE3)"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.name)}</b><span style="color:var(--muted,#5B6473);white-space:nowrap">${day(r.last_at)} · ${r.n}회 · 처음 ${day(r.first_at)}</span><span data-kbox style="display:flex;gap:6px"><button type="button" data-kick data-app="${h(path)}" data-name="${h(r.name)}" data-device="${h(r.device)}" style="${sbtn}">삭제</button></span></div>`).join('')
        + '<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">기기마다 한 줄이에요. 같은 사람이 휴대폰·노트북으로 들어오면 두 줄이 되고, 30분 안에 다시 연 것은 한 번으로 셉니다. 「삭제」를 누르면 고를 수 있어요: 「기록 삭제」는 이 줄만 지우고(다시 들어올 수 있어요), 「밴」은 그 이름의 기록을 모두 지우고 그 이름으로는 다시 못 들어오게 해요(다른 이름으로는 들어올 수 있어요).</p>')
      + (blocks.length ? `<div style="font-weight:600;margin:12px 0 6px">못 들어오는 이름 ${blocks.length}</div>`
        + blocks.map(b => `<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--rule,#D9DDE3)"><span style="flex:1;min-width:0"><b>${h(b.name || '(기기만)')}</b>${b.contains ? ' <span style="color:var(--muted,#5B6473)">(이 글자가 들어간 이름 전부)</span>' : ''}${b.device ? ' <span style="color:var(--muted,#5B6473)">+ 그 기기</span>' : ''}${b.app === '*' ? ' <span style="color:var(--muted,#5B6473)">· 모든 공유 앱</span>' : ''}${b.note ? `<br><span style="font-size:12px;color:var(--muted,#5B6473)">${h(b.note)}</span>` : ''}</span><button type="button" data-unblock="${b.id}" data-app="${h(path)}" style="${sbtn}">풀기</button><button type="button" data-bhide="${b.id}" data-app="${h(path)}" style="${sbtn}">지우기</button></div>`).join('') : '')
      + (hiddenN ? `<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">목록에서 지운 차단 ${hiddenN}개는 보이지 않지만 계속 막혀 있어요.</p>` : '');
    const ap = APPS.find(a => a.path === path);
    if (ap && ap.qacct) {                              // 이름+비밀번호 계정: 비밀번호 초기화
      const { data: ac, error: ae } = await sb.from('share_accounts').select('name,created_at,last_at').eq('app', path).order('last_at', { ascending: false }).limit(500);
      box.insertAdjacentHTML('beforeend', ae ? `<p class="err" style="margin:12px 0 0">계정 목록을 불러오지 못했어요: ${h(ae.message)}</p>`
        : `<div style="font-weight:600;margin:12px 0 6px">계정 ${(ac || []).length}개 <span style="font-weight:500;color:var(--muted,#5B6473)">· 최근 순</span></div>`
          + (ac || []).map(r => `<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--rule,#D9DDE3)"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.name)}</b><span style="color:var(--muted,#5B6473);white-space:nowrap">${day(r.last_at)} · 만든 날 ${day(r.created_at)}</span><button type="button" data-acreset data-app="${h(path)}" data-name="${h(r.name)}" style="${sbtn}">비밀번호 초기화</button></div>`).join('')
          + '<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">「비밀번호 초기화」를 누르면 그 이름의 로그인이 모두 풀리고, 다음에 그 이름으로 들어올 때 적는 비밀번호가 새 비밀번호가 돼요. 풀이 기록은 그대로예요.</p>');
    }
  }
  /* 관리자만: 공유 앱 문제 아래 「⚠ 오류 제보」로 온 것 (📮, share_reports — 8_share_ids_reports.sql). 안 본 것 수를 버튼에 표시 */
  async function rptMarks(d) {
    const bs = [...d.querySelectorAll('[data-rpts]')]; if (!bs.length) return;
    const { data, error } = await sb.from('share_reports').select('app').eq('done', false).limit(2000);
    if (error) return;
    const n = {}; (data || []).forEach(r => n[r.app] = (n[r.app] || 0) + 1);
    bs.forEach(b => { const k = n[b.dataset.rpts] || 0; b.textContent = k ? '📮 ' + k : '📮'; b.title = k ? `안 본 오류 제보 ${k}개` : '오류 제보'; });
  }
  async function reportsToggle(d, path, keep) {
    const box = d.querySelector(`[data-rbox="${CSS.escape(path)}"]`); if (!box) return;
    if (!box.hidden && !keep) { box.hidden = true; return; }
    box.hidden = false; if (!keep) box.innerHTML = '<p style="margin:0;color:var(--muted,#5B6473)">불러오는 중…</p>';
    const { data, error } = await sb.from('share_reports').select('id,name,kind,q,info,body,done,created_at').eq('app', path).order('created_at', { ascending: false }).limit(300);
    if (error) { box.innerHTML = `<p class="err" style="margin:0">불러오지 못했어요: ${h(error.message)}</p>`; return; }
    const day = t => { const x = new Date(t); return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
    const sbtn = 'font:inherit;font-size:12px;font-weight:600;padding:3px 9px;border-radius:8px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    const rows = data || [], open = rows.filter(r => !r.done).length;
    box.innerHTML = !rows.length ? '<p style="margin:0;color:var(--muted,#5B6473)">아직 온 오류 제보가 없어요.</p>'
      : `<div style="font-weight:600;margin:0 0 6px">오류 제보 ${rows.length}개 <span style="font-weight:500;color:var(--muted,#5B6473)">· 안 본 것 ${open}개 · 최근 순</span></div>`
        + rows.map(r => `<div style="padding:7px 0;border-top:1px solid var(--rule,#D9DDE3);${r.done ? 'opacity:.55' : ''}"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1;min-width:0">${h(r.kind)}</b><span style="color:var(--muted,#5B6473);white-space:nowrap">${h(r.name)} · ${day(r.created_at)}</span>
          <button type="button" data-rdone="${r.id}" data-on="${r.done ? 0 : 1}" data-app="${h(path)}" style="${sbtn}">${r.done ? '다시 열기' : '확인함'}</button><button type="button" data-rdel="${r.id}" data-app="${h(path)}" style="${sbtn}">지우기</button></div>
          <div style="font-size:12.5px;color:var(--muted,#5B6473);margin-top:2px">${h(r.info || '')}${r.q ? ` <span style="opacity:.7">(${h(r.q)})</span>` : ''}</div>${r.body ? `<div style="margin-top:3px;white-space:pre-wrap;word-break:break-all">${h(r.body)}</div>` : ''}</div>`).join('')
        + '<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">고칠 것은 Claude에게 「○○ 앱 오류 제보 반영해줘」라고 하면 이 목록을 보고 고쳐요. 다 본 것은 「확인함」을 눌러 두세요.</p>';
  }
  async function reportAct(d, b) {
    const app = b.dataset.app;
    if (b.dataset.rdel) {
      if (!confirm('이 오류 제보를 지울까요?')) return;
      const { error } = await sb.from('share_reports').delete().eq('id', +b.dataset.rdel);
      if (error) return alert('지우지 못했어요: ' + error.message);
    } else {
      const { error } = await sb.from('share_reports').update({ done: b.dataset.on === '1' }).eq('id', +b.dataset.rdone);
      if (error) return alert('바꾸지 못했어요: ' + error.message);
    }
    reportsToggle(d, app, true); rptMarks(d);
  }
  async function acctReset(d, b) {
    const { app, name } = b.dataset;
    if (!confirm(`「${name}」의 비밀번호를 초기화할까요?\n다음에 이 이름으로 들어올 때 적는 비밀번호가 새 비밀번호가 돼요. 풀이 기록은 남아요.`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('share_reset_pw', { p_app: app, p_name: name });
    if (error) { b.disabled = false; return alert('초기화하지 못했어요: ' + error.message); }
    b.textContent = '초기화됨';
  }
  function visitKickAsk(b) {                        // 「삭제」 → 그 줄에서 기록 삭제 / 밴 / 취소 고르기
    const box = b.closest('[data-kbox]'), { app, name, device } = b.dataset;
    const st = b.getAttribute('style'), q = h;
    box.dataset.orig = box.innerHTML;
    box.innerHTML = ['del:기록 삭제', 'ban:밴', 'no:취소'].map(x => { const [k, t] = x.split(':');
      return `<button type="button" data-kick-do="${k}" data-app="${q(app)}" data-name="${q(name)}" data-device="${q(device)}" style="${q(st)}${k === 'ban' ? ';color:#c9545a;border-color:#c9545a' : ''}">${t}</button>`; }).join('');
  }
  function visitKickCancel(b) { const box = b.closest('[data-kbox]'); box.innerHTML = box.dataset.orig; }
  async function visitKick(d, b, ban) {
    const { app, name, device } = b.dataset;
    if (ban && !confirm(`「${name}」을(를) 밴할까요?\n이 이름의 기록을 모두 지우고, 이 이름으로는 다시 못 들어오게 해요.\n(기기는 막지 않아요. 아래 「못 들어오는 이름」에서 풀 수 있어요)`)) return;
    b.closest('[data-kbox]').querySelectorAll('button').forEach(x => x.disabled = true);
    if (ban) {
      const ins = await sb.from('visit_blocks').insert({ app, name, note: '👥 에서 밴' });
      if (ins.error) { visitsToggle(d, app, true); return alert('밴하지 못했어요: ' + ins.error.message); }
      await sb.from('visits').delete().eq('app', app).eq('name', name);
    } else {
      const { error } = await sb.from('visits').delete().eq('app', app).eq('device', device);
      if (error) { visitsToggle(d, app, true); return alert('기록을 지우지 못했어요: ' + error.message); }
    }
    visitsToggle(d, app, true);
  }
  async function visitUnblock(d, b) {
    if (!confirm('차단을 풀까요? 그 이름으로 다시 들어올 수 있어요.')) return;
    const { error } = await sb.from('visit_blocks').delete().eq('id', +b.dataset.unblock);
    if (error) return alert('풀지 못했어요: ' + error.message);
    visitsToggle(d, b.dataset.app, true);
  }

  async function visitHideBlock(d, b) {           // 차단은 그대로 두고 목록에서만 안 보이게
    if (!confirm('이 이름을 차단 목록에서 지울까요? 보이지만 않을 뿐 계속 못 들어와요.')) return;
    const { error } = await sb.from('visit_blocks').update({ hidden: true }).eq('id', +b.dataset.bhide);
    if (error) return alert('지우지 못했어요: ' + error.message);
    visitsToggle(d, b.dataset.app, true);
  }

  /* 관리자만: 둘러보기 비밀번호 정하기 */
  async function pwBox(d, msg) {
    const box = d.querySelector('#knu1-pw'); if (!box) return;
    let lock = null; try { lock = (await allLocks()).guest || null; } catch (e) { lock = await guestLock(true); }
    const btn = 'font:inherit;font-size:13px;font-weight:600;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    box.innerHTML = `<div style="margin:6px 0 4px;padding:12px 14px;border:1px solid var(--rule,#D9DDE3);border-radius:12px">
      <div style="font-weight:600">둘러보기 비밀번호 <span style="font-weight:500;color:var(--muted,#5B6473)">· ${lock ? '켜져 있음' : '없음 (누구나 둘러보기 가능)'}</span></div>
      <p style="margin:4px 0 10px;font-size:12.5px;color:var(--muted,#5B6473);line-height:1.6">로그인하지 않은 사람은 이 비밀번호를 넣어야 앱이 열려요. 따로 정하지 않은 앱 모두에 적용되고, 바꾸면 전에 들어왔던 사람도 다시 넣어야 해요. 앱마다 다르게 하려면 아래 앱 옆 🔒 를 누르세요.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="knu1-pw-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${lock ? '새 비밀번호' : '비밀번호 (6자 이상)'}" style="flex:1;min-width:140px;font:inherit;font-size:16px;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:var(--paper,#F5F6F4);color:inherit">
        <button type="button" data-pw-save style="${btn}">${lock ? '바꾸기' : '켜기'}</button>${lock ? `<button type="button" data-pw-off style="${btn}">없애기</button>` : ''}</div>
      <p id="knu1-pw-msg" role="status" style="margin:8px 0 0;font-size:12.5px;color:var(--muted,#5B6473)" ${msg ? '' : 'hidden'}>${h(msg || '')}</p></div>`;
  }
  async function pwAct(d, off) {
    const inp = d.querySelector('#knu1-pw-in'), m = d.querySelector('#knu1-pw-msg');
    const say = t => { m.hidden = false; m.textContent = t; };
    const pw = off ? '' : (inp.value || '').trim();
    if (!off && pw.length < 6) return say('6자 이상으로 정해 주세요.');
    if (off && !confirm('비밀번호를 없애면 링크만 있으면 누구나 둘러볼 수 있어요. 없앨까요?')) return;
    say('저장하는 중…');
    try { await setGuestLock(pw); pwBox(d, off ? '비밀번호를 없앴어요.' : '저장했어요. 이제 이 비밀번호를 알려 준 사람만 둘러볼 수 있어요.'); }
    catch (e) { say('저장하지 못했어요: ' + (e.message || e)); }
  }

  /* 관리자만: 앱마다 따로 비밀번호 (🔒 → 그 앱 줄 아래에 칸이 열림) */
  async function appPwMarks(d) {
    let L = {}; try { L = await allLocks(); } catch (e) { return null; }
    d.querySelectorAll('[data-pw-app]').forEach(b => {
      const own = !!L['guest@' + b.dataset.pwApp];
      b.textContent = own ? '🔒 따로' : '🔒'; b.title = own ? '이 앱만의 비밀번호가 있어요' : (L.guest ? '공통 비밀번호를 따라요' : '비밀번호 없음');
    });
    return L;
  }
  async function appPwToggle(d, path, msg) {
    const box = d.querySelector(`[data-apw="${CSS.escape(path)}"]`); if (!box) return;
    if (!msg && !box.hidden) { box.hidden = true; return; }
    d.querySelectorAll('[data-apw]').forEach(x => { if (x !== box) x.hidden = true; });
    box.hidden = false; box.innerHTML = '<p style="margin:0;font-size:12.5px;color:var(--muted,#5B6473)">불러오는 중…</p>';
    const L = await appPwMarks(d);
    if (!L) { box.innerHTML = '<p style="margin:0;font-size:12.5px" class="err">비밀번호 정보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</p>'; return; }
    const own = !!L['guest@' + path], a = APPS.find(x => x.path === path);
    const btn = 'font:inherit;font-size:13px;font-weight:600;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    const now = own ? '이 앱만의 비밀번호가 있어요' : L.guest ? '지금은 공통 비밀번호를 따라요' : '지금은 비밀번호가 없어요 (공통도 없음)';
    box.innerHTML = `<div style="font-weight:600;font-size:14px">${h(a ? a.name : path)} 비밀번호 <span style="font-weight:500;color:var(--muted,#5B6473)">· ${now}</span></div>
      <p style="margin:4px 0 8px;font-size:12.5px;color:var(--muted,#5B6473);line-height:1.6">여기서 정하면 이 앱 링크로 들어오는 사람은 이 비밀번호를 넣어야 해요(공통 비밀번호로는 안 열려요). ${a && a.hub ? '이 허브에서 보이는 화면 모두에 적용돼요.' : '허브(전체·학기)에도 같이 보이는 화면이면, 허브로 들어온 사람은 허브 비밀번호를 따라요.'}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input data-apw-in type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${own ? '새 비밀번호' : '이 앱 비밀번호 (6자 이상)'}" style="flex:1;min-width:140px;font:inherit;font-size:16px;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:var(--paper,#F5F6F4);color:inherit">
        <button type="button" data-apw-save="1" data-path="${h(path)}" style="${btn}">${own ? '바꾸기' : '따로 정하기'}</button>${own ? `<button type="button" data-apw-off="1" data-path="${h(path)}" style="${btn}">공통으로 되돌리기</button>` : ''}</div>
      <p data-apw-msg role="status" style="margin:8px 0 0;font-size:12.5px;color:var(--muted,#5B6473)" ${msg ? '' : 'hidden'}>${h(msg || '')}</p>`;
  }
  async function appPwAct(d, path, off) {
    const box = d.querySelector(`[data-apw="${CSS.escape(path)}"]`); if (!box) return;
    const inp = box.querySelector('[data-apw-in]'), m = box.querySelector('[data-apw-msg]');
    const say = t => { m.hidden = false; m.textContent = t; };
    const pw = off ? '' : (inp.value || '').trim();
    if (!off && pw.length < 6) return say('6자 이상으로 정해 주세요.');
    say('저장하는 중…');
    try { await setGuestLock(pw, 'guest@' + path); appPwToggle(d, path, off ? '공통 비밀번호를 따르게 했어요.' : '저장했어요. 이 앱 링크는 이제 이 비밀번호로만 둘러볼 수 있어요.'); }
    catch (e) { say('저장하지 못했어요: ' + (e.message || e)); }
  }

  async function enter({ guest, fetching }) {
    if (guest) { raw = SHARE ? rawShare : rawPublic; LOGIN = ''; ROLE = 'guest'; }
    let html = store.get(C.app), idx = store.get(C.idx), fresh = false;
    if (!html || fetching || (NEED_IDX && !idx)) {
      busy('불러오는 중…');
      try {
        const got = await withTimeout(fetching ? fetching.then(r => { if (r instanceof Error) throw r; return r; }) : download(guest), 15000);
        html = got.html; idx = got.idx; fresh = true; store.set(C.checked, String(Date.now()));
      } catch (e) {
        // GitHub 로그인이 끊김(다른 기기에서 여러 번 로그인하면 예전 것이 끊긴다) → 예전 화면으로 열면 올리기가 전부 실패하므로 다시 로그인부터
        if (!guest && e.status === 401) { store.del(TOKEN_KEY); store.del(C.me); loginScreen('<span class="err">GitHub 로그인이 만료됐습니다. 다시 로그인해 주세요.</span>'); return; }
        html = store.get(C.app); idx = store.get(C.idx);
        if (!html) {
          const why = guest ? (e.status === 404 ? '앱 파일을 찾지 못했습니다. 잠시 뒤 다시 열어 주세요.' : '인터넷 연결을 확인해 주세요.')
                    : e.status === 404 ? '저장소 초대를 아직 수락하지 않았거나, 앱 파일이 저장소에 없습니다. GitHub 메일함에서 초대를 수락해 주세요.'
                    : (e.status === 401 || e.status === 403) ? 'GitHub 권한이 만료됐습니다. 다시 로그인해 주세요.'
                    : '인터넷 연결을 확인해 주세요.';
          show(`<p class="err">${h(why)}</p><button class="btn" id="b-re" type="button">다시 시도</button><button class="btn ghost" id="b-out" type="button">${guest ? '로그인 화면으로' : '로그아웃'}</button>`);
          document.getElementById('b-re').onclick = () => location.reload();
          document.getElementById('b-out').onclick = () => { clearGuest(); signOut(); }; return;
        }
      }
    }
    let idxObj; try { idxObj = idx ? JSON.parse(idx) : undefined; } catch (e) { idxObj = undefined; }

    const DB = makeDB(guest);
    const USER = { canEdit: async () => ROLE === 'owner' || ROLE === 'editor', id: async () => LOGIN || 'guest' };
    window.GICHUL_LIVE = idxObj;
    window.APP = {
      sb, gh, raw, repo: CFG.repo, login: LOGIN, role: ROLE,
      isOwner: !guest && LOGIN === String(CFG.owner).toLowerCase(), signOut, guest,
      acct: guest && ACCT_ME ? { name: ACCT_ME.name } : null, acctOut,
      report: guest && ACCT_ME ? async r => {           // 오류 제보 → share_reports (관리자만 봄, 8_share_ids_reports.sql)
        const { error } = await withTimeout(sb.rpc('share_report', { p_token: ACCT_ME.token, p_kind: r.kind, p_q: r.q, p_info: r.info, p_body: r.body }), 10000);
        if (error) throw new Error(error.message || 'error');
      } : null,
      signIn: () => { clearGuest(); login(); },
    };
    window.claude = { use: async name => name === 'db' ? DB : name === 'user' ? USER : null };
    window.APP_ONLY = ME ? ME.views.slice() : null;
    window.APP_QUIZ = ME && ME.qsubj ? { subj: ME.qsubj, exams: ME.qexams ? ME.qexams.split(/\s+/) : null, lecs: ME.qlecs || '', title: ME.qtitle || '', desc: ME.desc || '', art: ME.qart || '', opts: ME.qopts || '', path: ME.path } : null;
    window.APP_SEM = ME && ME.sem || null;
    window.APP_OPEN_VIEW = view => {                    // 다른 앱 화면으로 가는 링크: 같은 학기 앱 → 학기 허브 → 전체 허브 순으로 새 창
      const v = /^(timetable|prof|sem1p|sem1|gichul|knuts|tools|quiz)$/.test(view) ? view : 'syl';
      const has = a => a.views.includes(v);
      const a = APPS.find(x => !x.hub && has(x) && (!ME.sem || !x.sem || x.sem === ME.sem)) || APPS.find(x => !x.hub && has(x)) || APPS.find(x => x.hub && has(x));
      window.open(a ? appUrl(a) : HUB_URL + '#' + view, '_blank', 'noopener');
    };
    { const r = document.documentElement; ['paper', 'sheet', 'ink', 'muted', 'rule'].forEach(k => r.style.removeProperty('--' + k)); r.style.colorScheme = '';
      const st = document.getElementById('qcol-login'); if (st) st.remove(); }   // 로그인 화면 색 미리보기는 앱 들어가면 지움(앱은 「색상」 값으로 칠함)
    document.documentElement.classList.add(QUIZ ? 'med-quiz' : 'med');
    inject(html);
    decorate();
    // 새 버전 확인: 저장해 둔 것으로 열었으면 지금, 그 뒤엔 앱으로 돌아오거나 켜 둔 채로 5분마다
    // (2026-12-21: 30분 → 5분 — 수업 끝나고 전사본이 몇 분 간격으로 올라오는데 켜 둔 앱엔 「새로 고침」이 안 떴다)
    const later = () => { if (!document.hidden && Date.now() - (+store.get(C.checked) || 0) > 5 * 60000) refresh(guest); };
    if (!fresh) setTimeout(() => refresh(guest), 1200);
    document.addEventListener('visibilitychange', later);
    window.addEventListener('focus', later);
    window.addEventListener('pageshow', later);
    setInterval(later, 60000);
  }
  main().catch(e => { console.error(e); show(`<p class="err">문제가 생겼습니다: ${h(e.message)}</p><button class="btn" type="button" onclick="location.reload()">다시 시도</button>`); });
})();
