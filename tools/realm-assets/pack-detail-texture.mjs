// Pack a PBR set (Material Maker export, ambientCG, Poly Haven ...) into one small detail map for the realm shaders:
//   R,G = tangent-space normal X,Y (OpenGL convention)   B = roughness      -> WebP
//   node pack-detail-texture.mjs --normal n.png --roughness r.png --size 512 --out ../../public/assets/realm-fx/name.webp
import sharp from 'sharp';
const a = process.argv.slice(2), arg = k => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
const size = +(arg('size') || 512), out = arg('out');
if (!arg('normal') || !arg('roughness') || !out) { console.error('usage: --normal <png|jpg> --roughness <png|jpg> [--size 512] --out <file.webp>'); process.exit(2); }
const n = await sharp(arg('normal')).resize(size, size).removeAlpha().raw().toBuffer();
const r = await sharp(arg('roughness')).resize(size, size).greyscale().raw().toBuffer();
const o = Buffer.alloc(size * size * 3);
for (let i = 0; i < size * size; i++) { o[i * 3] = n[i * 3]; o[i * 3 + 1] = n[i * 3 + 1]; o[i * 3 + 2] = r[i]; }
await sharp(o, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 88 }).toFile(out);
console.log('wrote', out);
