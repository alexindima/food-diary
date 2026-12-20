import type { Routes } from '@angular/router';

import { requiredPasswordChangeGuard } from './guards/required-password-change.guard';

export const authRoutes: Routes = [
    {
        path: 'auth/facebook/callback',
        loadComponent: async () => import('./pages/facebook-callback/facebook-callback').then(m => m.FacebookCallbackComponent),
        data: { shell: 'public', seo: { titleKey: 'AUTH.FACEBOOK.TITLE', noIndex: true } },
    },
    {
        path: 'auth/confirm-admin',
        loadComponent: async () => import('./pages/admin-confirmation/admin-confirmation').then(m => m.AdminConfirmationComponent),
        data: { shell: 'public', seo: { titleKey: 'AUTH.CONFIRM.TITLE', noIndex: true } },
    },
    {
        path: 'auth/telegram',
        loadComponent: async () => import('./pages/telegram-auth/telegram-auth').then(m => m.TelegramAuthComponent),
        data: { shell: 'public', seo: { titleKey: 'AUTH.TELEGRAM.TITLE', noIndex: true } },
    },
    {
        path: 'auth/telegram/callback',
        loadComponent: async () => import('./pages/telegram-auth/telegram-auth').then(m => m.TelegramAuthComponent),
        data: { shell: 'public', seo: { titleKey: 'AUTH.TELEGRAM.TITLE', noIndex: true } },
    },
    {
        path: 'mobile',
        redirectTo: 'mobile/login',
        pathMatch: 'full',
    },
    {
        path: 'mobile/login',
        loadComponent: async () => import('./pages/mobile-login/mobile-login').then(m => m.MobileLoginComponent),
        data: { shell: 'public', seo: { titleKey: 'SEO.AUTH_LOGIN', descriptionKey: 'SEO.AUTH_DESCRIPTION', noIndex: true } },
    },
    {
        path: 'verify-pending',
        loadComponent: async () =>
            import('./pages/email-verification-pending/email-verification-pending').then(m => m.EmailVerificationPendingComponent),
        data: { shell: 'public', seo: { titleKey: 'SEO.VERIFY_PENDING', noIndex: true } },
    },
    {
        path: 'verify-email',
        loadComponent: async () => import('./pages/email-verification/email-verification').then(m => m.EmailVerificationComponent),
        data: { shell: 'public', seo: { titleKey: 'SEO.VERIFY_EMAIL', noIndex: true } },
    },
    {
        path: 'change-password-required',
        canActivate: [requiredPasswordChangeGuard],
        loadComponent: async () =>
            import('./pages/required-password-change/required-password-change').then(m => m.RequiredPasswordChangeComponent),
        data: { shell: 'public', requiresSession: true, seo: { titleKey: 'SEO.RESET_PASSWORD', noIndex: true } },
    },
    {
        path: 'reset-password',
        loadComponent: async () => import('./pages/password-reset/password-reset').then(m => m.PasswordResetComponent),
        data: { shell: 'public', seo: { titleKey: 'SEO.RESET_PASSWORD', descriptionKey: 'SEO.RESET_PASSWORD_DESCRIPTION', noIndex: true } },
    },
];
