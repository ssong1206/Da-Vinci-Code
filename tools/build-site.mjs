/**
 * 정적 호스팅(GitHub Pages 등)에 올릴 폴더 `site/`를 만든다.
 *   npm run build && npm run build:site
 * 서버 없이 열리는 사이트이므로, 싱글 플레이와 Firebase 온라인 플레이가 동작한다.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'site');

for (const needed of ['dist/tailwind.css', 'dist/firebase.js', 'node_modules/three/build/three.min.js']) {
  if (!existsSync(resolve(root, needed))) {
    console.error(`빌드 결과가 없습니다: ${needed}\n먼저 npm run build 를 실행하세요.`);
    process.exit(1);
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(resolve(out, 'dist'), { recursive: true });
mkdirSync(resolve(out, 'vendor'), { recursive: true });

cpSync(resolve(root, 'index.html'), resolve(out, 'index.html'));
cpSync(resolve(root, 'src'), resolve(out, 'src'), { recursive: true });
// 화면에 쓰는 그림만 복사한다 (assets/source 의 원본 시트는 제외)
for (const dir of ['characters', 'background']) cpSync(resolve(root, 'assets', dir), resolve(out, 'assets', dir), { recursive: true });
cpSync(resolve(root, 'dist/tailwind.css'), resolve(out, 'dist/tailwind.css'));
cpSync(resolve(root, 'dist/firebase.js'), resolve(out, 'dist/firebase.js'));
cpSync(resolve(root, 'node_modules/three/build/three.min.js'), resolve(out, 'vendor/three.min.js'));
writeFileSync(resolve(out, '.nojekyll'), '');

console.log(`site/ 준비 완료 → ${out}`);
