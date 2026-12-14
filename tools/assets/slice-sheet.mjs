/**
 * 포즈 시트(마젠타 배경, 컷 여러 개)를 컷별 투명 WebP로 잘라 낸다.
 *
 *   node tools/assets/slice-sheet.mjs <시트.webp> <출력폴더> --names idle,thinking,cheer,... [옵션]
 *
 * 옵션
 *   --names a,b,c   읽는 순서(위→아래 줄, 왼→오른쪽)대로 붙일 파일 이름. 컷 수와 같아야 한다.
 *   --merge 35      이 픽셀 이내로 가까운 조각은 한 컷으로 묶는다 (몸에서 떨어진 카드 등)
 *   --min-area 8000 이보다 작은 조각은 버린다 (워터마크, 티끌)
 *   --ignore x,y,w,h  이 영역은 무시한다 (예: 우하단 워터마크). 여러 번 쓸 수 있다.
 *   --preview 파일   잘라 낸 결과를 어두운 배경에 늘어놓은 확인용 PNG
 *
 * 배경 제거: 마젠타(#FF00FF) 키잉 + 가장자리 마젠타 번짐 제거(despill).
 * 컷 수가 다르면 오류로 끝내고 무엇이 몇 개 나왔는지 알려 준다 (조용히 틀린 결과를 내지 않는다).
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

/* ------------------------------ 인자 ------------------------------ */
const args = process.argv.slice(2);
const positional = [];
const opt = { ignore: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) {
    const key = a.slice(2);
    const val = args[++i];
    if (key === 'ignore') opt.ignore.push(val.split(',').map(Number));
    else opt[key] = val;
  } else positional.push(a);
}
const [sheetPath, outDir] = positional;
if (!sheetPath || !outDir || !opt.names) {
  console.error('사용법: node tools/assets/slice-sheet.mjs <시트> <출력폴더> --names a,b,c [--merge 35] [--min-area 8000] [--ignore x,y,w,h] [--preview 파일.png]');
  process.exit(2);
}
const names = opt.names.split(',');
const MERGE = Number(opt.merge ?? 35);
const MIN_AREA = Number(opt['min-area'] ?? 8000);

/* ------------------------------ 키잉 ------------------------------ */
const { data, info } = await sharp(sheetPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = info;
const px = (i) => i * 4;

/** 마젠타 정도: min(R,B) - G. 순수 마젠타는 ~255, 털·옷·카드는 0 이하 */
const magenta = (i) => Math.min(data[px(i)], data[px(i) + 2]) - data[px(i) + 1];
const LO = 25; // 이보다 덜 마젠타면 완전 불투명
const HI = 110; // 이보다 마젠타면 완전 투명

const alpha = new Float32Array(W * H);
for (let i = 0; i < W * H; i++) {
  const m = magenta(i);
  alpha[i] = m <= LO ? 1 : m >= HI ? 0 : 1 - (m - LO) / (HI - LO);
}

const inIgnored = (x, y) => opt.ignore.some(([ix, iy, iw, ih]) => x >= ix && x < ix + iw && y >= iy && y < iy + ih);
const solid = new Uint8Array(W * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (alpha[i] > 0.5 && !inIgnored(x, y)) solid[i] = 1;
  }
}

/** 정사각형 팽창 (prefix sum, 반지름 r) */
function dilate(mask, r) {
  const tmp = new Uint8Array(W * H);
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const pre = new Int32Array(W + 1);
    for (let x = 0; x < W; x++) pre[x + 1] = pre[x] + mask[y * W + x];
    for (let x = 0; x < W; x++) tmp[y * W + x] = pre[Math.min(W, x + r + 1)] - pre[Math.max(0, x - r)] > 0 ? 1 : 0;
  }
  for (let x = 0; x < W; x++) {
    const pre = new Int32Array(H + 1);
    for (let y = 0; y < H; y++) pre[y + 1] = pre[y] + tmp[y * W + x];
    for (let y = 0; y < H; y++) out[y * W + x] = pre[Math.min(H, y + r + 1)] - pre[Math.max(0, y - r)] > 0 ? 1 : 0;
  }
  return out;
}

/* ------------------------------ 조각 찾기 ------------------------------ */
const grown = dilate(solid, Math.ceil(MERGE / 2));
const label = new Int32Array(W * H);
let count = 0;
const stack = [];
for (let s = 0; s < W * H; s++) {
  if (!grown[s] || label[s]) continue;
  count += 1;
  label[s] = count;
  stack.push(s);
  while (stack.length) {
    const p = stack.pop();
    const x = p % W;
    const y = (p - x) / W;
    if (x > 0 && grown[p - 1] && !label[p - 1]) (label[p - 1] = count), stack.push(p - 1);
    if (x < W - 1 && grown[p + 1] && !label[p + 1]) (label[p + 1] = count), stack.push(p + 1);
    if (y > 0 && grown[p - W] && !label[p - W]) (label[p - W] = count), stack.push(p - W);
    if (y < H - 1 && grown[p + W] && !label[p + W]) (label[p + W] = count), stack.push(p + W);
  }
}

const stats = Array.from({ length: count + 1 }, () => ({ area: 0, x0: W, y0: H, x1: -1, y1: -1 }));
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!solid[i]) continue;
    const st = stats[label[i]];
    st.area += 1;
    if (x < st.x0) st.x0 = x;
    if (x > st.x1) st.x1 = x;
    if (y < st.y0) st.y0 = y;
    if (y > st.y1) st.y1 = y;
  }
}

let pieces = stats
  .map((s, id) => ({ ...s, id }))
  .filter((s) => s.id > 0 && s.area >= MIN_AREA)
  .map((s) => ({ ...s, cy: (s.y0 + s.y1) / 2, cx: (s.x0 + s.x1) / 2 }));

if (pieces.length !== names.length) {
  console.error(`컷 수가 맞지 않습니다: 이름 ${names.length}개, 찾은 조각 ${pieces.length}개`);
  pieces.forEach((p) => console.error(`  - 조각 중심(${Math.round(p.cx)},${Math.round(p.cy)}) 크기 ${p.x1 - p.x0 + 1}x${p.y1 - p.y0 + 1} 면적 ${p.area}`));
  console.error('--merge(묶기 거리)나 --min-area, --ignore 를 조정해 보세요.');
  process.exit(1);
}

/* 읽는 순서: 세로로 가까운 것끼리 한 줄로 묶고, 줄 안에서는 왼쪽부터 */
pieces.sort((a, b) => a.cy - b.cy);
const rows = [];
for (const p of pieces) {
  const row = rows.find((r) => Math.abs(r.cy - p.cy) < 220);
  if (row) {
    row.items.push(p);
    row.cy = row.items.reduce((s, q) => s + q.cy, 0) / row.items.length;
  } else rows.push({ cy: p.cy, items: [p] });
}
rows.sort((a, b) => a.cy - b.cy);
const ordered = rows.flatMap((r) => r.items.sort((a, b) => a.cx - b.cx));

/* ------------------------------ 가장자리 번짐 제거 ------------------------------ */
// 투명한 곳 가까이(4px 이내)의 픽셀은 마젠타가 섞여 있다. 그 색을 버리고,
// 바로 안쪽의 "깨끗한" 픽셀들의 평균 색으로 덮어쓴다 (알파는 그대로). 본래 색(입 안쪽 분홍 등)은 안쪽이라 건드리지 않는다.
const transparent = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) transparent[i] = alpha[i] < 0.5 ? 1 : 0;
const band = dilate(transparent, 4); // 오염 가능 구역
const clean = new Uint8Array(W * H); // 안쪽의 깨끗한 픽셀
for (let i = 0; i < W * H; i++) clean[i] = alpha[i] > 0.98 && !band[i] ? 1 : 0;

/** 깨끗한 픽셀의 (r,g,b,개수)를 정사각형 창(반지름 R)에서 합산하는 적분 이미지 */
const R = 6;
const SW = W + 1;
const sums = [0, 1, 2, 3].map(() => new Float64Array(SW * (H + 1)));
for (let y = 0; y < H; y++) {
  let rowR = 0;
  let rowG = 0;
  let rowB = 0;
  let rowN = 0;
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (clean[i]) {
      rowR += data[px(i)];
      rowG += data[px(i) + 1];
      rowB += data[px(i) + 2];
      rowN += 1;
    }
    const o = (y + 1) * SW + (x + 1);
    const up = y * SW + (x + 1);
    sums[0][o] = sums[0][up] + rowR;
    sums[1][o] = sums[1][up] + rowG;
    sums[2][o] = sums[2][up] + rowB;
    sums[3][o] = sums[3][up] + rowN;
  }
}
function boxSum(k, x, y) {
  const x0 = Math.max(0, x - R);
  const y0 = Math.max(0, y - R);
  const x1 = Math.min(W, x + R + 1);
  const y1 = Math.min(H, y + R + 1);
  return sums[k][y1 * SW + x1] - sums[k][y0 * SW + x1] - sums[k][y1 * SW + x0] + sums[k][y0 * SW + x0];
}

function pixelOut(i) {
  let r = data[px(i)];
  let g = data[px(i) + 1];
  let b = data[px(i) + 2];
  if (band[i] && !clean[i]) {
    const x = i % W;
    const y = (i - x) / W;
    const n = boxSum(3, x, y);
    if (n > 0) {
      r = boxSum(0, x, y) / n;
      g = boxSum(1, x, y) / n;
      b = boxSum(2, x, y) / n;
    } else {
      const spill = Math.max(0, Math.min(r, b) - g); // 안쪽 색이 없는 아주 얇은 조각은 마젠타 성분만 뺀다
      r -= spill;
      b -= spill;
    }
  }
  return [Math.round(r), Math.round(g), Math.round(b), Math.round(alpha[i] * 255)];
}

/* ------------------------------ 저장 ------------------------------ */
mkdirSync(outDir, { recursive: true });
const PAD = 6;
const results = [];
for (let n = 0; n < ordered.length; n++) {
  const p = ordered[n];
  const x0 = Math.max(0, p.x0 - PAD);
  const y0 = Math.max(0, p.y0 - PAD);
  const x1 = Math.min(W - 1, p.x1 + PAD);
  const y1 = Math.min(H - 1, p.y1 + PAD);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const buf = Buffer.alloc(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = (y0 + y) * W + (x0 + x);
      const o = (y * cw + x) * 4;
      if (label[i] !== p.id) continue; // 다른 컷의 조각은 지운다
      const [r, g, b, a] = pixelOut(i);
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = a;
    }
  }
  const file = join(outDir, `${names[n]}.webp`);
  await sharp(buf, { raw: { width: cw, height: ch, channels: 4 } })
    .webp({ quality: 92, alphaQuality: 100, effort: 5 })
    .toFile(file);
  results.push({ name: names[n], file, width: cw, height: ch });
  console.log(`${names[n].padEnd(10)} ${String(cw).padStart(4)}x${String(ch).padEnd(4)} → ${file}`);
}

/* ------------------------------ 확인용 미리보기 ------------------------------ */
if (opt.preview) {
  const COLS = 4;
  const CELL_W = 480;
  const CELL_H = 400;
  const rowsN = Math.ceil(results.length / COLS);
  const layers = [];
  for (let n = 0; n < results.length; n++) {
    const r = results[n];
    const fitted = await sharp(r.file)
      .resize({ width: CELL_W - 30, height: CELL_H - 50, fit: 'inside' })
      .toBuffer();
    const meta = await sharp(fitted).metadata();
    const cx = (n % COLS) * CELL_W + Math.round((CELL_W - meta.width) / 2);
    const cy = Math.floor(n / COLS) * CELL_H + Math.round((CELL_H - 20 - meta.height) / 2);
    layers.push({ input: fitted, left: cx, top: cy });
    const label = `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL_W}" height="24"><text x="12" y="18" font-family="Helvetica" font-size="16" fill="#f5d48a">${r.name}  ${r.width}x${r.height}</text></svg>`;
    layers.push({ input: Buffer.from(label), left: (n % COLS) * CELL_W, top: Math.floor(n / COLS) * CELL_H + CELL_H - 26 });
  }
  await sharp({ create: { width: COLS * CELL_W, height: rowsN * CELL_H, channels: 3, background: '#2a1d12' } })
    .composite(layers)
    .png()
    .toFile(opt.preview);
  console.log(`미리보기: ${opt.preview} (${basename(sheetPath)})`);
}
