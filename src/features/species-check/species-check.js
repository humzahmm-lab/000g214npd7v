// Species stat checker: corrects Stamina, stats, level and moves in [PARTY],
// [BENCHED PARTY] and [COMBAT] from species data supplied by the active game
// system (normally shipped inside a game cartridge as `speciesData`), so the
// tracker can't drift from the rules. It only touches entries whose species it
// recognises; everything else passes through unchanged.
//
// speciesData shape:
//   stages:      { "<species name>": { base: [Sta, All, Com, Tea, Wil, Spe], line: <learnset index> } }
//   learnsets:   [ { "<move name>": <level learned> } ]
//   moves:       { "<move name>": { type, pp } }
//   legendaries: { "<character name>": [Sta, All, Com, Tea, Wil, Spe] }

const STAT_LABELS = ['All', 'Com', 'Tea', 'Wil', 'Spe'];
const lc = (s) => String(s || '').trim().toLowerCase();

function indexData(data) {
    const stages = new Map(Object.entries(data.stages || {}).map(([k, v]) => [lc(k), v]));
    const moves = new Map(Object.entries(data.moves || {}).map(([k, v]) => [lc(k), v]));
    const learnsets = (data.learnsets || []).map(l => new Map(Object.entries(l).map(([k, v]) => [lc(k), v])));
    const legendaries = new Map(Object.entries(data.legendaries || {}).map(([k, v]) => [lc(k), v]));
    return { stages, moves, learnsets, legendaries };
}
const indexCache = new WeakMap();
function indexed(data) {
    if (!data || typeof data !== 'object' || !data.stages) return null;
    if (!indexCache.has(data)) indexCache.set(data, indexData(data));
    return indexCache.get(data);
}

export function calcStats(base, level, { shiny = false } = {}) {
    const bonus = shiny ? 10 : 0;
    const hp = Math.floor(base[0] * 2 * level / 100) + level + 10 + bonus;
    const others = base.slice(1).map(b => Math.floor(b * 2 * level / 100) + 5 + bonus);
    return { hp, others };
}

export function levelFromExp(exp) {
    let level = 1;
    while ((level + 1) ** 3 <= exp && level < 100) level++;
    return level;
}

const HEADER_RE = /^(\s*-?\s*)(.+?)\s*\(([^()]*)\):\s*(\d+)\s*\/\s*(\d+)(\s*HP\b.*)$/i;
const XP_RE = /^(\s*(?:\(\(XPBAR\)\)\s*)?)(\d+)\s*\/\s*(\d+)(\s+Level\s+)(\d+)(.*)$/i;

function identify(name, inside, dex) {
    const parts = inside.split('·').map(p => p.trim()).filter(Boolean);
    let species = null;
    let level = null;
    for (const p of parts) {
        const lv = p.match(/^Lv\.?\s*(\d+)$/i);
        if (lv) { level = Number(lv[1]); continue; }
        if (!species && dex.stages.has(lc(p))) species = dex.stages.get(lc(p));
    }
    const wild = parts.some(p => /^wild$/i.test(p));
    const legendaryBase = dex.legendaries.get(lc(name)) || dex.legendaries.get(lc(name.split(/\s+/)[0]));
    return { species, level, wild, legendaryBase };
}

function fixMoves(line, { learnset, level, dex, withPp }) {
    const m = line.match(/^(\s*Moves:\s*)(.*)$/i);
    if (!m) return line;
    const items = m[2].split(/\s+·\s+/).map(s => s.trim()).filter(Boolean);
    const kept = [];
    for (const item of items) {
        const mm = item.match(/^(.+?)\s*\(([^)]*)\)\s*(?:(\d+)\s*\/\s*(\d+))?\s*$/);
        const name = (mm ? mm[1] : item).trim();
        const info = dex.moves.get(lc(name));
        if (!info) continue;                                   // not a move in this game
        const taught = mm && /\b(TM|tutor|tutored)\b/i.test(mm[2]);   // e.g. "Body Press (Normal, TM)"
        const learnedAt = learnset ? learnset.get(lc(name)) : undefined;
        if (!taught && learnedAt !== undefined && learnedAt > level) continue; // too early for this level
        if (withPp && mm && mm[3] !== undefined && info.pp) {
            const cur = Number(mm[3]);
            const oldMax = Number(mm[4]);
            const max = info.pp;
            const pp = cur >= oldMax ? max : Math.min(cur, max);
            kept.push(`${name} (${mm[2]}) ${pp}/${max}`);
        } else {
            kept.push(item);
        }
    }
    if (!kept.length) return line;
    return `${m[1]}${kept.join(' · ')}`;
}

function fixEntry(lines, kind, dex) {
    const head = lines[0].match(HEADER_RE);
    if (!head) return lines;
    const [, lead, name, inside, curStr, maxStr, tail] = head;
    const who = identify(name.trim(), inside, dex);
    const text = lines.join('\n');
    if (/\bmega\b/i.test(inside)) return lines;

    let base = who.species ? who.species.base : null;
    const isLegendary = !base && !!who.legendaryBase;
    if (isLegendary) {
        if (kind === 'COMBAT') return lines;                   // Trainer Power applies in battle
        base = who.legendaryBase;
    }
    if (!base) return lines;
    if (kind === 'COMBAT' && !who.wild) return lines;          // only wild entries: trainers may boost theirs

    const out = [...lines];
    let level = who.level;
    if (kind !== 'COMBAT') {
        const xi = out.findIndex(l => XP_RE.test(l));
        if (xi < 0) return lines;
        const xm = out[xi].match(XP_RE);
        const exp = Number(xm[2]);
        level = levelFromExp(exp);
        out[xi] = `${xm[1]}${exp}/${(level + 1) ** 3}${xm[4]}${level}${xm[6]}`;
    }
    if (!level) return lines;

    const natured = /Nature:\s*(?!—|-|none\b)[A-Za-z]/i.test(text);
    const mother = /\bMother\b/.test(text);
    const shiny = /\bshiny\b/i.test(lines[0]) || /Info:[^\n]*\bshiny\b/i.test(text);
    const calc = calcStats(base, level, { shiny });

    if (!mother) {
        const oldMax = Number(maxStr);
        const cur = Number(curStr);
        const newCur = cur >= oldMax ? calc.hp : Math.min(cur, calc.hp);
        out[0] = `${lead}${name} (${inside}): ${newCur}/${calc.hp}${tail}`;
    }
    if (!natured) {
        const si = out.findIndex(l => /^\s*Stats:/i.test(l));
        if (si >= 0) {
            const old = out[si];
            const keepWil = mother ? (old.match(/Wil\s+(\d+)/i) || [])[1] : null;
            const vals = calc.others.map((v, i) => (i === 3 && keepWil ? Number(keepWil) : v));
            out[si] = `Stats: ${STAT_LABELS.map((l, i) => `${l} ${vals[i]}`).join(' · ')}`;
        }
    }
    if (!isLegendary) {
        const learnset = dex.learnsets[who.species.line];
        const mi = out.findIndex(l => /^\s*Moves:/i.test(l));
        if (mi >= 0) out[mi] = fixMoves(out[mi], { learnset, level, dex, withPp: kind !== 'COMBAT' });
    }
    return out;
}

function fixBlock(content, kind, dex) {
    const lines = content.split('\n');
    const out = [];
    let entry = null;
    const flush = () => { if (entry) { out.push(...fixEntry(entry, kind, dex)); entry = null; } };
    for (const line of lines) {
        if (HEADER_RE.test(line)) { flush(); entry = [line]; continue; }
        if (entry) entry.push(line); else out.push(line);
    }
    flush();
    return out.join('\n');
}

/**
 * Correct species-derived numbers in the memo's party, bench and combat blocks.
 * @param {string} memo
 * @param {object} speciesData the game's species data (see the shape above)
 * @returns {string}
 */
export function checkSpeciesSheets(memo, speciesData) {
    const dex = indexed(speciesData);
    if (!dex || !memo || typeof memo !== 'string') return memo;
    return memo.replace(/\[(PARTY|BENCHED PARTY|COMBAT)\]([\s\S]*?)\[\/\1\]/gi, (all, tag, content) => {
        const fixed = fixBlock(content, tag.toUpperCase(), dex);
        return `[${tag}]${fixed}[/${tag}]`;
    });
}
