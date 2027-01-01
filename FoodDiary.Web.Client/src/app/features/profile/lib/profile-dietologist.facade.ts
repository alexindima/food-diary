import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, email, form, required } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, tap, timer } from 'rxjs';

import { translatedMessage } from '../../../shared/i18n/translated-message';
import { getRecordProperty } from '../../../shared/lib/unknown-value.utils';
import type { DietologistPermissions, DietologistRelationship } from '../../../shared/models/dietologist.data';
import { acceptCurrentResourceResult } from '../../../shared/state/resource-result';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../dietologist/contracts/relationship-actions';
import { ProfileManageFacade } from './profile-manage.facade';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from './user-manage.config';
import type { DietologistFormValues, DietologistPermissionChange, DietologistPermissionControlName } from './user-manage.types';
import {
    DIETOLOGIST_INVITATION_PRESETS,
    type DietologistInvitationPreset,
    getDietologistPermissions,
    mapDietologistRelationshipToForm,
} from './user-manage-dietologist-form.mapper';
import { createDietologistFormModel } from './user-manage-form.mapper';

const SAVED_FEEDBACK_MS = 1800;

function isRelationshipConflict(error: unknown): boolean {
    return error instanceof HttpErrorResponse && getRecordProperty(error, 'status') === HttpStatusCode.Conflict;
}

@Injectable()
export class ProfileDietologistFacade {
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toastService = inject(FdUiToastService);
    private readonly facade = inject(ProfileManageFacade);
    private readonly dietologistFacade = inject(DIETOLOGIST_RELATIONSHIP_ACTIONS);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    public readonly dietologistFormModel = signal<DietologistFormValues>(createDietologistFormModel());

    public readonly dietologistForm = form(this.dietologistFormModel, path => {
        required(path.email);
        email(path.email);
        disabled(path.email, {
            when: () => this.hasDietologistRelationship() || this.isLoadingDietologist() || this.isSavingDietologistRelationshipAction(),
        });
    });

    public readonly dietologistRelationship = this.facade.dietologistRelationship;

    private readonly dietologistErrorKey = signal<string | null>(null);
    public readonly dietologistError = translatedMessage(this.translateService, this.dietologistErrorKey);

    public readonly loadFailed = computed(() => this.dietologistErrorKey() === 'USER_MANAGE.DIETOLOGIST_LOAD_ERROR');
    private readonly savedRelationship = signal<DietologistRelationship | null>(null);
    public readonly permissionsSaved = computed(
        () => this.savedRelationship() !== null && this.savedRelationship() === this.dietologistRelationship(),
    );

    public readonly dietologistPermissions = signal<DietologistPermissions>(DEFAULT_DIETOLOGIST_PERMISSIONS);

    private readonly relationshipLoading = signal(false);
    private readonly relationshipRequest = signal<symbol | undefined>(undefined);
    private readonly relationshipResource = rxResource({
        params: this.relationshipRequest,
        stream: ({ params, abortSignal }) =>
            this.dietologistFacade.getRelationship().pipe(
                tap({
                    next: acceptCurrentResourceResult({ params, abortSignal }, this.relationshipRequest, relationship => {
                        this.relationshipLoading.set(false);
                        this.facade.setDietologistRelationship(relationship);
                        this.dietologistErrorKey.set(null);
                    }),
                    error: acceptCurrentResourceResult({ params, abortSignal }, this.relationshipRequest, () => {
                        this.relationshipLoading.set(false);
                        this.setDietologistError('USER_MANAGE.DIETOLOGIST_LOAD_ERROR');
                    }),
                }),
            ),
    });
    public readonly isLoadingDietologist = this.relationshipLoading.asReadonly();

    public readonly isSavingDietologistPermissions = signal(false);

    public readonly isSavingDietologistRelationshipAction = signal(false);

    public readonly isSavingDietologist = computed(
        () => this.isSavingDietologistPermissions() || this.isSavingDietologistRelationshipAction(),
    );

    public readonly hasDietologistRelationship = computed(() => this.dietologistRelationship() !== null);

    public readonly isDietologistPending = computed(() => this.dietologistRelationship()?.status === 'Pending');

    public readonly isDietologistConnected = computed(() => this.dietologistRelationship()?.status === 'Accepted');

    public readonly dietologistInviteEmailError = signal<string | null>(null);

    public watchDietologistRelationship(): void {
        effect(() => {
            this.syncDietologistFormFromRelationship(this.facade.dietologistRelationship());
        });
    }

    public watchDietologistFormChanges(): void {
        effect(() => {
            this.dietologistFormModel();
            this.updateDietologistPermissionsState();
            this.updateDietologistInviteEmailError();
        });
    }

    public inviteDietologist(): void {
        if (this.isSavingDietologist() || this.hasDietologistRelationship() || this.loadFailed() || this.dietologistForm().invalid()) {
            return;
        }

        this.cancelRelationshipRead();
        this.isSavingDietologistRelationshipAction.set(true);
        this.dietologistFacade
            .invite({
                dietologistEmail: this.dietologistFormModel().email,
                permissions: getDietologistPermissions(this.dietologistFormModel()),
            })
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isSavingDietologistRelationshipAction.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.toastService.success(this.translateService.instant('USER_MANAGE.DIETOLOGIST_INVITE_SUCCESS'));
                    this.loadDietologistRelationship();
                },
                error: () => {
                    this.setDietologistError('USER_MANAGE.DIETOLOGIST_INVITE_ERROR');
                },
            });
    }

    public applyInvitationPreset(preset: DietologistInvitationPreset): void {
        if (this.hasDietologistRelationship() || this.isLoadingDietologist() || this.isSavingDietologist() || this.loadFailed()) {
            return;
        }
        this.dietologistFormModel.update(current => ({ ...current, ...DIETOLOGIST_INVITATION_PRESETS[preset] }));
        this.updateDietologistPermissionsState();
    }

    public updateDietologistPermission(controlName: DietologistPermissionControlName, nextValue: boolean): void {
        if (this.isSavingDietologist() || this.loadFailed()) {
            return;
        }

        this.dietologistForm[controlName]().value.set(nextValue);
        this.updateDietologistPermissionsState();
        const relationship = this.dietologistRelationship();
        if (relationship !== null) {
            this.persistDietologistPermissions(relationship);
        }
    }

    public onDietologistPermissionChangeRequest(change: DietologistPermissionChange): void {
        this.updateDietologistPermission(change.controlName, change.value);
    }

    private persistDietologistPermissions(previous: DietologistRelationship): void {
        const invitationId = previous.invitationId;
        const nextPermissions = getDietologistPermissions(this.dietologistFormModel());
        this.dietologistErrorKey.set(null);
        this.cancelRelationshipRead();
        this.savedRelationship.set(null);
        this.isSavingDietologistPermissions.set(true);
        this.dietologistFacade
            .updatePermissions(invitationId, previous.permissions, nextPermissions)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isSavingDietologistPermissions.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    const relationship = this.dietologistRelationship();
                    if (relationship?.invitationId !== invitationId) {
                        return;
                    }

                    this.dietologistErrorKey.set(null);
                    const updated = { ...relationship, permissions: nextPermissions };
                    this.facade.setDietologistRelationship(updated);
                    this.savedRelationship.set(updated);
                    this.refreshPendingRelationshipRead();
                },
                error: (error: unknown) => {
                    const relationship = this.dietologistRelationship();
                    if (relationship?.invitationId !== invitationId) {
                        return;
                    }

                    this.syncDietologistFormFromRelationship(relationship);
                    this.setDietologistError('USER_MANAGE.DIETOLOGIST_PERMISSIONS_ERROR');
                    if (isRelationshipConflict(error)) {
                        this.loadDietologistRelationship();
                    }
                },
            });
    }

    public revokeDietologistRelationship(): void {
        const relationship = this.dietologistRelationship();
        if (relationship === null || this.isSavingDietologist() || this.loadFailed()) {
            return;
        }
        this.executeDietologistRevoke(relationship);
    }

    public updateDietologistInviteEmailError(): void {
        this.dietologistInviteEmailError.set(
            resolveSignalFormFieldError(this.dietologistForm.email, this.validationErrors, this.translateService),
        );
    }

    public loadDietologistRelationship(): void {
        this.relationshipLoading.set(true);
        this.relationshipRequest.set(Symbol());
    }
    private cancelRelationshipRead(): void {
        this.relationshipRequest.set(undefined);
        this.relationshipResource.set(undefined);
        this.relationshipLoading.set(false);
    }

    private refreshPendingRelationshipRead(): void {
        // A refresh started before the write was acknowledged may return an older relationship.
        if (this.isLoadingDietologist()) {
            this.loadDietologistRelationship();
        }
    }

    public syncDietologistFormFromRelationship(relationship: DietologistRelationship | null): void {
        const model = mapDietologistRelationshipToForm(relationship);
        this.dietologistForm().reset(model);
        this.dietologistPermissions.set(getDietologistPermissions(model));
    }

    public updateDietologistPermissionsState(): void {
        this.dietologistPermissions.set(getDietologistPermissions(this.dietologistFormModel()));
    }

    public setDietologistError(errorKey: string): void {
        this.dietologistErrorKey.set(errorKey);
    }

    private executeDietologistRevoke({ invitationId, status }: DietologistRelationship): void {
        const pending = status === 'Pending';
        this.cancelRelationshipRead();
        this.isSavingDietologistRelationshipAction.set(true);
        this.dietologistFacade
            .revokeRelationship(invitationId)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isSavingDietologistRelationshipAction.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    if (this.dietologistRelationship()?.invitationId !== invitationId) {
                        return;
                    }

                    this.toastService.info(
                        this.translateService.instant(
                            pending ? 'USER_MANAGE.DIETOLOGIST_CANCELLED' : 'USER_MANAGE.DIETOLOGIST_DISCONNECTED',
                        ),
                    );
                    this.facade.setDietologistRelationship(null);
                    this.dietologistErrorKey.set(null);
                    this.refreshPendingRelationshipRead();
                },
                error: (error: unknown) => {
                    if (this.dietologistRelationship()?.invitationId === invitationId) {
                        this.setDietologistError(
                            pending ? 'USER_MANAGE.DIETOLOGIST_CANCEL_ERROR' : 'USER_MANAGE.DIETOLOGIST_DISCONNECT_ERROR',
                        );
                        if (isRelationshipConflict(error)) {
                            this.loadDietologistRelationship();
                        }
                    }
                },
            });
    }

    public constructor() {
        effect(onCleanup => {
            if (this.savedRelationship() !== null) {
                const expiry = timer(SAVED_FEEDBACK_MS).subscribe(() => {
                    this.savedRelationship.set(null);
                });
                onCleanup(() => {
                    expiry.unsubscribe();
                });
            }
        });
        this.watchDietologistRelationship();
        this.watchDietologistFormChanges();
        this.updateDietologistInviteEmailError();
        this.translateService.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.updateDietologistInviteEmailError();
        });
    }
}
