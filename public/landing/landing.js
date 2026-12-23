// 홍보 페이지 동작: 저장 못 한 문서 알림, 문의 양식
// 지난번에 저장하지 못하고 닫힌 한글 문서가 있으면 첫 화면에서 바로 알린다 (보관소가 없으면 새로 만들지 않는다)
(async function () {
  try {
    if (indexedDB.databases) { const list = await indexedDB.databases(); if (!list.some((d) => d.name === 'hangul-editor-recovery')) return; }
    const db = await new Promise((ok, no) => { const r = indexedDB.open('hangul-editor-recovery'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onupgradeneeded = () => { r.transaction.abort(); }; });
    if (!db.objectStoreNames.contains('docs')) { db.close(); return; }
    const rec = await new Promise((ok) => { const q = db.transaction('docs').objectStore('docs').get('hwp'); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); });
    db.close();
    if (!rec || !rec.bytes) return;
    document.getElementById('recName').textContent = `“${rec.name}”`;
    document.getElementById('recTime').textContent = `(마지막 보관 ${new Date(rec.time).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
    document.getElementById('recover').classList.add('show');
  } catch { /* 보관소를 못 읽으면 그냥 넘어간다 */ }
})();

// 문의 양식 → 클라우드 서버 문의함 (이메일 주소를 공개하지 않아 스팸 메일이 오지 않는다)
(function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = local ? 'http://127.0.0.1:8787' : 'https://hangul-editor-cloud.hangul-editor-cloud.workers.dev';
  var form = document.getElementById('contactForm'), msg = document.getElementById('contactMsg');
  var kind = '오류';
  form.querySelectorAll('.kind').forEach(function (b) {
    b.addEventListener('click', function () {
      kind = b.dataset.kind;
      form.querySelectorAll('.kind').forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    });
  });
  function say(t, ok) { msg.textContent = t; msg.className = ok ? 'ok' : 'bad'; }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = form.message.value.trim();
    if (text.length < 5) { say('내용을 5자 이상 적어 주세요'); form.message.focus(); return; }
    var btn = form.querySelector('[type=submit]');
    btn.disabled = true; say('보내는 중…', true);
    fetch(API + '/api/contact', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: kind, message: text, email: form.email.value.trim(), website: form.website.value })
    }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) {
        if (x.ok) { form.reset(); say('보냈습니다. 고맙습니다! 🙏', true); }
        else say((x.d && x.d.message) || '보내지 못했습니다. 잠시 뒤에 다시 해 주세요');
      })
      .catch(function () { say('보내지 못했습니다. 인터넷 연결을 확인해 주세요'); })
      .finally(function () { btn.disabled = false; });
  });
})();
