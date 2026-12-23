// rhwp 스튜디오 화면(index.html·print.html)에 콘텐츠 보안 정책(CSP)을 넣는다.
// 남이 만든 문서에서 스크립트가 끼어들어도 실행되지 않게 한다. patch-studio.mjs가 부른다.
import fs from 'node:fs';
import path from 'node:path';
export const STUDIO_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data: blob: https://cdn.jsdelivr.net",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob: https://cdn.jsdelivr.net",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');
export function addStudioCsp(dir) {
  for (const f of ['index.html', 'print.html']) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) continue;
    let h = fs.readFileSync(p, 'utf8');
    h = h.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/i, '');
    h = h.replace(/(<meta charset="UTF-8"\s*\/?>)/i, `$1\n  <meta http-equiv="Content-Security-Policy" content="${STUDIO_CSP}">`);
    fs.writeFileSync(p, h);
  }
}
if (process.argv[1] && process.argv[1].endsWith('studio-csp.mjs')) { addStudioCsp(process.argv[2] || 'public/studio'); console.log('스튜디오 CSP 넣음'); }
