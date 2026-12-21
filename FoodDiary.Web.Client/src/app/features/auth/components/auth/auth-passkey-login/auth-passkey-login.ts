import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { firstValueFrom } from 'rxjs';

import type { PasskeyOptions, PasskeyProof } from '../../../../../shared/auth/passkey.data';
import { PasskeyBrowserService } from '../../../../../shared/auth/passkey-browser.service';
import { getStringProperty } from '../../../../../shared/lib/unknown-value.utils';
import { AuthFlowFacade } from '../auth-lib/auth-flow.facade';

const AUTOFILL_HANDOFF_MS = 120_000;

@Component({
    selector: 'fd-auth-passkey-login',
    imports: [FdUiIconComponent, FdUiButtonComponent, TranslatePipe],
    templateUrl: './auth-passkey-login.html',
    styleUrl: '../auth-provider-label.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthPasskeyLoginComponent {
    private readonly browser = inject(PasskeyBrowserService);
    private readonly flow = inject(AuthFlowFacade);
    private readonly destroyRef = inject(DestroyRef);
    private pending: AbortController | null = null;
    private autofill: { started: number; options: Promise<PasskeyOptions> } | null = null;

    public readonly primary = input(false);
    public readonly disabled = input.required<boolean>();
    public readonly selected = output<PasskeyProof>();
    protected readonly prompting = signal(false);
    protected readonly message = signal<string | null>(null);

    public constructor() {
        afterNextRender(() => {
            void this.requestAsync(true);
        });
        effect(() => {
            if (this.disabled()) {
                this.pending?.abort();
                this.autofill = null;
                this.message.set(null);
            }
        });
        this.destroyRef.onDestroy(() => this.pending?.abort());
    }

    protected async requestAsync(conditional: boolean): Promise<void> {
        if (this.disabled() || this.prompting()) {
            return;
        }
        // An explicit click supersedes the background autofill request, even while its options are loading.
        this.pending?.abort();
        const attempt = new AbortController();
        this.pending = attempt;
        this.prompting.set(!conditional);
        this.message.set(null);
        const abort = attempt.signal;
        try {
            const proof = await this.readCredentialAsync(conditional, abort);
            if (proof !== null && !abort.aborted) {
                this.selected.emit(proof);
            }
        } catch (error: unknown) {
            if (!conditional && !abort.aborted) {
                this.message.set(passkeyErrorKey(error));
            }
        } finally {
            if (this.pending === attempt) {
                this.pending = null;
                this.autofill = null;
                this.prompting.set(false);
            }
        }
    }

    private async readCredentialAsync(conditional: boolean, abort: AbortSignal): Promise<PasskeyProof | null> {
        if (conditional && !(await this.browser.supportsAutofillAsync())) {
            return null;
        }
        abort.throwIfAborted();
        const options = await this.getOptionsAsync(conditional);
        abort.throwIfAborted();
        return this.browser.signInAsync(options, conditional, abort);
    }

    private async getOptionsAsync(conditional: boolean): Promise<PasskeyOptions> {
        const started = Date.now();
        if (!conditional && this.autofill !== null && started - this.autofill.started < AUTOFILL_HANDOFF_MS) {
            return this.autofill.options;
        }
        const options = firstValueFrom(this.flow.getPasskeyLoginOptions().pipe(takeUntilDestroyed(this.destroyRef)));
        this.autofill = conditional ? { started, options } : null;
        return options;
    }
}

function passkeyErrorKey(error: unknown): string {
    return getStringProperty(error, 'name') === 'NotAllowedError' ? 'AUTH.PASSKEY.CANCELLED' : 'AUTH.PASSKEY.FAILED';
}
