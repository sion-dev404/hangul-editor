// 설치형(.exe) 껍데기: 편집 화면을 창으로 띄우고 파일 열기/저장/변환을 맡는다
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { execFile, spawn } = require('child_process');

let win = null;
// 점검용: HANGUL_EDITOR_SMOKE=1이면 창을 보이지 않게 열어 편집기가 뜨는지만 보고 끝낸다
const SMOKE = process.env.HANGUL_EDITOR_SMOKE === '1';
function smokeTest(w, origin) {
  const out = [];
  w.webContents.on('console-message', (e) => { const msg = String(e.message || ''); if (/Content.Security.Policy|Refused to/i.test(msg)) out.push('막힘: ' + msg.slice(0, 160)); });
  setTimeout(async () => {
    let ok = false, ipc = '';
    try { ok = await w.webContents.executeJavaScript('!!window.__studio && !!window.desktop'); } catch (e) { out.push(String(e)); }
    try { ipc = String(await w.webContents.executeJavaScript('window.desktop.hasHancom().then(()=>"통함").catch(e=>"막힘")')); } catch (e) { ipc = String(e); }
    const text = [`SMOKE 주소=${origin} 편집기=${ok} 내부요청=${ipc} 막힌것=${out.length}`, ...out].join('\n');
    if (process.env.HANGUL_EDITOR_SMOKE_OUT) fs.writeFileSync(process.env.HANGUL_EDITOR_SMOKE_OUT, text); else console.log(text);
    app.exit(ok ? 0 : 1);
  }, 12000);
}
let ORIGIN = null; // 편집기 화면 주소 (서버가 뜬 뒤 정해진다)
// 우리 편집기 화면(같은 주소의 맨 위 화면)에서 온 요청만 받는다
const fromUs = (e) => { try { return !!ORIGIN && !!e.senderFrame && new URL(e.senderFrame.url).origin === ORIGIN; } catch { return false; } };
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!fromUs(e)) throw new Error('허용되지 않은 요청'); return fn(e, ...a); });
const DOC_RE = /\.(hwp|hwpx|docx)$/i;
const ROOT = path.join(__dirname, '..', 'dist');
const PORT = 47615; // 주소가 바뀌면 자동 저장 내용이 안 보이므로 고정한다
const HWP2024 = 'C:\\Program Files (x86)\\HNC\\Office 2024\\HOffice130\\Bin\\Hwp.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json',
};

// rhwp 편집기는 http 주소에서만 동작하므로, 이 PC 안에서만 보이는 작은 서버로 화면 파일을 내준다
function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const host = String(req.headers.host || '');
      if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) { res.writeHead(403); res.end(); return; }
      let p;
      try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); res.end(); return; }
      // 클라우드 로그인: 브라우저에서 Google 로그인을 마치면 1회용 코드를 들고 여기로 돌아온다.
      // 코드만으로는 쓸 수 없다(편집기 창만 아는 비밀값이 함께 있어야 함). 편집기 창에 넘기고 창을 앞으로 가져온다.
      if (p === '/__auth') {
        const code = new URL(req.url, 'http://x').searchParams.get('code') || '';
        const okCode = /^lc\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(code) && code.length < 4096;
        if (okCode && win) {
          win.webContents.send('auth-code', code);
          if (win.isMinimized()) win.restore();
          win.focus();
        }
        res.writeHead(okCode ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
        res.end(`<!doctype html><meta charset="utf-8"><title>한글 편집기</title><body style="font:15px 'Malgun Gothic',sans-serif;display:grid;place-items:center;min-height:90vh;background:#f3f5f8"><div style="background:#fff;padding:28px 34px;border-radius:14px;text-align:center">${okCode ? '<b>로그인했습니다.</b><br>이 창을 닫고 한글 편집기로 돌아가세요.' : '<b>잘못된 요청입니다.</b>'}</div>`);
        return;
      }
      if (p.endsWith('/')) p += 'index.html';
      const f = path.normalize(path.join(ROOT, p));
      if (!f.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(f, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
        res.end(data);
      });
    });
    let retried = false;
    srv.on('error', () => { if (!retried) { retried = true; srv.listen(0, '127.0.0.1'); } });
    srv.on('listening', () => resolve(srv.address().port));
    srv.listen(PORT, '127.0.0.1');
  });
}

function fileFromArgv(argv) {
  return argv.slice(1).find((a) => DOC_RE.test(a) && fs.existsSync(a)) || null;
}
function readDoc(p) {
  try { return { name: path.basename(p), data: fs.readFileSync(p), path: p }; } catch { return null; }
}

let pendingFile = fileFromArgv(process.argv);

// 점검 모드는 사용자가 켜 둔 편집기와 겹치지 않게 따로 저장소를 쓰고, 한 개만 켜기 규칙을 건너뛴다
if (SMOKE) app.setPath('userData', path.join(os.tmpdir(), 'hangul-editor-smoke'));
if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const p = fileFromArgv(argv);
    const f = p && readDoc(p);
    if (f) win.webContents.send('open-file', f);
  });

  app.whenReady().then(async () => {
    const port = await startServer();
    const origin = `http://127.0.0.1:${port}`;
    ORIGIN = origin;
    // 붙이기(클립보드)와 PC에 깔린 글꼴 사용은 이 프로그램 화면에만 허용한다
    const ALLOW = new Set(['clipboard-read', 'clipboard-sanitized-write', 'local-fonts']);
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(ALLOW.has(perm) && wc.getURL().startsWith(origin)));
    session.defaultSession.setPermissionCheckHandler((_wc, perm, reqOrigin) => ALLOW.has(perm) && String(reqOrigin || '').startsWith(origin));

    win = new BrowserWindow({
      width: 1400, height: 950, minWidth: 480, minHeight: 400,
      title: '한글 편집기',
      icon: path.join(__dirname, '..', 'build', 'icon.png'),
      autoHideMenuBar: true,
      show: !SMOKE,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, spellcheck: false },
    });
    win.setMenu(null);
    win.loadURL(`${origin}/app.html`);
    if (SMOKE) smokeTest(win, origin);
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith(origin + '/')) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } } }; // 인쇄 미리 보기 같은 편집기 자체 창
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.on('closed', () => { win = null; });
  });

  app.on('window-all-closed', () => app.quit());

  // 한글 화면(rhwp)은 고친 내용이 있으면 beforeunload로 닫기를 막는다.
  // 브라우저는 확인 창을 띄우지만 Electron은 말없이 닫기를 취소하므로, 여기서 직접 묻는다.
  app.on('web-contents-created', (_e, wc) => {
    // 편집기 화면이 바깥 사이트로 넘어가지 않게 한다 (링크는 기본 브라우저로)
    wc.on('will-navigate', (ev, url) => { if (!ORIGIN || !url.startsWith(ORIGIN + '/')) { ev.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
    wc.on('will-redirect', (ev, url) => { if (ORIGIN && !url.startsWith(ORIGIN + '/')) ev.preventDefault(); });
    wc.on('will-attach-webview', (ev) => ev.preventDefault());
    wc.on('will-prevent-unload', (ev) => {
      const owner = BrowserWindow.fromWebContents(wc) || win;
      const choice = dialog.showMessageBoxSync(owner, {
        type: 'question',
        buttons: ['닫기', '취소'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: '한글 편집기',
        message: '저장하지 않은 내용이 있습니다.',
        detail: '닫으면 저장하지 않은 내용은 파일에 반영되지 않습니다.\n(자동 복구에 보관된 내용은 다음 실행 때 되살릴 수 있습니다.)',
      });
      if (choice === 0) ev.preventDefault(); // 막기를 무시하고 닫는다
    });
  });
}

handle('initial-file', () => {
  const f = pendingFile && readDoc(pendingFile);
  pendingFile = null;
  return f;
});

handle('open-dialog', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '문서 불러오기',
    properties: ['openFile'],
    filters: [{ name: '문서 (한글, 워드)', extensions: ['hwp', 'hwpx', 'docx'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return readDoc(r.filePaths[0]);
});

function hasHancom() {
  // 점검용: 한글 프로그램이 없는 PC처럼 동작시킨다
  if (process.env.HANGUL_EDITOR_NO_HANCOM === '1') return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCR\\HWPFrame.HwpObject'], { windowsHide: true }, (err) => resolve(!err));
  });
}
handle('has-hancom', hasHancom);

// 자동 점검용: 환경 변수로 저장 위치를 주면 대화 상자를 건너뛴다
const askSave = (opt) => (process.env.HANGUL_EDITOR_SAVE_TO
  ? Promise.resolve({ canceled: false, filePath: process.env.HANGUL_EDITOR_SAVE_TO + path.extname(opt.defaultPath) })
  : dialog.showSaveDialog(win, opt));

const KIND = { docx: '워드 문서', hwp: '한글 문서', hwpx: '한글 문서 (HWPX)' };
function saveOptions(name, ext, dir) {
  const base = dir && fs.existsSync(dir) ? dir : app.getPath('documents');
  return {
    title: '저장하기',
    defaultPath: path.join(base, `${name}.${ext}`),
    filters: [{ name: KIND[ext] || '문서', extensions: [ext] }],
  };
}

handle('save-file', async (_e, { name, ext, data, dir }) => {
  const r = await askSave(saveOptions(name, ext, dir));
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(data));
  return r.filePath;
});

// 한컴오피스 한글에게 형식 변환을 맡긴다 (docx ↔ hwp)
const PS_CONVERT = `param($src,$dst,$fmt)
$ErrorActionPreference = 'Stop'
$h = New-Object -ComObject HWPFrame.HwpObject
try {
  $h.RegisterModule('FilePathCheckDLL','FilePathCheckerModule') | Out-Null
  if (-not $h.Open($src,'','forceopen:true')) { throw 'open failed' }
  if (-not $h.SaveAs($dst,$fmt,'')) { throw 'save failed' }
  'OK'
} finally { $h.Quit() }
`;
const HWP_FORMAT = { hwp: 'HWP', hwpx: 'HWPX', docx: 'OOXML' };

const convertible = (from, to) => !!HWP_FORMAT[to] && /^(hwp|hwpx|docx)$/.test(from);

// 바이트를 받아 한글 프로그램으로 변환한 결과 바이트를 돌려준다
async function hancomConvert(data, from, to) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hangul-editor-'));
  const src = path.join(tmp, `source.${from}`);
  const script = path.join(tmp, 'convert.ps1');
  const tmpOut = path.join(tmp, `result.${to}`);
  try {
    fs.writeFileSync(src, Buffer.from(data));
    fs.writeFileSync(script, PS_CONVERT, 'utf8');
    const out = await new Promise((resolve, reject) => {
      execFile('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, src, tmpOut, HWP_FORMAT[to]],
        { windowsHide: true, timeout: 120000 },
        (err, stdout, stderr) => (err ? reject(new Error(err.killed ? '시간 초과' : (stderr || err.message).trim().split('\n')[0])) : resolve(stdout)));
    });
    if (!/OK/.test(out) || !fs.existsSync(tmpOut)) throw new Error('변환 실패');
    return fs.readFileSync(tmpOut);
  } finally {
    fs.rm(tmp, { recursive: true, force: true }, () => {});
  }
}

// 변환해서 파일로 저장 (저장 위치를 묻는다)
handle('convert', async (_e, { name, data, from, to, dir }) => {
  if (!convertible(from, to)) return { ok: false, error: '지원하지 않는 형식' };
  const r = await askSave(saveOptions(name, to, dir));
  if (r.canceled || !r.filePath) return { canceled: true };
  try {
    fs.writeFileSync(r.filePath, await hancomConvert(data, from, to));
    return { ok: true, path: r.filePath };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// 변환한 내용을 화면으로 돌려준다 (워드 문서를 한글 엔진으로 열 때)
handle('convert-bytes', async (_e, { data, from, to }) => {
  if (!convertible(from, to)) return { ok: false, error: '지원하지 않는 형식' };
  try {
    return { ok: true, data: await hancomConvert(data, from, to) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// 지금 문서를 임시 파일로 내보내 실제 한글 프로그램에서 열어 본다 (원본과 똑같은지 확인용)
handle('open-in-hangul', async (_e, { name, data }) => {
  try {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hangul-editor-view-'));
    const f = path.join(tmp, `${String(name || '문서').replace(/[\\/:*?"<>|]/g, '_')}.hwp`);
    fs.writeFileSync(f, Buffer.from(data));
    if (fs.existsSync(HWP2024)) {
      spawn(HWP2024, [f], { detached: true, stdio: 'ignore' }).unref();
      return { ok: true };
    }
    const err = await shell.openPath(f);
    return err ? { ok: false, error: '한글 프로그램을 찾지 못했습니다' } : { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});
