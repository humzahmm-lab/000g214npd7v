import { describe, expect, it, vi } from 'vitest';

vi.mock('../portrait-storage.js', () => ({ lookupCustomPortraitSrc: () => '' }));

import { blockToItems, tryRenderMarker } from '../renderer.js';

const PARTY = [
    'Ember (Grill Mom · Fire): 22/22 HP',
    '((XPBAR)) 335/343 Level 6',
    'Bond: ((PROGRESS)) 73/255',
    'Status: ((PILLS)) OK',
    'Outfit: ((FOLD)) red bandana, wet white crop top, denim cutoffs',
    'Looks: ((FOLD)) tall, {{auburn hair}}, amber eyes, freckles',
    'Vera (Clerk · Normal/Steel): 19/19 HP',
    '((XPBAR)) 77/125 Level 4',
    'Looks: ((HIDE)) black hair, grey eyes',
].join('\n');

describe('((FOLD))', () => {
    it('renders a collapsed dropdown labelled by the line label', () => {
        const html = tryRenderMarker('Looks: ((FOLD)) tall, auburn hair, amber eyes', 'PARTY');
        expect(html).toContain('<details class="rt-entity-sub-line rt-fold">');
        expect(html).not.toContain('<details open');
        expect(html).toContain('<summary class="rt-fold-summary">Looks</summary>');
        expect(html).toContain('tall, auburn hair, amber eyes');
    });

    it('stays inside each member\'s card instead of starting a new entry', () => {
        const items = blockToItems('PARTY', PARTY);
        expect(items).toHaveLength(2);
        expect(items[0]).toContain('Grill Mom');
        expect(items[0]).toContain('{{auburn hair}}');
        expect(items[0]).toContain('rt-fold');
        expect(items[1]).toContain('black hair, grey eyes');
    });
});
