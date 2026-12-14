import { describe, expect, it } from 'vitest';
import { checkSpeciesSheets, calcStats, levelFromExp } from '../src/features/species-check/species-check.js';
import { activeSpeciesData } from '../memo-processor.js';

// A small made-up game: the real data ships inside a game cartridge.
const DATA = {
    stages: {
        'Apprentice': { base: [50, 40, 50, 55, 60, 40], line: 0 },
        'Ranger': { base: [50, 55, 45, 35, 45, 60], line: 1 },
        'Tide Diver': { base: [70, 65, 75, 60, 65, 65], line: 2 },
        'Squire': { base: [65, 65, 55, 55, 55, 55], line: 3 },
        'Homebody': { base: [50, 45, 45, 40, 45, 40], line: 3 },
    },
    learnsets: [
        { Soothe: 1, Wink: 5, Lull: 9, Mend: 14 },
        { Jab: 1, Lock: 5, Bump: 9, Brace: 14 },
        { Splash: 1, Jab: 4, Foam: 7, Drench: 11, Swat: 18 },
        { Jab: 1, Wink: 5, Bump: 9, Soothe: 14, Slam: 20 },
    ],
    moves: {
        Soothe: { pp: 20 }, Wink: { pp: 30 }, Lull: { pp: 10 }, Mend: { pp: 10 }, Jab: { pp: 35 }, Lock: { pp: 20 },
        Bump: { pp: 25 }, Brace: { pp: 20 }, Splash: { pp: 25 }, Foam: { pp: 20 }, Drench: { pp: 20 }, Swat: { pp: 20 },
        Slam: { pp: 15 }, Endure: { pp: 10 },
    },
    legendaries: { Marla: [95, 90, 90, 70, 85, 70] },
};
const block = (tag, body) => `[${tag}]\n${body}\n[/${tag}]`;
const check = (memo) => checkSpeciesSheets(memo, DATA);

describe('species stat checker', () => {
    it('uses the stat formulas', () => {
        expect(calcStats([50, 40, 50, 55, 60, 40], 6)).toEqual({ hp: 22, others: [9, 11, 11, 12, 9] });
        expect(levelFromExp(2330)).toBe(13);
        expect(levelFromExp(2744)).toBe(14);
        expect(levelFromExp(216)).toBe(6);
    });

    it('fixes a fresh catch: Stamina, stats, too-early moves and PP', () => {
        const out = check(block('BENCHED PARTY', [
            '- Ivy (Apprentice · Fairy/Normal): 23/23 HP',
            '((XPBAR)) 216/343 Level 6',
            'Bond: ((PROGRESS)) 50/255',
            'Stats: All 10 · Com 11 · Tea 12 · Wil 13 · Spe 9',
            'Moves: Soothe (Fairy) 40/40 · Wink (Normal) 30/30 · Lull (Fairy) 10/10 · Mend (Fairy) 10/10',
            'Status: Benched (box)',
            'Outfit: blue pinafore dress',
        ].join('\n')));
        expect(out).toContain('- Ivy (Apprentice · Fairy/Normal): 22/22 HP');
        expect(out).toContain('Stats: All 9 · Com 11 · Tea 11 · Wil 12 · Spe 9');
        expect(out).toContain('Moves: Soothe (Fairy) 20/20 · Wink (Normal) 30/30');
        expect(out).not.toContain('Lull');
        expect(out).toContain('Bond: ((PROGRESS)) 50/255');
        expect(out).toContain('Outfit: blue pinafore dress');
    });

    it('takes the level from EXP and keeps current Stamina below max', () => {
        const out = check(block('PARTY', [
            '- Rhea (Ranger · Fighting): 30/38 HP',
            '((XPBAR)) 2330/2744 Level 14',
            'Stats: All 20 · Com 17 · Tea 14 · Wil 17 · Spe 21',
            'Moves: Jab (Normal) 35/35 · Lock (Fighting) 20/20 · Bump (Normal) 25/25 · Brace (Fighting) 20/20',
        ].join('\n')));
        expect(out).toContain('((XPBAR)) 2330/2744 Level 13');
        expect(out).toContain('- Rhea (Ranger · Fighting): 30/36 HP');
        expect(out).toContain('Stats: All 19 · Com 16 · Tea 14 · Wil 16 · Spe 20');
        expect(out).not.toContain('Brace');
    });

    it('keeps moves marked TM or tutor, drops unmarked early moves and moves that do not exist', () => {
        const memo = block('PARTY', [
            '- Sable (Squire · Normal): 38/38 HP',
            '((XPBAR)) 2894/3375 Level 14',
            'Stats: All 20 · Com 18 · Tea 16 · Wil 15 · Spe 14',
            'Moves: Wink (Normal) 30/30 · Jab (Normal) 35/35 · Made Up (Normal) 15/15 · Slam (Normal, tutor) 15/15',
        ].join('\n'));
        const out = check(memo);
        expect(out).toContain('42/42 HP');
        expect(out).toContain('Slam (Normal, tutor) 15/15');
        expect(out).not.toContain('Made Up');
        expect(check(memo.replace('Slam (Normal, tutor)', 'Slam (Normal)'))).not.toContain('Slam');
    });

    it('uses a named character’s own base stats in the party', () => {
        const out = check(block('PARTY', [
            '- Marla (Gym Leader · Normal): 45/45 HP',
            '((XPBAR)) 5816/5832 Level 17',
            'Stats: All 33 · Com 33 · Tea 27 · Wil 32 · Spe 27',
        ].join('\n')));
        expect(out).toContain('- Marla (Gym Leader · Normal): 59/59 HP');
        expect(out).toContain('Stats: All 35 · Com 35 · Tea 28 · Wil 33 · Spe 28');
    });

    it('fixes wild enemies in [COMBAT] but leaves trainers and named characters alone', () => {
        const out = check(block('COMBAT', [
            'COMBAT ROUND 1',
            'Wren (Wild · Tide Diver · Water · Lv 16): 40/40 HP',
            'Moves: Splash (Water, 40, 100) · Swat (Dark, 60, 100)',
            'Stats: All 20 · Com 20 · Tea 20 · Wil 20 · Spe 20',
            'Marla (Gym Leader · Normal · Lv 16): 84/84 HP',
            'Stats: All 43 · Com 43 · Tea 35 · Wil 42 · Spe 35',
        ].join('\n')));
        expect(out).toContain('Wren (Wild · Tide Diver · Water · Lv 16): 48/48 HP');
        expect(out).toContain('Stats: All 25 · Com 29 · Tea 24 · Wil 25 · Spe 25');
        expect(out).not.toContain('Swat');
        expect(out).toContain('Marla (Gym Leader · Normal · Lv 16): 84/84 HP');
        expect(out).toContain('All 43 · Com 43');
    });

    it('adds the shiny bonus and leaves a Mother’s Stamina and Willpower alone', () => {
        const shiny = check(block('PARTY', ['- Gem (Homebody · Normal): 1/1 HP', '((XPBAR)) 125/216 Level 5', 'Info: Shiny', 'Stats: All 1 · Com 1 · Tea 1 · Wil 1 · Spe 1'].join('\n')));
        expect(shiny).toContain('Stats: All 19 · Com 19 · Tea 19 · Wil 19 · Spe 19');
        const mother = check(block('PARTY', ['- Mo (Homebody · Normal): 30/30 HP', '((XPBAR)) 125/216 Level 5', 'Info: Mother', 'Stats: All 1 · Com 1 · Tea 1 · Wil 99 · Spe 1'].join('\n')));
        expect(mother).toContain('30/30 HP');
        expect(mother).toContain('Wil 99');
    });

    it('leaves unknown species and games without data untouched', () => {
        const memo = block('PARTY', ['- Rowan (Healer · Human): 20/20 HP', '((XPBAR)) 10/100 Level 3', 'Stats: anything'].join('\n'));
        expect(check(memo)).toBe(memo);
        expect(checkSpeciesSheets(memo, null)).toBe(memo);
    });
});

describe('species data comes from the active game system', () => {
    it('only uses data from a game system switched on in this chat', () => {
        const on = { name: 'Dex', enabled: true, _chatSetupMember: true, speciesData: DATA };
        expect(activeSpeciesData({ gameSystems: [on] })).toBe(DATA);
        expect(activeSpeciesData({ gameSystems: [{ ...on, _chatSetupMember: false }] })).toBe(null);
        expect(activeSpeciesData({ gameSystems: [{ ...on, enabled: false }] })).toBe(null);
        expect(activeSpeciesData({ gameSystems: [{ name: 'Other', enabled: true }] })).toBe(null);
        expect(activeSpeciesData({ speciesStatCheck: false, gameSystems: [on] })).toBe(null);
    });
});
