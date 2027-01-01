import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardFooterDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { AttentionSignal, ClientSummary } from '../../../../../shared/models/dietologist.data';
import { createClientValueFormatting, formatClientHeight } from '../../../lib/client-value-formatting';
import type { RosterRow } from '../dietologist-clients-lib/roster';

@Component({
    selector: 'fd-dietologist-client-card',
    imports: [
        FdUiCardFooterDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        TranslatePipe,
        FdUiCardComponent,
        CalendarDatePipe,
        UserDateTimePipe,
    ],
    templateUrl: './dietologist-client-card.html',
    styleUrl: './dietologist-client-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DietologistClientCardComponent {
    private readonly measurements = inject(MeasurementSystemService);
    private readonly translateService = inject(TranslateService);

    public readonly item = input.required<RosterRow>();
    public readonly busy = input(false);
    public readonly section = output<'diary' | 'tasks'>();
    public readonly write = output();
    public readonly back = output();
    public readonly signalSelected = output<AttentionSignal>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly response = computed(() => this.item().client.latestReply?.canComment === true);
    protected readonly chips = computed(() =>
        [
            this.displayHeight(),
            this.item().client.gender !== null ? this.translateService.instant(this.genderTranslationKey()) : null,
            this.item().client.activityLevel !== null ? this.translateService.instant(this.activityTranslationKey()) : null,
        ].filter(Boolean),
    );

    public readonly clientOpen = output<ClientSummary>();

    protected readonly displayHeight = computed(() => {
        const formatting = createClientValueFormatting(this.translateService.currentLang() ?? 'en', key =>
            this.translateService.instant(key),
        );
        return formatClientHeight(this.item().client.heightCm, this.measurements.system(), formatting);
    });

    protected openClient(): void {
        this.clientOpen.emit(this.item().client);
    }

    protected readonly genderTranslationKey = computed(() => {
        const normalized = this.item().client.gender?.toUpperCase() ?? '';
        const key = normalized === 'MALE' ? 'M' : normalized === 'FEMALE' ? 'F' : normalized;
        return `USER_MANAGE.GENDER_OPTIONS.${key}`;
    });

    protected readonly activityTranslationKey = computed(
        () => `USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.${this.item().client.activityLevel?.toUpperCase() ?? ''}`,
    );
}
