import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, FormField, FormRoot, maxLength, readonly, required } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import {
    FdUiButtonComponent,
    FdUiCheckboxComponent,
    FdUiConfirmDialogComponent,
    FdUiDialogService,
    FdUiPreventUnloadDirective,
    FdUiSelectComponent,
    FdUiTextareaComponent,
} from 'fd-ui-kit';
import { firstValueFrom, map, type Observable, of, tap } from 'rxjs';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import type { AdminTemplateRevision } from '../../admin-template-history/contracts/history';
import { AdminTemplateHistoryComponent } from '../../admin-template-history/contracts/history';
import { AdminAiPromptContextComponent } from '../components/admin-ai-prompt-context';
import { AdminAiPromptVariablesComponent } from '../components/admin-ai-prompt-variables';
import { AdminAiPromptWorkbenchComponent } from '../components/admin-ai-prompt-workbench';
import { AdminAiPromptsFacade } from '../lib/admin-ai-prompts.facade';
import type { AdminAiPromptKey, AdminAiPromptScenario } from '../models/admin-ai-prompt-scenario';

const PROMPT_MAX_LENGTH = 4096;

@Component({
    selector: 'fd-admin-ai-prompts',
    imports: [
        FdUiPreventUnloadDirective,
        FdUiSelectComponent,
        FdUiCheckboxComponent,
        FdUiTextareaComponent,
        AdminTemplateHistoryComponent,
        FormField,
        FormRoot,
        TranslatePipe,
        FdUiButtonComponent,
        AdminLoadErrorComponent,
        AdminAiPromptWorkbenchComponent,
        AdminAiPromptVariablesComponent,
        AdminAiPromptContextComponent,
    ],
    templateUrl: './admin-ai-prompts.html',
    styleUrl: './admin-ai-prompts.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAiPromptsPageComponent {
    private readonly api = inject(AdminAiPromptsFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly translate = inject(TranslateService);
    private readonly loadVersion = signal(0);
    private readonly scenariosResource = rxResource({
        params: this.loadVersion,
        stream: ({ params }) =>
            this.api.getScenarios().pipe(
                tap(items => {
                    if (params === this.loadVersion()) {
                        this.items.set(items);
                        this.resetEditor();
                    }
                }),
            ),
    });
    protected readonly keys: AdminAiPromptKey[] = ['vision', 'text-parse', 'nutrition', 'product-label', 'weekly_nutrition_analysis'];
    protected readonly items = signal<AdminAiPromptScenario[]>([]);
    protected readonly key = signal<AdminAiPromptKey>('vision');
    protected readonly locale = signal('en');
    protected readonly weekly = computed(() => this.key() === 'weekly_nutrition_analysis');
    private readonly selected = computed(() => {
        const templateLocale = this.weekly() ? 'en' : this.locale();
        return this.items().find(item => item.key === this.key() && item.locale === templateLocale);
    });
    protected readonly loading = this.scenariosResource.isLoading;
    protected readonly failed = computed(() => this.scenariosResource.error() !== undefined);
    protected readonly saving = signal(false);
    protected readonly saveFailed = signal(false);
    protected readonly revisionConflict = signal(false);
    protected readonly saved = signal(false);
    protected readonly verifiedText = signal<string | null>(null);
    protected readonly formModel = signal({ promptText: '', isActive: false });
    private readonly baseline = signal(JSON.stringify(this.formModel()));
    private readonly dirty = computed(() => JSON.stringify(this.formModel()) !== this.baseline());
    protected readonly editor = computed(() => {
        const item = this.selected();
        if (item === undefined) {
            return;
        }
        const { promptText, isActive } = this.formModel();
        return { item, promptText: isActive ? promptText : item.inheritedPromptText };
    });
    protected readonly canApply = computed(
        () =>
            !this.loading() &&
            !this.revisionConflict() &&
            this.dirty() &&
            this.verifiedText() === this.editor()?.promptText &&
            !this.form().invalid(),
    );
    private readonly submitFormAsync = async (): Promise<void> => {
        await this.saveAsync();
    };
    protected readonly form = form(
        this.formModel,
        path => {
            required(path.promptText);
            readonly(path.promptText, { when: () => this.saving() });
            maxLength(path.promptText, PROMPT_MAX_LENGTH);
        },
        {
            submission: {
                action: this.submitFormAsync,
            },
        },
    );

    protected load(): void {
        this.loadVersion.update(version => version + 1);
    }
    protected reloadAfterConflict(): void {
        this.canLeave()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(allowed => {
                if (allowed) {
                    this.load();
                }
            });
    }
    protected selectScenario(key: AdminAiPromptKey, locale: string, localeSelect?: FdUiSelectComponent<string>): void {
        if (this.weekly() && key === this.key()) {
            this.locale.set(locale);
            return;
        }
        if (key === this.key() && locale === this.locale()) {
            return;
        }
        this.canLeave()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(allowed => {
                if (!allowed) {
                    localeSelect?.value.set(this.locale());
                    return;
                }
                this.key.set(key);
                this.locale.set(locale);
                this.saved.set(false);
                this.saveFailed.set(false);
                this.resetEditor();
            });
    }
    protected setCustom(active: boolean): void {
        this.formModel.update(value => ({ ...value, isActive: active }));
        this.verifiedText.set(null);
        this.saved.set(false);
    }
    private resetEditor(): void {
        this.revisionConflict.set(false);
        const item = this.selected();
        this.formModel.set({
            promptText: item?.template?.promptText ?? item?.promptText ?? '',
            isActive: item?.template?.isActive ?? false,
        });
        this.baseline.set(JSON.stringify(this.formModel()));
        this.verifiedText.set(null);
    }
    // Router canDeactivate calls this contract outside the component template.
    // eslint-disable-next-line local/prefer-protected-template-members -- Router canDeactivate invokes this public contract.
    public canLeave(): Observable<boolean> {
        if (this.saving()) {
            return of(false);
        }
        if (!this.dirty()) {
            return of(true);
        }
        return this.dialogs
            .open(FdUiConfirmDialogComponent, {
                size: 'sm',
                data: {
                    title: String(this.translate.instant('ADMIN_PROMPTS.UNSAVED_TITLE')),
                    message: String(this.translate.instant('ADMIN_PROMPTS.UNSAVED_MESSAGE')),
                    confirmLabel: String(this.translate.instant('ADMIN_PROMPTS.DISCARD')),
                },
            })
            .afterClosed()
            .pipe(map(result => result === true));
    }
    protected restoreRevision(revision: AdminTemplateRevision): void {
        this.formModel.set({ promptText: revision.textBody, isActive: revision.isActive });
        this.verifiedText.set(null);
        this.saved.set(false);
    }
    protected async saveAsync(): Promise<void> {
        const scenario = this.selected();
        if (scenario === undefined || !this.canApply() || this.saving()) {
            return;
        }
        this.saving.set(true);
        this.saveFailed.set(false);
        this.saved.set(false);
        try {
            await firstValueFrom(
                this.api
                    .save({
                        key: scenario.key,
                        locale: scenario.locale,
                        ...this.formModel(),
                        expectedRevision: scenario.template?.revision ?? null,
                    })
                    .pipe(takeUntilDestroyed(this.destroyRef)),
            );
            this.baseline.set(JSON.stringify(this.formModel()));
            this.verifiedText.set(null);
            this.saved.set(true);
            this.load();
        } catch (error) {
            if (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict) {
                this.revisionConflict.set(true);
            } else {
                this.saveFailed.set(true);
            }
        } finally {
            this.saving.set(false);
        }
    }
}
