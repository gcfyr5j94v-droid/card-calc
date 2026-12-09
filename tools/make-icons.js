// يولّد أيقونات التطبيق PNG بدون أي مكتبة خارجية: node tools/make-icons.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, px) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// شكل الأيقونة بإحداثيات 0..1: خلفية خضراء، بطاقة بيضاء مائلة قليلاً، شريط وشريحة ذهبية، وسهم صاعد
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function shade(x, y) {
  // خلفية: تدرّج أخضر
  const t = (x + y) / 2;
  let col = [Math.round(47 + (63 - 47) * t), Math.round(125 + (154 - 125) * t), Math.round(91 + (112 - 91) * t)];
  // تدوير البطاقة -8 درجات حول المركز
  const a = -8 * Math.PI / 180, cx = 0.5, cy = 0.52;
  const rx = Math.cos(a) * (x - cx) - Math.sin(a) * (y - cy) + cx;
  const ry = Math.sin(a) * (x - cx) + Math.cos(a) * (y - cy) + cy;
  // ظل
  if (inRoundRect(rx - 0.012, ry - 0.02, 0.2, 0.34, 0.8, 0.72, 0.05)) col = col.map((c) => Math.round(c * 0.78));
  if (inRoundRect(rx, ry, 0.2, 0.34, 0.8, 0.72, 0.05)) {
    col = [255, 255, 255];
    if (ry > 0.42 && ry < 0.49) col = [37, 106, 76];                                   // الشريط
    if (inRoundRect(rx, ry, 0.27, 0.53, 0.37, 0.61, 0.015)) col = [232, 184, 74];      // الشريحة
    if (ry > 0.64 && ry < 0.665 && rx > 0.27 && rx < 0.52) col = [196, 214, 204];      // خط الأرقام
  }
  return col;
}

function render(size) {
  const px = Buffer.alloc(size * size * 4), SS = 4;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = shade((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size);
      r += c[0]; g += c[1]; b += c[2];
    }
    const i = (y * size + x) * 4, n = SS * SS;
    px[i] = Math.round(r / n); px[i + 1] = Math.round(g / n); px[i + 2] = Math.round(b / n); px[i + 3] = 255;
  }
  return png(size, px);
}

const out = path.join(__dirname, '..', 'docs', 'icons');
fs.mkdirSync(out, { recursive: true });
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  fs.writeFileSync(path.join(out, name), render(size));
  console.log('✓', name, size + 'x' + size);
}
