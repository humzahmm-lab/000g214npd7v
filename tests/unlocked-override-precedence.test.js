import { describe, expect, it } from 'vitest';
import { findActiveUnlockedBaseOverride, isEffectiveSectionEnabled } from '../src/state/section-enabled.js';

const ov = (id, scope, extra = {}) => ({ id, origin: 'unlocked_base', baseTag: 'rng_system', tag: 'rng_system', scope, enabled: true, content: id, ...extra });

describe('unlocked override precedence', () => {
    it('a chat-scoped override in use beats a global one listed earlier', () => {
        const library = [ov('global-d20', 'global', { _chatSetupMember: true }), ov('game-d100', 'chat', { _chatSetupMember: true })];
        expect(findActiveUnlockedBaseOverride(library, 'rng_system').id).toBe('game-d100');
    });

    it('falls back to the global override when this chat has no chat-scoped one', () => {
        const library = [ov('global-d20', 'global', { _chatSetupMember: true }), ov('game-d100', 'chat', { _chatSetupMember: false, enabled: false })];
        expect(findActiveUnlockedBaseOverride(library, 'rng_system').id).toBe('global-d20');
    });

    it('a freshly loaded chat override (no membership flag yet) counts as in use', () => {
        const library = [ov('global-d20', 'global', { _chatSetupMember: true }), ov('fresh', 'chat')];
        expect(findActiveUnlockedBaseOverride(library, 'rng_system').id).toBe('fresh');
    });

    it('a chat override this chat switched off disables the section instead of reviving the global one', () => {
        const settings = { syspromptModules: {}, customSyspromptLibrary: [ov('global-d20', 'global', { _chatSetupMember: true }), ov('off', 'chat', { _chatSetupMember: true, enabled: false })] };
        expect(isEffectiveSectionEnabled('rng_system', settings)).toBe(false);
    });
});
