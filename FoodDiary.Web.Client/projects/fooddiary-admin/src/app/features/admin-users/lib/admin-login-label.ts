const loginLabelKeys = {
    provider: new Map<string, string>([
        ['google', 'ADMIN_USER.LOGIN.PROVIDERS.GOOGLE'],
        ['password', 'ADMIN_USER.LOGIN.PROVIDERS.PASSWORD'],
        ['password-register', 'ADMIN_USER.LOGIN.PROVIDERS.REGISTER'],
        ['password-restore', 'ADMIN_USER.LOGIN.PROVIDERS.RESTORE'],
        ['password-reset', 'ADMIN_USER.LOGIN.PROVIDERS.RESET'],
        ['telegram', 'ADMIN_USER.LOGIN.PROVIDERS.TELEGRAM'],
        ['telegram-mini-app', 'ADMIN_USER.LOGIN.PROVIDERS.TELEGRAM_APP'],
        ['telegram-bot', 'ADMIN_USER.LOGIN.PROVIDERS.TELEGRAM_BOT'],
        ['telegram-login-widget', 'ADMIN_USER.LOGIN.PROVIDERS.TELEGRAM_WIDGET'],
        ['telegram-disconnect', 'ADMIN_USER.LOGIN.PROVIDERS.TELEGRAM_DISCONNECT'],
        ['admin-sso', 'ADMIN_USER.LOGIN.PROVIDERS.ADMIN_SSO'],
    ]),
    device: new Map<string, string>([
        ['desktop', 'ADMIN_USER.LOGIN.DEVICES.DESKTOP'],
        ['mobile', 'ADMIN_USER.LOGIN.DEVICES.MOBILE'],
        ['tablet', 'ADMIN_USER.LOGIN.DEVICES.TABLET'],
    ]),
    client: new Map<string, string>([['other', 'ADMIN_USER.LOGIN.OTHER_CLIENT']]),
};

export function adminLoginLabelKey(value: string | null | undefined, kind: keyof typeof loginLabelKeys): string {
    if (value === null || value === undefined || value === '') {
        return '-';
    }
    return loginLabelKeys[kind].get(value.toLowerCase()) ?? value;
}
