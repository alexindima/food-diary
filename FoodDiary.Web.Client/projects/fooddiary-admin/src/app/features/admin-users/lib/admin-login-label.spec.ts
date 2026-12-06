import { describe, expect, it } from 'vitest';

import { adminLoginLabelKey } from './admin-login-label';

describe('adminLoginLabelKey', () => {
    it('recognizes common login values regardless of case', () => {
        expect(adminLoginLabelKey('Password', 'provider')).toBe('ADMIN_USER.LOGIN.PROVIDERS.PASSWORD');
        expect(adminLoginLabelKey('Mobile', 'device')).toBe('ADMIN_USER.LOGIN.DEVICES.MOBILE');
        expect(adminLoginLabelKey('Other', 'client')).toBe('ADMIN_USER.LOGIN.OTHER_CLIENT');
    });

    it.each([null, undefined, ''])('displays a placeholder for the missing value %j', value => {
        expect(adminLoginLabelKey(value, 'client')).toBe('-');
    });

    it('preserves browser names and unfamiliar provider identifiers', () => {
        expect(adminLoginLabelKey('Chrome', 'client')).toBe('Chrome');
        expect(adminLoginLabelKey('partner-sso', 'provider')).toBe('partner-sso');
    });
});
