import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiCardFooterDirective } from 'fd-ui-kit/card/fd-ui-card-footer.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { catchError, filter, finalize, type Observable, of, switchMap, takeUntil } from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { DietologistFacade } from '../../lib/dietologist.facade';
import { formatDietologistDate } from '../../lib/dietologist-date.utils';

type InvitationPageState = 'loading' | 'ready' | 'accepted' | 'declined' | 'expired' | 'revoked' | 'error';

@Component({
    selector: 'fd-dietologist-invitation-page',
    imports: [FdUiCardFooterDirective, TranslatePipe, FdUiButtonComponent, FdUiCardComponent, FdUiFormErrorComponent],
    templateUrl: './dietologist-invitation-page.html',
    styleUrl: './dietologist-invitation-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DietologistInvitationPageComponent {
    private readonly route = inject(ActivatedRoute);
    private readonly dietologistFacade = inject(DietologistFacade);
    private readonly navigationService = inject(NavigationService);
    private readonly authService = inject(AuthService);
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);

    public readonly invitationId = input<string>();
    private readonly currentLanguage = signal(this.resolveCurrentLanguage());

    private readonly invitationResource = rxResource({
        params: () => {
            const id = this.invitationId();
            return id !== undefined && id.length > 0 ? id : undefined;
        },
        stream: ({ params }) => this.dietologistFacade.getInvitationForCurrentUser(entityId<'dietologist-invitation'>(params)),
    });
    protected readonly invitation = computed(() => (this.invitationResource.hasValue() ? this.invitationResource.value() : null));
    private readonly actionState = linkedSignal<string | undefined, 'accepted' | 'declined' | null>({
        source: this.invitationId,
        computation: () => null,
    });
    private readonly actionErrorKey = linkedSignal<string | undefined, string | null>({
        source: this.invitationId,
        computation: () => null,
    });
    protected readonly state = computed<InvitationPageState>(() => {
        const invitation = this.invitation();
        if (invitation === null) {
            return this.errorMessage() === null ? 'loading' : 'error';
        }
        return this.actionState() ?? this.resolveState(invitation.status);
    });
    protected readonly errorMessage = computed(() => {
        this.currentLanguage();
        if (this.invitationResource.status() === 'idle') {
            return this.translateService.instant('DIETOLOGIST_INVITATION.ERROR_INVALID');
        }
        if (this.invitationResource.error() !== undefined) {
            return this.translateService.instant('DIETOLOGIST_INVITATION.ERROR_LOAD');
        }
        const key = this.actionErrorKey();
        return key === null ? null : this.translateService.instant(key);
    });
    protected readonly isSubmitting = signal(false);

    public constructor() {
        this.translateService.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.currentLanguage.set(this.resolveCurrentLanguage());
        });
    }

    protected readonly invitationDetails = computed<DietologistInvitationView | null>(() => {
        const invitation = this.invitation();
        if (invitation === null) {
            return null;
        }
        const language = this.currentLanguage();
        const displayName = [invitation.clientFirstName, invitation.clientLastName]
            .filter((value): value is string => value !== null && value.length > 0)
            .join(' ')
            .trim();

        return {
            displayName:
                displayName.length > 0
                    ? displayName
                    : (invitation.clientEmail ?? this.translateService.instant('ATTENTION.UNNAMED_CLIENT')),
            email: invitation.clientEmail,
            expiresDateLabel: formatDietologistDate(invitation.expiresAtUtc, language),
        };
    });

    protected accept(): void {
        const invitationId = this.invitation()?.invitationId;
        if (invitationId === undefined || invitationId.length === 0 || this.isSubmitting()) {
            return;
        }

        this.actionErrorKey.set(null);
        this.isSubmitting.set(true);
        this.dietologistFacade
            .acceptInvitationForCurrentUser(invitationId)
            .pipe(
                switchMap(() => this.authService.refreshSession().pipe(catchError(() => of(null)))),
                takeUntil(this.invitationChanged(invitationId)),
                finalize(() => {
                    this.isSubmitting.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.actionState.set('accepted');
                },
                error: () => {
                    this.actionErrorKey.set('DIETOLOGIST_INVITATION.ERROR_ACCEPT');
                },
            });
    }

    protected decline(): void {
        const invitationId = this.invitation()?.invitationId;
        if (invitationId === undefined || invitationId.length === 0 || this.isSubmitting()) {
            return;
        }

        this.actionErrorKey.set(null);
        this.isSubmitting.set(true);
        this.dietologistFacade
            .declineInvitationForCurrentUser(invitationId)
            .pipe(
                takeUntil(this.invitationChanged(invitationId)),
                finalize(() => {
                    this.isSubmitting.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.actionState.set('declined');
                },
                error: () => {
                    this.actionErrorKey.set('DIETOLOGIST_INVITATION.ERROR_DECLINE');
                },
            });
    }

    protected goToClients(): void {
        void this.navigationService.navigateToDietologistAsync();
    }

    protected goHome(): void {
        void this.navigationService.navigateToHomeAsync();
    }

    private invitationChanged(invitationId: string): Observable<unknown> {
        // The router emits params before updating inputs on a reused page.
        return this.route.paramMap.pipe(filter(params => params.get('invitationId') !== invitationId));
    }

    private resolveState(status: string): InvitationPageState {
        switch (status) {
            case 'Accepted': {
                return 'accepted';
            }
            case 'Declined': {
                return 'declined';
            }
            case 'Expired': {
                return 'expired';
            }
            case 'Revoked': {
                return 'revoked';
            }
            default: {
                return 'ready';
            }
        }
    }

    private resolveCurrentLanguage(): string {
        const current = this.translateService.getCurrentLang() as string | null | undefined;
        if (current !== null && current !== undefined && current.length > 0) {
            return current;
        }

        const fallback = this.translateService.getFallbackLang() as string | null | undefined;
        return fallback !== null && fallback !== undefined && fallback.length > 0 ? fallback : 'en';
    }
}

type DietologistInvitationView = {
    email: string | null;
    displayName: string;
    expiresDateLabel: string;
};
