import { computed, type Signal, signal } from '@angular/core';

const LABELS = {
    password: { show: 'AUTH.LOGIN.SHOW_PASSWORD', hide: 'AUTH.LOGIN.HIDE_PASSWORD' },
    confirmation: { show: 'AUTH.RESET.SHOW_CONFIRMATION', hide: 'AUTH.RESET.HIDE_CONFIRMATION' },
    current: { show: 'AUTH.REQUIRED_PASSWORD_CHANGE.SHOW_CURRENT', hide: 'AUTH.REQUIRED_PASSWORD_CHANGE.HIDE_CURRENT' },
} as const;

type PasswordVisibility = {
    readonly type: Signal<'password' | 'text'>;
    readonly icon: Signal<'visibility' | 'visibility_off'>;
    readonly labelKey: Signal<string>;
    readonly toggle: () => void;
};

export function createPasswordVisibility(kind: keyof typeof LABELS = 'password'): PasswordVisibility {
    const visible = signal(false);
    const labels = LABELS[kind];
    return {
        type: computed(() => (visible() ? 'text' : 'password')),
        icon: computed(() => (visible() ? 'visibility_off' : 'visibility')),
        labelKey: computed(() => (visible() ? labels.hide : labels.show)),
        toggle: (): void => {
            visible.update(value => !value);
        },
    };
}
