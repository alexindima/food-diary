import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    linkedSignal,
    signal,
    type TemplateRef,
    viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
    FdUiIconComponent,
} from 'fd-ui-kit';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { AuthService } from '../../../../services/auth.service';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../shared/development/development-tools';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import { MS_PER_DAY } from '../../../../shared/lib/time.constants';
import type { AttentionSignal, AttentionSignalSettings, ClientSummary } from '../../../../shared/models/dietologist.data';
import type { UserId } from '../../../../shared/models/semantics/entity-id';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import {
    BulkRecommendationDialogComponent,
    BulkRecommendationDraft,
} from '../../dialogs/bulk-recommendation-dialog/bulk-recommendation-dialog';
import { DietologistFacade } from '../../lib/dietologist.facade';
import { DietologistClientCardComponent } from './dietologist-client-card/dietologist-client-card';
import {
    matchesFilter,
    type RosterFilter,
    rosterFilters,
    type RosterOrder,
    type RosterRow,
    rosterRows,
    visibleRows,
} from './dietologist-clients-lib/roster';
import { DietologistClientsListComponent } from './dietologist-clients-list/dietologist-clients-list';
import { DIETOLOGIST_CLIENTS_TOUR } from './dietologist-clients-tour';
import { RosterMessageComponent } from './roster-message';
import { restoredSettings, RosterSettingsComponent } from './roster-settings';

const SNOOZE_DAYS = 7;
const SNOOZE_DURATION = SNOOZE_DAYS * MS_PER_DAY;

@Component({
    selector: 'fd-dietologist-clients-page',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        PageBodyComponent,
        PageHeaderComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        FdPageContainerDirective,
        UserDateTimePipe,
        DietologistClientsListComponent,
        DietologistClientCardComponent,
    ],
    templateUrl: './dietologist-clients-page.html',
    styleUrl: './dietologist-clients-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DietologistClientsPageComponent {
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly facade = inject(DietologistFacade);
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly toast = inject(FdUiToastService);
    private readonly storage = inject(BrowserStorageService);
    private readonly owner = inject(AuthService).getUserId();
    private readonly settingsKey = `dietologist.signals.${this.owner}`;
    private readonly bulkDraft = new BulkRecommendationDraft();
    private readonly settings = signal(restoredSettings(this.owner !== null ? this.storage.getJson('local', this.settingsKey) : null));
    private readonly clientsResource = rxResource({ stream: () => this.facade.getMyClients() });
    protected readonly clients = computed(() =>
        this.clientsResource.hasValue() ? [...new Map(this.clientsResource.value().map(c => [c.userId, c])).values()] : [],
    );
    protected readonly loading = this.clientsResource.isLoading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.clientsResource.hasValue()));
    protected readonly loadError = computed(() => Boolean(this.clientsResource.error()));
    protected readonly locale = injectCurrentLanguage();
    private readonly attention = rxResource({ params: this.settings, stream: ({ params }) => this.facade.getAttentionSignals(params) });
    protected readonly attentionError = computed(() => Boolean(this.attention.error()));
    protected readonly attentionLoading = this.attention.isLoading;
    private readonly alerts = linkedSignal(() => (this.attention.hasValue() ? this.attention.value() : []));
    protected readonly filter = signal<RosterFilter>('all');
    protected readonly order = signal<RosterOrder>('priority');
    protected readonly search = signal('');
    private readonly rows = computed(() => rosterRows(this.clients(), this.alerts(), this.locale()));
    protected readonly visible = computed(() =>
        visibleRows(this.rows(), { filter: this.filter(), search: this.search(), order: this.order() }, this.locale()),
    );
    protected readonly counters = computed(() =>
        rosterFilters.map(item => ({ ...item, count: this.rows().filter(row => matchesFilter(row, item.id)).length })),
    );
    protected readonly selected = linkedSignal<RosterRow[], UserId | null>({
        source: this.visible,
        computation: (rows, previous) =>
            rows.find(row => row.client.userId === previous?.value)?.client.userId ?? rows[0]?.client.userId ?? null,
    });
    protected readonly preview = computed(() => this.visible().find(row => row.client.userId === this.selected()));
    protected readonly expanded = signal<UserId | null>(null);
    protected readonly showPreview = computed(() => this.expanded() === this.preview()?.client.userId);
    protected readonly signalsPending = computed(() => this.attentionError() || this.attentionLoading());
    protected readonly signalDialog = viewChild.required<TemplateRef<unknown>>('signalDialog');
    protected readonly currentAlert = signal<AttentionSignal | null>(null);
    protected readonly busy = signal(false);

    public constructor() {
        connectDevelopmentScreen({
            kind: 'dietologist-clients',
            read: () => ({
                loading: this.loading(),
                items: this.clients().map(client => ({ id: client.userId, permissions: client.permissions })),
            }),
            isDirty: () => this.bulkDraft.isDirty(),
            openEntityAsync: async id => {
                if (!this.clients().some(client => client.userId === id)) {
                    throw new DevelopmentToolError('Client ID is not in the current list.');
                }
                await this.router.navigate(['/dietologist/clients', id]);
            },
        });
    }
    protected retryLoad(): void {
        this.clientsResource.reload();
        this.retrySignals();
    }
    protected retrySignals(): void {
        this.attention.reload();
    }
    protected selectFilter(filter: RosterFilter): void {
        this.expanded.set(null);
        this.filter.set(filter);
    }
    protected reset(): void {
        this.search.set('');
        this.selectFilter('all');
    }
    protected select(client: ClientSummary): void {
        this.selected.set(client.userId);
        this.expanded.set(client.userId);
        this.focusOnMobile('fd-dietologist-client-card .back button');
    }
    protected returnToList(): void {
        this.expanded.set(null);
        this.focusOnMobile('fd-roster-item button[aria-pressed="true"]');
    }
    private focusOnMobile(selector: string): void {
        afterNextRender(
            () => {
                const control = this.host.nativeElement.querySelector<HTMLButtonElement>(selector);
                if (control !== null && control.getClientRects().length > 0) {
                    control.focus({ preventScroll: true });
                    control.scrollIntoView({ block: 'nearest' });
                }
            },
            { injector: this.injector },
        );
    }
    protected openClient(client: ClientSummary, section?: 'diary' | 'tasks'): void {
        const commands = ['/dietologist', 'clients', client.userId];
        if (section !== undefined) {
            void this.router.navigate(commands, { queryParams: { section } });
        } else {
            void this.router.navigate(commands);
        }
    }
    protected bulk(): void {
        this.dialogs.open(BulkRecommendationDialogComponent, { preset: 'form', data: { clients: this.clients(), draft: this.bulkDraft } });
    }
    protected write(row: RosterRow): void {
        this.dialogs
            .open(RosterMessageComponent, { preset: 'form', data: row })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(sent => {
                if (sent === true) {
                    this.clientsResource.reload();
                }
            });
    }
    protected configure(): void {
        this.dialogs
            .open<RosterSettingsComponent, AttentionSignalSettings, AttentionSignalSettings>(RosterSettingsComponent, {
                preset: 'form',
                data: this.settings(),
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(value => {
                if (value === undefined) {
                    return;
                }
                this.settings.set({ ...value });
                if (this.owner !== null) {
                    this.storage.setJson('local', this.settingsKey, value);
                }
            });
    }
    protected showSignal(alert: AttentionSignal): void {
        this.currentAlert.set(alert);
        this.dialogs
            .open(this.signalDialog(), { preset: 'confirm' })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(action => {
                this.currentAlert.set(null);
                if (action === 'Acknowledge' || action === 'Snooze') {
                    this.act(alert, action);
                }
            });
    }
    private act(alert: AttentionSignal, action: 'Acknowledge' | 'Snooze'): void {
        if (this.busy()) {
            return;
        }
        this.busy.set(true);
        const until = action === 'Snooze' ? new Date(Date.now() + SNOOZE_DURATION).toISOString() : null;
        this.facade
            .setAttentionSignalState(alert, action, until)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.busy.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.alerts.update(items => items.filter(item => item.id !== alert.id));
                    if (this.attentionLoading()) {
                        this.settings.update(value => ({ ...value }));
                    }
                    this.toast.success(
                        this.translate.instant(action === 'Snooze' ? 'ATTENTION.SNOOZE_SUCCESS' : 'ATTENTION.ACKNOWLEDGE_SUCCESS'),
                    );
                },
                error: () => this.toast.error(this.translate.instant('ATTENTION.ACTION_ERROR')),
            });
    }
    protected startDietologistClientsTour(force = true): void {
        this.tourService.start(this.localizedTour.build(DIETOLOGIST_CLIENTS_TOUR), { force });
    }
}
