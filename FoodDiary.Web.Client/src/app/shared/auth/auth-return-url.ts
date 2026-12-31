const AUTH_PATH = /^\/(?:auth|reset-password|verify-email|verify-pending|change-password-required|mobile)(?:[;/]|$)/u;

export function isAuthPath(path: string): boolean {
    return AUTH_PATH.test(path);
}

/** Only resume a local page. Auth steps and the public login landing would restart the flow. */
export function authReturnUrl(value: string | string[] | null | undefined): string | null {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/u.test(value)) {
        return null;
    }
    const url = new URL(value, 'https://fooddiary.invalid');
    let path: string;
    try {
        path = decodeURIComponent(url.pathname);
    } catch {
        return null;
    }
    if (path.startsWith('//') || path.includes('\\') || isAuthPath(path) || ['/', '/ru', '/ru/'].includes(path)) {
        return null;
    }
    return url.pathname + url.search + url.hash;
}
