import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, FormRoot } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiSelectComponent, FdUiStatusBadgeComponent } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { AdminFeaturesFacade } from '../lib/admin-features.facade';
import type { AdminFeature } from '../models/admin-feature';

@Component({
    selector: 'fd-admin-feature-card',
    imports: [FdUiButtonComponent, FdUiCardComponent, FdUiSelectComponent, FdUiStatusBadgeComponent, FormField, FormRoot, TranslatePipe],
    templateUrl: './admin-feature-card.html',
    styleUrl: './admin-feature-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminFeatureCardComponent {
    private readonly features = inject(AdminFeaturesFacade);
    private readonly localization = inject(AdminLocalizationService);
    private readonly destroyRef = inject(DestroyRef);

    public readonly feature = input.required<AdminFeature>();
    protected readonly name = computed(() => (this.localization.language() === 'ru' ? this.feature().nameRu : this.feature().nameEn));
    protected readonly description = computed(() =>
        this.localization.language() === 'ru' ? this.feature().descriptionRu : this.feature().descriptionEn,
    );
    protected readonly saving = signal(false);
    private readonly draft = linkedSignal(() => ({ mode: this.feature().mode }));
    protected readonly unchanged = computed(() => this.feature().mode === this.draft().mode);
    protected readonly saveFailed = linkedSignal({ source: this.draft, computation: () => false });
    private readonly saveAsync = async (): Promise<void> => {
        if (this.saving() || this.unchanged()) {
            return;
        }
        this.saving.set(true);
        this.saveFailed.set(false);
        try {
            await firstValueFrom(this.features.setMode(this.feature().key, this.draft().mode).pipe(takeUntilDestroyed(this.destroyRef)));
        } catch {
            this.saveFailed.set(true);
        } finally {
            this.saving.set(false);
        }
    };
    protected readonly form = form(
        this.draft,
        path => {
            disabled(path, { when: () => this.saving() });
        },
        { submission: { action: this.saveAsync } },
    );
}
