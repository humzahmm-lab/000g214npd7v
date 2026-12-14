import { describe, expect, it } from 'vitest';
import { findMemberSheet } from '../memo-processor.js';

const memo = `[PARTY]
- Ada (Server · Normal): 24/24 HP
((XPBAR)) 463/512 Level 7
Outfit: pink diner dress
Looks: ((FOLD)) honey-blonde ponytail, blue eyes
- Bea (Baker · Normal): 30/30 HP
((XPBAR)) 1000/1331 Level 10
Outfit: flour-dusted apron
Looks: ((FOLD)) red curls, green eyes
[/PARTY]

[BENCHED PARTY]
- Cleo (Singer · Electric): 30/30 HP
((XPBAR)) 1000/1331 Level 10
Status: Benched (box)
Looks: ((FOLD)) pink pigtails
[/BENCHED PARTY]`;

describe('portrait prompt uses only each character sheet', () => {
    it('finds a party member without their neighbours', () => {
        const sheet = findMemberSheet(memo, 'Bea');
        expect(sheet).toContain('red curls');
        expect(sheet).not.toContain('honey-blonde');
        expect(sheet).not.toContain('pink pigtails');
    });
    it('finds a benched member too', () => {
        expect(findMemberSheet(memo, 'Cleo')).toContain('pink pigtails');
    });
    it('returns nothing for someone who is not listed', () => {
        expect(findMemberSheet(memo, 'Dora')).toBe('');
    });
});
