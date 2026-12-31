import { authReturnUrl, isAuthPath } from './auth-return-url';

export function telegramMiniAppReturnUrl(value: string | null): string | null {
    return authReturnUrl(value);
}

export function telegramMiniAppEntryUrl(href: string): string | null {
    const url = new URL(href);
    if (isAuthPath(url.pathname)) {
        return null;
    }
    const returnUrl = telegramMiniAppReturnUrl(url.pathname + url.search);
    const query = returnUrl === null ? '' : `?${new URLSearchParams({ returnUrl })}`;
    return `/auth/telegram${query}${url.hash}`;
}
