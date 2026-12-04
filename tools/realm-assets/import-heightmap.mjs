// Import an offline-authored heightmap into the realm terrain (public/assets/terrain/height16.bin + terrain.json).
// Intended for heightmaps sculpted in Godot with Terrain3D (export: Height -> R16/RAW 16-bit) or any tool that
// writes raw 16-bit little-endian samples. Optional --detail adds FastNoiseLite fBm micro-relief (metres).
//   node import-heightmap.mjs --in island.r16 --size 2048 --min -40 --max 620 [--detail 1.5] [--dry]
// The realm format (world-terrain-v4.js): raw Uint16 LE, row 0 = north, col 0 = west; h = min + v/65535*(max-min).
import fs from 'fs';
import path from 'path';
import FastNoiseLite from '../../public/vendor/fastnoise-lite-1.1.1/FastNoiseLite.js';
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
const HERE = path.dirname(new URL(import.meta.url).pathname), TER = path.resolve(HERE, '../../public/assets/terrain');
const inp = arg('in'), size = +(arg('size') || 2048), min = +arg('min'), max = +arg('max'), detail = +(arg('detail') || 0), dry = a.includes('--dry');
if (!inp || !isFinite(min) || !isFinite(max) || max <= min) { console.error('usage: --in <file.r16> --size <px> --min <m> --max <m> [--detail <m>] [--dry]'); process.exit(2); }
const buf = fs.readFileSync(inp);
if (buf.length !== size * size * 2) { console.error(`expected ${size * size * 2} bytes for ${size}x${size}, got ${buf.length}`); process.exit(2); }
const src = new Uint16Array(buf.buffer, buf.byteOffset, size * size), out = new Uint16Array(size * size);
const n = new FastNoiseLite(4242); n.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2); n.SetFractalType(FastNoiseLite.FractalType.FBm); n.SetFractalOctaves(5); n.SetFrequency(0.02);
for (let i = 0; i < out.length; i++) {
  let h = min + src[i] / 65535 * (max - min);
  if (detail) h += n.GetNoise(i % size, Math.floor(i / size)) * detail;
  out[i] = Math.max(0, Math.min(65535, Math.round((h - min) / (max - min) * 65535)));
}
const meta = JSON.parse(fs.readFileSync(path.join(TER, 'terrain.json'), 'utf8'));
meta.min_m = min; meta.max_m = max; meta.size_px = size;
if (dry) { console.log('dry run ok', { size, min, max, detail }); process.exit(0); }
fs.writeFileSync(path.join(TER, 'height16.bin'), Buffer.from(out.buffer));
fs.writeFileSync(path.join(TER, 'terrain.json'), JSON.stringify(meta, null, 1) + '\n');
console.log('terrain updated', { size, min, max, detail });
