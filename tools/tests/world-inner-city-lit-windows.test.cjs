// Inner-city contract (2026-12-14 finish-3d lane): 6 agent buildings in a circle
// around SHADDAI centre, each with lit gold-trim windows; elevators/skybridges/
// marketplace wired in the real world; preview uses local vendor Three (no CDN).
const fs=require('fs'),path=require('path'),assert=require('assert');
const R=p=>fs.readFileSync(path.join(__dirname,'..','..',p),'utf8');
const b=R('public/world-buildings.js'),layout=R('public/world-layout.js'),
      main=R('public/SHADDAI-WORLD-3D.html'),prev=R('public/building-preview.html'),
      elev=R('public/world-elevators.js'),wings=R('public/world-agent-wings.js');
let n=0;const ok=(c,m)=>{assert(c,m);n++;console.log('ok',m)};
// 6 around 1, sacred radius
for(const code of ['NEXUS','QUILL','ORACLE','TURTLE','PIKADON','ZEROX'])
  ok(layout.includes(`code: '${code}'`),`sector ${code} in layout`);
ok(/radius: R/.test(layout)&&/var R = 340/.test(layout),'sacred radius R=340');
// signs Izzo reads in-world
for(const s of ["'PIKADON'","'LIBRARY'","'THE MUSEUM'","'ZEROX MARKETS'","'ORACLE'","'NEXUS HUB'"])
  ok(b.includes(s),`sign ${s}`);
// lit windows: generic 4 + Pikadon custom + Oracle custom = all 6
ok(b.includes("buildingCode === 'nexus-hub'")&&b.includes("buildingCode === 'library'")&&
   b.includes("buildingCode === 'museum'")&&b.includes("buildingCode === 'markets-exchange'"),
   'lit gold windows nexus/library/museum(Turtle)/markets(Zerox)');
ok((b.match(/0xffe6a8/g)||[]).length>=3,'warm lit panes Pikadon+Oracle+generic (>=3 sites)');
ok(!b.includes("'THE AEGIS'"),'Pikadon sign not THE AEGIS');
// marketplace centre + elevators/bridges + outer city wiring
ok(b.includes('_buildBazaarCenter'),'marketplace/bazaar centre built');
ok(main.includes('/world-buildings.js')&&main.includes('/world-elevators.js')&&main.includes('/world-agent-wings.js'),'main world loads buildings+elevators+wings');
ok(/skybridge/i.test(elev)&&/buildWorldElevators/.test(elev),'elevators+skybridges module present');
ok(wings.includes('inner-city-gateway')&&wings.includes('midBand'),'gateway + inner/outer mid-band present');
ok(R('public/world-main.js').includes('buildWorldClustersV4'),'outer city clusters wired in world-main');
// preview proof surface: local Three, labelled standalone, shot mode
ok(prev.includes('/vendor/three/three.module.js')&&!prev.includes('unpkg'),'preview local vendor Three, no CDN');
ok(prev.includes('SIM · STANDALONE · NOT LIVE'),'preview labelled SIM/standalone/not-live on surface');
ok(!prev.includes('CircleGeometry(900'),'preview ground is a plane, no disc staging');
ok(prev.includes("get('shot')"),'preview ?shot=1 single-frame proof mode');
// lane O night gold/emerald grade (2026-12-15): gold key + emerald rim, pastel
// diffuse compressed, signs tone-map-exempt, no help text in proof frame
ok(prev.includes('0xffc36b')&&prev.includes('0x2ee6a8'),'night grade gold key + emerald rim lights');
ok(prev.includes('applyNightGrade')&&prev.includes('m.toneMapped = false'),'night grade compresses diffuse, signs readable');
ok(prev.includes("querySelectorAll('#ui .h')[1]"),'shot frame hides help/debug text, keeps SIM chip');
// lane Q plaza/stall grade (2026-12-15): basalt paving on named plaza meshes,
// candy stall canopies -> jewel awning cloth, dark wood bodies, emerald trees
ok(prev.includes('applyPlazaGrade')&&prev.includes('centre-court-apron'),'plaza grade targets named apron/boulevard/bridge/wedge in place');
ok(prev.includes('_pavingTexture')&&prev.includes('bumpMap:paving'),'procedural basalt paving + bump, no flat brown');
ok(prev.includes('_awningTexture')&&prev.includes('Math.min(hsl.s,0.58)'),'stall canopies jewel-remapped with striped awning cloth');
ok(prev.includes('wedge-tree-canopy')&&prev.includes('flatShading:true'),'tree canopies deepened emerald, faceted');
console.log(`world-inner-city-lit-windows: ${n} pass, 0 fail`);
