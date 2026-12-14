/**
 * 배경 이미지 우하단의 생성 도구 워터마크(반짝 로고)를 지운다.
 *   node tools/assets/clean-background.mjs <입력> <출력> [x,y,w,h]
 * 지울 영역 바로 왼쪽의 같은 크기 조각을 복사해 가장자리를 부드럽게 섞는다 (어두운 바닥이라 티가 나지 않는다).
 * 기본 영역은 2000x1125 이미지의 우하단 로고 위치.
 */
import sharp from 'sharp';

const [input, output, region] = process.argv.slice(2);
if (!input || !output) {
  console.error('사용법: node tools/assets/clean-background.mjs <입력> <출력> [x,y,w,h]');
  process.exit(2);
}

const meta = await sharp(input).metadata();
const scale = meta.width / 2000;
// 기본 영역: 2000x1125 기준 로고(약 36x42px)보다 조금 큰 상자
const [x, y, w, h] = (region ? region.split(',').map(Number) : [1886, 1010, 56, 60]).map((v) => Math.round(v * scale));
const FEATHER = Math.max(4, Math.round(8 * scale));

const { data: full, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const IW = info.width;
const at = (px, py, c) => full[(py * IW + px) * 3 + c];

/** 후보 조각의 테두리가 지울 영역 테두리(바로 바깥 한 줄)와 얼마나 비슷한지 (작을수록 비슷) */
function ringScore(sx, sy) {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < w; i += 2) {
    for (const [dy, sdy] of [[-2, -2], [h + 1, h + 1]]) {
      for (let c = 0; c < 3; c++) sum += Math.abs(at(x + i, y + dy, c) - at(sx + i, sy + sdy, c));
      n += 3;
    }
  }
  for (let j = 0; j < h; j += 2) {
    for (const [dx, sdx] of [[-2, -2], [w + 1, w + 1]]) {
      for (let c = 0; c < 3; c++) sum += Math.abs(at(x + dx, y + j, c) - at(sx + sdx, sy + j, c));
      n += 3;
    }
  }
  return sum / n;
}

let best = { score: Infinity, sx: x - w - 20, sy: y };
for (let dy = -140; dy <= 40; dy += 4) {
  for (let dx = -160; dx <= 20; dx += 4) {
    const sx = x + dx;
    const sy = y + dy;
    // 지울 영역과 겹치거나 화면 밖이면 건너뜀
    if (sx < 4 || sy < 4 || sx + w + 4 >= IW || sy + h + 4 >= info.height) continue;
    if (Math.abs(dx) < w + 6 && Math.abs(dy) < h + 6) continue;
    const score = ringScore(sx, sy);
    if (score < best.score) best = { score, sx, sy };
  }
}
const srcLeft = best.sx;
const srcTop = best.sy;

// 가장자리가 부드럽게 사라지는 마스크
const mask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
     <defs><filter id="b"><feGaussianBlur stdDeviation="${FEATHER / 2}"/></filter></defs>
     <rect x="${FEATHER}" y="${FEATHER}" width="${w - FEATHER * 2}" height="${h - FEATHER * 2}" fill="#fff" filter="url(#b)"/>
   </svg>`
);
const alpha = await sharp(mask).greyscale().raw().toBuffer();
const patch = await sharp(input).extract({ left: srcLeft, top: srcTop, width: w, height: h }).removeAlpha().raw().toBuffer();

const rgba = Buffer.alloc(w * h * 4);
for (let i = 0; i < w * h; i++) {
  rgba[i * 4] = patch[i * 3];
  rgba[i * 4 + 1] = patch[i * 3 + 1];
  rgba[i * 4 + 2] = patch[i * 3 + 2];
  rgba[i * 4 + 3] = alpha[i];
}
const overlay = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();

await sharp(input)
  .composite([{ input: overlay, left: x, top: y }])
  .webp({ quality: 92, effort: 5 })
  .toFile(output);
console.log(`워터마크 영역(${x},${y} ${w}x${h}) 정리, 복사 원본(${srcLeft},${srcTop}) → ${output}`);
