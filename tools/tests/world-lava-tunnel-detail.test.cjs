// world-lava-tunnel-detail.test.cjs — pure plan + stubbed-THREE build guards (no GPU, no browser).
// Run from repo root after copying in: node tools/tests/world-lava-tunnel-detail.test.cjs
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const srcPath = path.join(__dirname, '..', '..', 'public', 'world-lava-tunnel-detail.js');
const src = fs.readFileSync(srcPath, 'utf8');

// Palette discipline: the ONLY hex colour literals in the module are the four directed colours.
const hexes = [...new Set((src.match(/0x[0-9A-Fa-f]{6}\b/g) || []).map(h => h.toUpperCase()))].sort();
assert.deepStrictEqual(hexes, ['0X00D4FF', '0X0B1020', '0XD4AF37', '0XFF2E9E'],
  'only obsidian/cyan/gold/magenta hex literals allowed, got ' + hexes.join(','));

// --- minimal THREE stub: exactly the API surface the module documents using ---
class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} }
class Color { constructor(hex){this.setHex(hex);} setHex(hex){this.r=((hex>>16)&255)/255;this.g=((hex>>8)&255)/255;this.b=(hex&255)/255;return this;}
  multiplyScalar(s){this.r*=s;this.g*=s;this.b*=s;return this;} }
class Euler { constructor(){this.x=this.y=this.z=0;} set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} }
class Quaternion { setFromEuler(){return this;} }
class Matrix4 { compose(){return this;} }
class Group { constructor(){this.children=[];this.position=new V3();this.rotation={y:0};this.parent=null;}
  add(o){o.parent=this;this.children.push(o);} remove(o){this.children=this.children.filter(c=>c!==o);o.parent=null;}
  traverse(fn){fn(this);this.children.forEach(c=>fn(c));} }
class Mesh extends Group { constructor(geo,mat){super();this.geometry=geo;this.material=mat;} }
class InstancedMesh extends Mesh { constructor(geo,mat,count){super(geo,mat);this.count=count;this.instanceMatrix={};this.mats=0;}
  setMatrixAt(){this.mats++;} }
class Points extends Mesh {}
class Geo { constructor(){this.attributes={};this.disposed=false;}
  setAttribute(n,a){this.attributes[n]=a;} dispose(){this.disposed=true;} }
class Mat { constructor(o){Object.assign(this,o||{}); if(o&&o.color!=null)this.color=new Color(o.color); this.disposed=false;}
  dispose(){this.disposed=true;} }
const THREE = { Group, Mesh, InstancedMesh, Points, Vector3:V3, Euler, Quaternion, Matrix4, Color,
  BoxGeometry:Geo, ConeGeometry:Geo, TorusGeometry:Geo, BufferGeometry:Geo,
  BufferAttribute:class{constructor(array,itemSize){this.array=array;this.itemSize=itemSize;}},
  MeshStandardMaterial:Mat, MeshBasicMaterial:Mat, PointsMaterial:Mat };

const build = require(srcPath);
assert.strictEqual(typeof build, 'function');
assert.strictEqual(build.palette.obsidian, 0x0B1020);
assert.strictEqual(build.palette.cyan, 0x00D4FF);
assert.strictEqual(build.palette.gold, 0xD4AF37);
assert.strictEqual(build.palette.magenta, 0xFF2E9E);

// --- pure plan: deterministic, bounded, centreline kept clear ---
const a = build.planLayout({ length: 120, width: 14, height: 9, seed: 7 });
const b = build.planLayout({ length: 120, width: 14, height: 9, seed: 7 });
assert.deepStrictEqual(a, b, 'same seed => identical plan');
assert.notDeepStrictEqual(a.cracks, build.planLayout({ seed: 8 }).cracks, 'seed changes scatter');
for (const k of ['lavaGold','lavaMagenta','cracks','embers','ribs','keystones','stalactites','guideLights','sleepers'])
  assert.ok(a[k].length > 0, k + ' populated');
assert.ok(Math.abs(a.lavaGold.length - a.lavaMagenta.length) <= 2, 'gold/magenta ribbons balanced');
assert.ok(a.cracks.every(c => Math.abs(c.x) >= 2.2 && c.z >= 0 && c.z <= 120), 'cracks off walkway, in bounds');
assert.ok(a.stalactites.every(s => Math.abs(s.x) >= 1.4 && s.y < 9), 'stalactites off centreline, under arch');
assert.ok(a.guideLights.every(g => Math.abs(Math.abs(g.x) - 6.75) < 1e-9 && g.y === 2.4), 'paired cyan wall guides');
assert.ok(a.sleepers.every((s,i,arr) => i === 0 || s.z > arr[i-1].z), 'sleepers monotone along +Z');
assert.ok(a.ribs.length === a.keystones.length, 'one keystone per rib');
// quality scales scatter, never structure spacing; junk opts clamp instead of throwing
assert.ok(build.planLayout({quality:'POTATO'}).embers.length < build.planLayout({quality:'ULTRA'}).embers.length);
assert.strictEqual(build.planLayout({quality:'POTATO'}).ribs.length, build.planLayout({quality:'ULTRA'}).ribs.length);
const junk = build.planLayout({ length: NaN, width: -5, height: 1e9, seed: 'x', quality: 'bogus' });
assert.strictEqual(junk.length, 120); assert.strictEqual(junk.width, 6); assert.strictEqual(junk.height, 24);

// --- opt-in: default OFF touches nothing; flag or enabled:true builds ---
const scene = new Group();
assert.strictEqual(build({ THREE, scene, search: '' }), null, 'default off');
assert.strictEqual(build({ THREE, scene, search: '?lavatunnel=0' }), null, '=0 stays off');
assert.strictEqual(scene.children.length, 0, 'off build adds nothing');
assert.strictEqual(build({ scene, enabled: true }), null, 'no THREE => null, no throw');

const api = build({ THREE, scene, enabled: true, anchor: { x: 10, y: 2, z: -30 }, yaw: 0.5, length: 120 });
assert.ok(api && api.group.name === 'world-lava-tunnel-detail');
assert.strictEqual(scene.children.length, 1);
assert.strictEqual(api.group.position.x, 10); assert.strictEqual(api.group.rotation.y, 0.5);
const names = api.group.children.map(c => c.name);
for (const n of ['lava-tunnel-lava-gold','lava-tunnel-lava-magenta','lava-tunnel-arch-ribs',
  'lava-tunnel-stalactites','lava-tunnel-guide-lights','lava-tunnel-sleepers',
  'lava-tunnel-rail-l','lava-tunnel-rail-r','lava-tunnel-embers'])
  assert.ok(names.includes(n), 'has ' + n);
assert.ok(api.stats.draws <= 12, 'instanced: <=12 draws, got ' + api.stats.draws);
const inst = api.group.children.filter(c => c instanceof InstancedMesh);
assert.ok(inst.every(m => m.mats === m.count), 'every instance matrix written');

// update: pulses without NaN, embers rise and wrap under the ceiling
api.update(0); api.update(0.05); const st = api.update(10);
assert.ok(st.embers > 0);
const emberPts = api.group.children.find(c => c.name === 'lava-tunnel-embers');
const posAttr = emberPts.geometry.attributes.position;
assert.ok(posAttr.needsUpdate === true);
for (let i = 1; i < posAttr.array.length; i += 3)
  assert.ok(isFinite(posAttr.array[i]) && posAttr.array[i] <= 9 * 0.85 + 0.001, 'ember y bounded');
api.update(NaN); // junk time must not throw

// URL opt-in path also builds; dispose removes + frees
const scene2 = new Group();
const api2 = build({ THREE, scene: scene2, search: '?map=v4&lavatunnel=1', length: 24 });
assert.ok(api2 && scene2.children.length === 1, '?lavatunnel=1 builds');
api2.dispose();
assert.strictEqual(scene2.children.length, 0, 'dispose removes group');
assert.ok(api2.group.children.every(c => !c.geometry || c.geometry.disposed), 'dispose frees geometries');

console.log('world-lava-tunnel-detail: all assertions passed',
  JSON.stringify(api.stats));
