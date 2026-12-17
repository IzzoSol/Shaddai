'use strict';
/* tools/tests/world-agent-shelves.test.cjs — shelf detail pass (2026-12-05):
 * agent-building shelves are open frames with books seated on boards:
 * clarity shelfUnit, QUILL scriptorium side/back bookcases, floating swivel bookcases. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../../public/world-interiors.js'), 'utf8');
let n = 0;
function t(name, fn) { fn(); n++; console.log('  ok  ' + name); }

t('clarity shelfUnit is an open frame; books sit on board tops', () => {
  assert.ok(src.includes('agentroom-clarity-shelf-back') && src.includes('agentroom-clarity-shelf-upright') && src.includes('agentroom-clarity-shelf-bracket'), 'back panel, uprights and brackets present');
  assert.ok(src.includes('y + bh / 2'), 'book centres ride half-height above the board top');
  assert.ok(!src.includes("bx(7.6, 10.5, 1.6, x, 5.25, z, woodM, 'agentroom-clarity-shelf'"), 'solid shelf block retired');
});

t('QUILL side bookcases: open frames, boards inside the frame, books clear the board above', () => {
  assert.ok(src.includes('new THREE.BoxGeometry(0.25, ROOM_H - 1.5, 6.5)'), 'side back panels');
  assert.ok(src.includes('new THREE.BoxGeometry(2.3, 0.22, 6.3)'), 'side boards sized to the frame');
  assert.ok(src.includes('xSides[bkSide] + (bkSide === 0 ? 0.35 : -0.35)'), 'books inside the open frame');
  assert.ok(src.includes('0.72 + bkSeed * 0.4'), 'side book heights capped below the next board');
});

t('QUILL grand bookcase: books seated on divider tops inside an open frame', () => {
  assert.ok(src.includes('bbShelfY[bbS] + 0.14 + 2.2 * bbH * 0.5'), 'back books seated on divider tops');
  assert.ok(!src.includes('bbShelfY[bbS] + 1.55'), 'floating back-book offset retired');
  assert.ok(src.includes('new THREE.BoxGeometry(ROOM_W - 8, ROOM_H - 1, 0.25)'), 'grand bookcase back panel');
});

t('floating swivel bookcases carry boards under every row', () => {
  assert.ok(src.includes('centre spine panel, uprights, top/bottom rails, boards under each row'), 'open swivel frame present');
  assert.ok(src.includes('seatY + bh / 2'), 'swivel books seated on their boards');
});

console.log('\n' + n + ' passed, 0 failed');
