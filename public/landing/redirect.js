// 예전 공유 링크(…/hangul-editor/#cloud=…)는 편집기로 바로 넘긴다
if (/^#cloud=/.test(location.hash)) location.replace('app.html' + location.hash);
