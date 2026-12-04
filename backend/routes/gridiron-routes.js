// GRIDIRON PROSPECT Backend Routes
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');

const SAVES_DIR = path.join(__dirname, '../data/gridiron-saves');

// SECURITY (sweep C3): `id` came straight from the request into path.join, so
// "../../backend/data/economy" overwrote the Sparks ledger / admins / keys and
// /load read any JSON on disk. Now: a strict id charset, a per-user directory,
// a resolved-path containment check, auth required, and a size cap.
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SAVES_ROOT = path.resolve(SAVES_DIR);
function userDir(uid) {
    const safe = require('crypto').createHash('sha256').update(String(uid)).digest('hex').slice(0, 32);
    return path.join(SAVES_ROOT, safe);
}
function safeSavePath(uid, id, suffix) {
    if (!ID_RE.test(String(id || ''))) { const e = new Error('invalid character id'); e.status = 400; throw e; }
    const dir = userDir(uid);
    const p = path.resolve(dir, String(id) + (suffix || '') + '.json');
    if (!p.startsWith(dir + path.sep)) { const e = new Error('invalid path'); e.status = 400; throw e; }
    return p;
}
const { softAuth, requireUser } = require('../auth-guard');
router.use(softAuth, requireUser, express.json({ limit: '256kb' }));

// Ensure saves directory exists
if (!fs.existsSync(SAVES_DIR)) {
    fs.mkdirSync(SAVES_DIR, { recursive: true });
}

// POST /api/gridiron/save — Save character
router.post('/save', (req, res) => {
    try {
        const character = req.body && typeof req.body === 'object' ? req.body : {};
        const characterId = character.id || 'char_' + Date.now();
        const filePath = safeSavePath(req.userId, characterId);
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, JSON.stringify({ ...character, id: characterId }, null, 2));

        res.json({
            success: true,
            id: characterId,
            message: 'Character saved'
        });
        console.log(`[GRIDIRON] Saved character: ${characterId}`);
    } catch (err) {
        console.error('[GRIDIRON] Save error:', err);
        res.status(err && err.status ? err.status : 500).json({ error: err && err.status ? err.message : 'gridiron error' });
    }
});

// GET /api/gridiron/load/:characterId — Load character
router.get('/load/:characterId', (req, res) => {
    try {
        const filePath = safeSavePath(req.userId, req.params.characterId);

        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ error: 'Character not found' });
        }

        const data = fs.readFileSync(filePath, 'utf8');
        const character = JSON.parse(data);

        res.json(character);
        console.log(`[GRIDIRON] Loaded character: ${req.params.characterId}`);
    } catch (err) {
        console.error('[GRIDIRON] Load error:', err);
        res.status(err && err.status ? err.status : 500).json({ error: err && err.status ? err.message : 'gridiron error' });
    }
});

// POST /api/gridiron/export-to-pro — Export character to PRO mode
router.post('/export-to-pro', (req, res) => {
    try {
        const character = req.body;

        // Create export package
        const exportData = {
            character: character,
            exportedAt: new Date().toISOString(),
            proModeLink: `/games/gridiron-pro.html?character=${character.id}`
        };

        // Save export
        const exportPath = safeSavePath(req.userId, character && character.id, '_export');
        fs.mkdirSync(path.dirname(exportPath), { recursive: true });
        fs.writeFileSync(exportPath, JSON.stringify(exportData, null, 2));

        res.json({
            success: true,
            proModeLink: exportData.proModeLink,
            message: 'Character exported to PRO mode'
        });
        console.log(`[GRIDIRON] Exported character to PRO: ${character.id}`);
    } catch (err) {
        console.error('[GRIDIRON] Export error:', err);
        res.status(err && err.status ? err.status : 500).json({ error: err && err.status ? err.message : 'gridiron error' });
    }
});

// GET /api/gridiron/difficulty/:city — Get difficulty modifiers
router.get('/difficulty/:city', (req, res) => {
    const cityNum = parseInt(req.params.city) || 1;
    const difficultyMults = [1.0, 1.2, 1.4, 1.6, 1.8];
    const mult = difficultyMults[cityNum - 1] || 1.8;

    res.json({
        city: cityNum,
        difficultyMultiplier: mult,
        judgeCount: 1 + (cityNum - 1),
        crowdIntensity: 0.2 + (cityNum * 0.15)
    });
});

module.exports = router;
