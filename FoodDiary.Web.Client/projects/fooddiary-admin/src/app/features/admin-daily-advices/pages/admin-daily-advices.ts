import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiPaginationComponent,
} from 'fd-ui-kit';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { adminPageWithinTotal, navigateToAdminPage, restoreAdminPage } from '../../../shared/period/admin-pagination';
import { adminPage, firstAdminQueryValue } from '../../../shared/period/admin-query';
import { DailyAdviceGroupCardComponent } from '../components/daily-advice-group-card';
import { AdminDailyAdvicesFacade } from '../lib/admin-daily-advices.facade';
import { DAILY_ADVICE_IMPORT_EXAMPLE } from '../lib/daily-advice-import';

@Component({
    selector: 'fd-admin-daily-advices',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiPaginationComponent,
        AdminLoadErrorComponent,
        DailyAdviceGroupCardComponent,
    ],
    templateUrl: './admin-daily-advices.html',
    providers: [AdminDailyAdvicesFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminDailyAdvicesComponent {
    private readonly facade = inject(AdminDailyAdvicesFacade);
    private readonly document = inject(DOCUMENT);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);

    public readonly page = input(undefined, { transform: firstAdminQueryValue });
    protected readonly advices = this.facade.advices;
    protected readonly loading = this.facade.loading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.facade.hasAdvices()));
    protected readonly loadFailed = this.facade.loadFailed;
    protected readonly importing = this.facade.importing;
    protected readonly importError = this.facade.importError;
    protected readonly importResult = this.facade.importResult;
    protected readonly showAdvices = this.facade.hasAdvices;
    protected readonly pageSize = 25;
    protected readonly pageIndex = computed(
        () => adminPageWithinTotal(adminPage(this.page() ?? null), this.advices().length, this.pageSize) - 1,
    );
    protected readonly pageItems = computed(() =>
        this.advices().slice(this.pageIndex() * this.pageSize, (this.pageIndex() + 1) * this.pageSize),
    );

    public constructor() {
        effect(() => {
            if (!this.loading() && !this.loadFailed()) {
                restoreAdminPage(this.router, this.route, this.pageIndex() + 1, {
                    totalItems: this.advices().length,
                    pageSize: this.pageSize,
                });
            }
        });
    }

    protected goToPage(page: number): void {
        navigateToAdminPage(this.router, this.route, page + 1);
    }

    protected loadAdvices(): void {
        this.facade.loadAdvices();
    }

    protected downloadExample(): void {
        const url = URL.createObjectURL(new Blob([JSON.stringify(DAILY_ADVICE_IMPORT_EXAMPLE, null, 2)], { type: 'application/json' }));
        const anchor = this.document.createElement('a');
        anchor.href = url;
        anchor.download = 'fooddiary-daily-advices.example.json';
        anchor.click();
        URL.revokeObjectURL(url);
    }

    protected async importFileAsync(fileInput: HTMLInputElement): Promise<void> {
        const file = fileInput.files?.[0];
        if (file === undefined) {
            return;
        }
        fileInput.value = '';
        await this.facade.importFileAsync(file);
    }
}
