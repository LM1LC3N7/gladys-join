// -----------------------------------------------------------------------------
// Generates cover.png (800×534, the store size): a violet gradient, a phone
// with two notification cards, and a dotted link from a small house. Plain
// Node (zlib), no dependency, no Join logo.
// Run: npm run cover
// -----------------------------------------------------------------------------
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const WIDTH = 800;
const HEIGHT = 534;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t))));
/** Antialiased coverage of a signed distance (negative inside). */
const inside = (distance) => Math.min(1, Math.max(0, 0.5 - distance));

/** Signed distance to a rounded rectangle centred on (cx, cy). */
function roundRect(x, y, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(x - cx) - halfW + radius;
  const qy = Math.abs(y - cy) - halfH + radius;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

/** Distance to the segment (ax, ay)-(bx, by). */
function segment(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

const DARK = [20, 18, 40];
const LIGHT = [60, 40, 110];
const PHONE = [28, 30, 44];
const SCREEN = [236, 240, 248];
const CARD = [255, 255, 255];
const ACCENT = [255, 152, 0];
const TEXT = [140, 150, 170];
const LINK = [255, 200, 120];

function pixel(x, y) {
  let color = mix(DARK, LIGHT, (x / WIDTH) * 0.6 + (y / HEIGHT) * 0.4);
  // A phone, right of centre, with its screen.
  const phone = roundRect(x, y, 500, 267, 130, 230, 34);
  color = mix(color, [0, 0, 0], inside(phone - 12) * 0.3);
  color = mix(color, PHONE, inside(phone));
  color = mix(color, SCREEN, inside(roundRect(x, y, 500, 267, 114, 208, 22)));
  // Two notification cards on the screen, each with a round icon and lines.
  for (const [cy, lines] of [
    [130, [120, 90]],
    [230, [100, 70]],
  ]) {
    const card = roundRect(x, y, 500, cy, 100, 40, 12);
    color = mix(color, [0, 0, 0], inside(card - 4) * 0.08);
    color = mix(color, CARD, inside(card));
    color = mix(color, ACCENT, inside(Math.hypot(x - 430, y - cy) - 18));
    for (const [i, w] of lines.entries()) {
      color = mix(color, TEXT, inside(roundRect(x, y, 462 + w / 2, cy - 10 + i * 20, w / 2, 6, 6)));
    }
  }
  // A dotted link from a small house, left, to the phone.
  const link = segment(x, y, 210, 270, 360, 200);
  const along = Math.hypot(x - 210, y - 270) % 22;
  color = mix(color, LINK, inside(link - 3) * (along < 12 ? 0.9 : 0));
  const roof = segment(x, y, 130, 280, 175, 240) - 6;
  const roof2 = segment(x, y, 175, 240, 220, 280) - 6;
  color = mix(color, LINK, Math.max(inside(roof), inside(roof2)));
  color = mix(color, LINK, inside(roundRect(x, y, 175, 310, 36, 30, 4)));
  color = mix(color, LIGHT, inside(roundRect(x, y, 175, 322, 11, 18, 2)));
  return color;
}
const raw = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
for (let y = 0; y < HEIGHT; y += 1) {
  const row = y * (WIDTH * 3 + 1);
  raw[row] = 0;
  for (let x = 0; x < WIDTH; x += 1) {
    const [r, g, b] = pixel(x, y);
    raw.set([r, g, b], row + 1 + x * 3);
  }
}

const header = Buffer.alloc(13);
header.writeUInt32BE(WIDTH, 0);
header.writeUInt32BE(HEIGHT, 4);
header[8] = 8; // bit depth
header[9] = 2; // RGB
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(new URL('../cover.png', import.meta.url), png);
console.log(`cover.png: ${WIDTH}×${HEIGHT}, ${png.length} bytes`);
