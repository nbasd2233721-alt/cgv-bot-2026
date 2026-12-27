import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const DIST = resolve('dist');
mkdirSync(DIST, { recursive: true });

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome100', 'firefox100', 'safari15'],
  outfile: 'dist/cgv-bot.js',
  legalComments: 'none',
});
console.log('✓ dist/cgv-bot.js');

const loaderSource = readFileSync('loader.js', 'utf8');
const loaderMin = await build({
  stdin: { contents: loaderSource, loader: 'js' },
  bundle: false,
  minify: true,
  format: 'iife',
  write: false,
  legalComments: 'none',
});
const loaderCode = loaderMin.outputFiles[0].text.trim().replace(/\\n/g, '');
const bookmarklet = 'javascript:' + encodeURI(loaderCode);

const html = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>CGV 개인용 좌석 선택 보조</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body { font: 15px/1.6 -apple-system, BlinkMacSystemFont, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px; color: #222; }
h1 { font-size: 22px; margin: 0 0 16px; }
.drag { display: inline-block; padding: 12px 28px; background: #2457d6; color: #fff; text-decoration: none; border-radius: 8px; font-weight: bold; }
ol li { margin: 6px 0; }
.warn { background: #fff6e5; border-left: 3px solid #e90; padding: 10px 14px; margin: 16px 0; }
</style>
</head>
<body>
<h1>CGV 개인용 좌석 선택 보조</h1>
<p>아래 버튼을 Chrome 북마크바로 드래그해 설치하세요.</p>
<p><a class="drag" href="${bookmarklet}">🎬 CGV 좌석 선택 보조</a></p>
<h2>사용법</h2>
<ol>
<li>CGV 로그인 후 영화/회차/인원을 선택하고 좌석맵을 엽니다.</li>
<li>북마크바의 “CGV 좌석 선택 보조”를 클릭합니다.</li>
<li>현재 클릭 가능한 좌석을 선호 순서대로 선택합니다.</li>
<li>인원을 설정하고 “완료 (감시 시작)”을 누릅니다.</li>
<li>화면에 표시된 좌석 상태가 바뀌면 선호 좌석 조합을 확인합니다.</li>
<li>선택완료 후 좌석/인원을 확인하고 결제는 직접 진행합니다.</li>
</ol>
<div class="warn">이 도구는 CGV API를 호출하지 않습니다. 화면에 좌석 상태가 갱신되지 않으면 새 빈자리를 감지할 수 없습니다. 좌석 확보와 예매 성공을 보장하지 않습니다.</div>
</body>
</html>`;

writeFileSync(resolve(DIST, 'index.html'), html);
console.log('✓ dist/index.html');
console.log('✓ bookmarklet URL length:', bookmarklet.length);
