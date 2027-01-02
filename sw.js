// 서비스 워커: 앱 파일만 저장해서 오프라인에서도 앱이 열리게 함 (메모 데이터는 localStorage, 여기서 안 다룸)
// - 배포 스크립트가 VERSION을 커밋 번호로 바꿈 → 새 배포 = 새 캐시, 옛 캐시는 자동 삭제
// - VERSION이 'dev'(로컬 개발)이면 항상 인터넷 먼저 → 고친 파일이 바로 보임
const VERSION = '72e442f';
const CACHE = `memo-${VERSION}`;
const DEV = VERSION === 'dev';

// 미리 저장할 파일 (자주 보는 화면 = 앱 전체가 이 파일들)
const PRECACHE = [
  './', 'index.html', 'offline.html', 'manifest.webmanifest',
  'css/style.css',
  'js/vendor/marked.min.js', 'js/vendor/purify.min.js', 'js/vendor/supabase.js',
  'js/api.js', 'js/search.js', 'js/look.js', 'js/form.js', 'js/form-view.js', 'js/live-md.js', 'js/home.js', 'js/import.js', 'js/i18n.js', 'js/lock.js', 'js/config.js', 'js/auth.js',
  'js/sync.js', 'js/templates.js', 'js/forms.js', 'js/folders.js', 'js/trash.js', 'js/memo.js', 'js/pwa.js',
  'locales/ko.json', 'locales/en.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png', 'icons/favicon-32.png',
];

// 항상 인터넷으로만 (저장 안 함): 결제 진행·결과 화면 등 최신이어야 하는 주소
const BYPASS = [/\/pay(\/|$)/];

self.addEventListener('install', e => {
  // reload = 브라우저에 남은 옛 파일 말고 서버에서 새로 받음 (옛 index.html과 새 js가 섞이지 않게)
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('memo-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  // 서비스 워커가 손대지 않는 요청 → 브라우저가 그대로 인터넷으로 보냄
  // · GET이 아닌 요청 · 다른 사이트(Supabase 로그인·DB, Google Fonts, 결제 회사 등) · 결제 주소 · no-store 요청
  if (req.method !== 'GET' || url.origin !== location.origin
    || BYPASS.some(r => r.test(url.pathname)) || req.cache === 'no-store') return;

  if (req.mode === 'navigate') e.respondWith(page(req));
  else e.respondWith(DEV ? networkFirst(req) : cacheFirst(req));
});

// 화면(HTML): 인터넷 먼저 (최대 3초) → 안 되면 저장된 앱 → 그것도 없으면 오프라인 안내
// 저장할 때는 ?뒤를 뺀 주소로 → 로그인·메일 인증 후 돌아올 때 주소에 붙는 code·error 값이 저장소에 남지 않게
async function page(req) {
  try {
    const res = await withTimeout(fetch(req), 3000);
    const url = new URL(req.url);
    if (res.ok && res.type === 'basic') put(url.origin + url.pathname, res.clone());
    return res;
  } catch {
    const cache = await caches.open(CACHE);
    return (await cache.match(req, { ignoreSearch: true }))
      || (isAppPage(req) && (await cache.match('index.html')))
      || cache.match('offline.html');
  }
}
const isAppPage = req => /\/(index\.html)?$/.test(new URL(req.url).pathname);

// css·js·글꼴·아이콘: 저장된 것 먼저
// 주소가 정확히 같을 때만 저장본 사용 (?v=커밋 이 다르면 = 새 배포 파일 → 인터넷에서 받음, 옛 파일과 섞이지 않게)
// 인터넷이 안 되면 ?v= 를 무시하고 저장본이라도 사용
async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok) put(req, res.clone()); // 처음 받은 파일도 저장 (방문한 것 캐시)
    return res;
  } catch {
    return (await caches.match(req, { ignoreSearch: true })) || Response.error();
  }
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok) put(req, res.clone());
    return res;
  } catch {
    return (await caches.match(req, { ignoreSearch: true })) || Response.error();
  }
}

function put(req, res) { caches.open(CACHE).then(c => c.put(req, res)).catch(() => {}); }
function withTimeout(p, ms) { return Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]); }
