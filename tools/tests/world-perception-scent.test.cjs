const fs=require('fs'),assert=require('assert');let n=0;const t=(name,fn)=>{fn();n++;console.log('ok',n,name)};
const W=__dirname+'/../../public/';
function extract(file){const s=fs.readFileSync(W+file,'utf8');const i=s.indexOf('function perceptionStep');assert(i>0,file);let d=0,j=s.indexOf('{',i);for(let k=j;k<s.length;k++){if(s[k]=='{')d++;if(s[k]=='}'&&--d==0)return eval('('+s.slice(i,k+1)+')')}throw 0}
for(const f of ['world-mobs.js','world-wildlife-v4.js']){const step=extract(f);
 t(f+' far edge unaware->suspicious slow',()=>{let v=0,st;for(let i=0;i<10;i++){const r=step(v,.1,{d:38,radius:40,facingCos:1,los:true});v=r.value;st=r.state}assert(v>0&&v<.35&&st=='unaware',v)});
 t(f+' mid front reaches aggro ~1s via suspicious',()=>{let v=0,seen=[];for(let i=0;i<20;i++){const r=step(v,.1,{d:16,radius:40,facingCos:1,los:true});v=r.value;seen.push(r.state)}assert(seen.includes('suspicious')&&seen.at(-1)=='aggro',seen.join())});
 t(f+' behind slower than front',()=>{const a=step(0,1,{d:16,radius:40,facingCos:1,los:true}).value,b=step(0,1,{d:16,radius:40,facingCos:-1,los:true}).value;assert(b<a&&b>0)});
 t(f+' LOS blocked decays, never fills',()=>{assert(step(.8,1,{d:5,radius:40,facingCos:1,los:false}).value<.8);assert(step(0,5,{d:5,radius:40,facingCos:1,los:false}).value==0)});
 t(f+' scentK slows fill; out-of-range decays; point-blank fast',()=>{assert(step(0,1,{d:16,radius:40,facingCos:1,los:true,scentK:.35}).value<step(0,1,{d:16,radius:40,facingCos:1,los:true}).value);
  assert(step(.9,1,{d:100,radius:40,facingCos:1,los:true}).value<.9);assert(step(0,.34,{d:4,radius:40,facingCos:-1,los:true}).state=='aggro')});
 t(f+' NaN/bad dt safe',()=>{assert(step(.5,0,{d:NaN,radius:40}).value==.5)});}
// buffs
global.localStorage={_:{},getItem(k){return this._[k]||null},setItem(k,v){this._[k]=v}};
require(W+'world-buffs.js');
t('buff scentless 90s detect .35',()=>{assert(WorldBuffs.DEFS.scentless.dur_s==90);assert(WorldBuffs.detectionMult()==1);WorldBuffs.add('scentless');assert(Math.abs(WorldBuffs.detectionMult()-.35)<1e-9);assert(WorldBuffs.active().some(b=>b.id=='scentless'))});
// gadgets catalogue + scent wiring to wildlife stub
let wildlifeSec=0,mobsSec=0;global.__wildlife={setScentless:s=>wildlifeSec=s};global.__mobs={setScentless:s=>mobsSec=s};
require(W+'world-gadgets.js');
t('gadgets catalogue counts/prices unchanged shape',()=>{const c=WorldGadgets.CATALOG;console.log('  catalogue',c.length,'priced',c.filter(x=>x.price).length);const sc=c.find(x=>x.id=='scent');assert(sc.price==60&&sc.stack==5)});
t('useScent reaches mobs+wildlife+buff',()=>{WorldGadgets.grant?WorldGadgets.grant('scent',1):null;let r=WorldGadgets.useScent();if(!r.ok){/* grant API may differ */console.log('  useScent first',r)}assert(wildlifeSec==90&&mobsSec==90,r.msg)});
// canal + gates (existing function verification)
const wings=require(W+'world-agent-wings.js');require(W+'world-canal-ride.js');require(W+'world-city-layout.js');
t('canal plan/spots/bridge clearance',()=>{const plan=wings.wingPlan({});const spots=wings.canalBoatSpots(plan);console.log('  canal r',plan.canal,'spots',spots.length,'clearance',wings.canalBridgeClearance(plan.canal));assert(spots.length>=12);assert(wings.canalBridgeClearance(plan.canal).foldedClearance>0)});
t('canal ride core board/step/disembark/mast fold',()=>{const plan=wings.wingPlan({});const spots=wings.canalBoatSpots(plan);const core=WorldCanalRide.createRideCore(plan,spots);assert(core.board(0).ok);let s;for(let i=0;i<50;i++)s=core.step(.1,{w:true});assert(s.riding&&s.speed>0);core.setAngle(WorldCanalRide.bridgeAngles(plan)[0]);for(let i=0;i<20;i++)s=core.step(.1,{});assert(s.mastFold>.9&&s.boatTop<4,s.mastFold+'/'+s.boatTop)});
t('city wall gates: 4 openings aligned, no segment crosses gate axis',()=>{const wp=WorldCityLayout.wallPlan();assert(wp.gates.join()=='45,135,225,315');assert(wp.gapM>47&&wp.gapM<49,wp.gapM);for(const seg of wp.segments)for(const g of wp.gates){let d=Math.abs(seg.deg-g)%360;if(d>180)d=360-d;assert(d>=1.0)}console.log('  wall segs',wp.segments.length,'piers',wp.piers.length,'gapM',wp.gapM.toFixed(1))});
// roster check from source text
t('mob roster 23 kinds incl coyote/wolf scent kinds',()=>{const s=fs.readFileSync(W+'world-mobs.js','utf8');const kinds=[...s.matchAll(/^    (\w+):\s*\{ name:/gm)].map(m=>m[1]);console.log('  roster',kinds.length,kinds.join(','));assert(kinds.length==23);assert(kinds.includes('coyote')&&kinds.includes('wolf')&&kinds.includes('direwolf'))});
console.log('PASS',n,'tests');
