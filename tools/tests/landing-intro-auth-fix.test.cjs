const fs=require('fs'),assert=require('assert');let n=0;const t=(name,fn)=>{fn();n++;console.log('ok',name)};
const home=fs.readFileSync('public/home.html','utf8'),lab=fs.readFileSync('public/lab-molecules.html','utf8'),auth=fs.readFileSync('backend/auth-service.js','utf8');
t('intro failsafe 8s not 30s',()=>{assert(home.includes('setTimeout(end,8000)'));assert(!home.includes('setTimeout(end,30000)'))});
t('descent waits for intro done',()=>{assert(home.includes('shd-intro-done'));assert(!home.includes('setTimeout(_triggerDescent, 1200)'))});
t('touch/small/low-mem skip WebGL intro',()=>{assert(home.includes('hover:none')&&home.includes('deviceMemory'))});
t('intro DPR/renderScale capped',()=>{assert(lab.includes('(BG||INTRO)?1:2'));assert(lab.includes('INTRO ? 0.7'))});
t('auth verifies password fail-closed',()=>{assert(auth.includes('signInWithPassword'));assert(auth.includes("if (!apiKey) throw"));assert(!auth.includes('we trust Firebase'))});
t('auth uid must match verified',()=>{assert(auth.includes('verified.localId !== uid'))});
const enter=fs.readFileSync('public/enter.html','utf8');t('enter intro 8s + THREE paused during intro',()=>{assert(enter.includes('setTimeout(end,8000)'));assert(enter.includes("getElementById('entryLoader')) return"))});console.log(n+'/7 pass');
