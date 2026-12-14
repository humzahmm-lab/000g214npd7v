import { describe, expect, it } from 'vitest';


import { mergeMemo } from '../memo-processor.js';

const sheet = (name, cls, status) => [
    `- ${name} (${cls}): 20/20 HP`,
    '((XPBAR)) 100/125 Level 4',
    'Bond: ((PROGRESS)) 70/255',
    'Stats: All 10 · Com 10 · Tea 10 · Wil 10 · Spe 10',
    'Moves: Grope (Normal) 35/35',
    'Info: Ability · Held: none',
    `Status: ${status}`,
].join('\n');

const PRIOR = `[TIME]
Current Time: 07:00 PM, 02/01/2026
[/TIME]

[PARTY]
${sheet('Edda', 'Captain · Normal', 'OK')}
[/PARTY]

[BENCHED PARTY]
${sheet('Ada', 'Server · Normal', 'Benched (PC Box 01)')}
${sheet('Bea', 'Baker · Normal', 'Benched (at the South Lane Day Care)')}
${sheet('Cleo', 'Singer · Electric', 'Benched (PC Box 01)')}
${sheet('Dora', 'Diver · Water', 'Benched (PC Box 01, Slot 03)')}
[/BENCHED PARTY]`;

describe('[BENCHED PARTY] rewrites never drop stored members', () => {
    it('keeps members the tracker left out of a rewritten list', () => {
        const ai = `[BENCHED PARTY]
- Ada (Server · Normal): Benched (PC Box 01)
- Cleo (Singer · Electric): Benched (PC Box 01)
[/BENCHED PARTY]`;
        const merged = mergeMemo(PRIOR, ai);
        for (const n of ['Ada', 'Bea', 'Cleo', 'Dora']) expect(merged).toContain(`- ${n} (`);
        expect(merged.match(/^Stats: /gm).length).toBe(5); // full sheets kept, including the two listed as one-liners
    });

    it('keeps everyone when a list is mixed with a [BENCH] command', () => {
        const prior = PRIOR.replace('[/PARTY]', `${sheet('Gale', 'Surfer · Water', 'OK')}\n[/PARTY]`);
        const ai = `[BENCHED PARTY]
- Ada (Server · Normal): Benched (PC Box 01)
[BENCH] Gale — auto-sent to the PC box (party full)
[/BENCHED PARTY]`;
        const merged = mergeMemo(prior, ai);
        const benched = merged.match(/\[BENCHED PARTY\]([\s\S]*?)\[\/BENCHED PARTY\]/)[1];
        for (const n of ['Ada', 'Bea', 'Cleo', 'Dora', 'Gale']) expect(benched).toContain(`- ${n} (`);
        expect(benched).not.toMatch(/\[BENCH\]/);
    });

    it('still lets a member leave the bench when written back into [PARTY]', () => {
        const ai = `[PARTY]
${sheet('Edda', 'Captain · Normal', 'OK')}
${sheet('Dora', 'Diver · Water', 'OK')}
[/PARTY]
[BENCHED PARTY]
- Ada (Server · Normal): Benched (PC Box 01)
- Bea (Baker · Normal): Benched (at the South Lane Day Care)
- Cleo (Singer · Electric): Benched (PC Box 01)
[/BENCHED PARTY]`;
        const merged = mergeMemo(PRIOR, ai);
        const benched = merged.match(/\[BENCHED PARTY\]([\s\S]*?)\[\/BENCHED PARTY\]/)[1];
        expect(benched).not.toContain('Dora');
        expect(merged.match(/\[PARTY\]([\s\S]*?)\[\/PARTY\]/)[1]).toContain('Dora');
    });
});

describe('caught while the party is full', () => {
    it('a full sheet written straight into [BENCHED PARTY] joins the box without dropping anyone', () => {
        const ai = `[BENCHED PARTY]
${sheet('Flora', 'Desperate Baker · Normal', 'Benched (caught on Route 2, sent to PC Box 01)')}
[/BENCHED PARTY]`;
        const merged = mergeMemo(PRIOR, ai);
        const benched = merged.match(/\[BENCHED PARTY\]([\s\S]*?)\[\/BENCHED PARTY\]/)[1];
        for (const n of ['Ada', 'Bea', 'Cleo', 'Dora', 'Flora']) expect(benched).toContain(`- ${n} (`);
        expect(benched.match(/^Stats: /gm)).toHaveLength(5);
    });
});

describe('[REMOVE] for members who are gone for good', () => {
    it('removes a departed member and keeps the rest', () => {
        const ai = `[BENCHED PARTY]
[REMOVE] Bea — sold to the the farm
[/BENCHED PARTY]`;
        const merged = mergeMemo(PRIOR, ai);
        const benched = merged.match(/\[BENCHED PARTY\]([\s\S]*?)\[\/BENCHED PARTY\]/)[1];
        expect(benched).not.toContain('Bea');
        for (const n of ['Ada', 'Cleo', 'Dora']) expect(benched).toContain(`- ${n} (`);
        expect(benched).not.toContain('[REMOVE]');
    });

    it('drops the block when the last stored member is removed', () => {
        const prior = `[BENCHED PARTY]\n${sheet('Ada', 'Server · Normal', 'Benched (PC Box 01)')}\n[/BENCHED PARTY]`;
        const merged = mergeMemo(prior, '[BENCHED PARTY]\n[REMOVE] Ada — released\n[/BENCHED PARTY]');
        expect(merged).not.toContain('BENCHED PARTY');
        expect(merged).not.toContain('NONE');
    });
});

describe('one-line bench entries without HP', () => {
    it('keeps each member as their own full sheet instead of gluing the line onto the entry above', () => {
        const ai = `[BENCHED PARTY]
${sheet('Ada', 'Server · Normal', 'Benched (PC Box 01)')}
${sheet('Bea', 'Baker · Normal', 'Benched (at the South Lane Day Care)')}
- Cleo (Singer · Electric): Benched (PC Box 01)
- Dora (Diver · Water): ((PILLS)) OK
${sheet('Gale', 'Surfer · Water', 'Benched (PC Box 01, Slot 07)')}
[/BENCHED PARTY]`;
        const merged = mergeMemo(PRIOR, ai);
        const bench = merged.match(/\[BENCHED PARTY\]([\s\S]*?)\[\/BENCHED PARTY\]/)[1];
        for (const n of ['Ada', 'Bea', 'Cleo', 'Dora', 'Gale']) expect(bench.match(new RegExp(`^- ${n} \\(`, 'gm'))?.length).toBe(1);
        expect(bench.match(/^Stats: /gm).length).toBe(5);
        expect(bench).not.toContain('((PILLS)) OK');
    });
});

describe('swaps between party and bench carry the whole sheet', () => {
    const full = (name, cls, exp, lv, looks, status = 'OK') => [
        `- ${name} (${cls}): 30/30 HP`, `((XPBAR)) ${exp} Level ${lv}`, 'Stats: All 10 · Com 10 · Tea 10 · Wil 10 · Spe 10',
        `Status: ${status}`, `Looks: ((FOLD)) ${looks}`].join('\n');
    const prior = `[PARTY]\n${full('Ada', 'Server · Normal', '500/512', 7, 'ponytail')}\n${full('Bea', 'Baker · Normal', '400/512', 7, 'bob cut')}\n[/PARTY]\n\n[BENCHED PARTY]\n${full('Cleo', 'Singer · Electric', '8000/9261', 20, 'long silver braid', 'Benched (box)')}\n[/BENCHED PARTY]`;

    it('a member swapped out of the party lands on the bench even if the tracker forgot them', () => {
        const ai = `[PARTY]\n${full('Cleo', 'Singer · Electric', '8000/9261', 20, 'long silver braid')}\n${full('Ada', 'Server · Normal', '500/512', 7, 'ponytail')}\n[/PARTY]\n\n[BENCHED PARTY]\n- Cleo (Singer · Electric): Unbenched\n[/BENCHED PARTY]`;
        const out = mergeMemo(prior, ai);
        const bench = out.match(/\[BENCHED PARTY\]([\s\S]*?)\[\/BENCHED PARTY\]/)[1];
        expect(bench).toContain('- Bea (Baker · Normal): 30/30 HP');
        expect(bench).toContain('Looks: ((FOLD)) bob cut');
        expect(bench).toMatch(/Status: Benched/);
    });

    it('[REMOVE] still lets a member leave for good', () => {
        const ai = `[PARTY]\n${full('Ada', 'Server · Normal', '500/512', 7, 'ponytail')}\n[/PARTY]\n\n[BENCHED PARTY]\n[REMOVE] Bea — sold\n[/BENCHED PARTY]`;
        expect(mergeMemo(prior, ai)).not.toContain('- Bea (');
    });

    it('a member taken off the bench keeps their stored Looks and EXP', () => {
        const ai = `[PARTY]\n${full('Cleo', 'Singer · Electric', '2744/3375', 14, 'short red hair')}\n${full('Ada', 'Server · Normal', '500/512', 7, 'ponytail')}\n${full('Bea', 'Baker · Normal', '400/512', 7, 'bob cut')}\n[/PARTY]`;
        const party = mergeMemo(prior, ai).match(/\[PARTY\]([\s\S]*?)\[\/PARTY\]/)[1];
        expect(party).toContain('((XPBAR)) 8000/9261 Level 20');
        expect(party).toContain('Looks: ((FOLD)) long silver braid');
        expect(party).not.toContain('short red hair');
    });
});
