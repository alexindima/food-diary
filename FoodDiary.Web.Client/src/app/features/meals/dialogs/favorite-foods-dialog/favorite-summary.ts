import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { QUICK_MACROS } from '../../components/quick-meal-drawer/quick-meal-display';
import { FavoriteFoodsFacade } from '../../lib/favorites/favorite-foods.facade';

@Component({
    selector: 'fd-favorite-summary',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent, FdUiButtonComponent],
    templateUrl: './favorite-summary.html',
    styleUrl: './favorite-foods-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoriteSummaryComponent {
    protected readonly vm = inject(FavoriteFoodsFacade);
    protected readonly language = injectCurrentLanguage();
    public readonly apply = output();
    protected readonly expanded = signal(false);
    protected readonly macros = QUICK_MACROS;
    protected readonly remaining = computed(() => Math.abs(this.vm.remaining() ?? 0));
}
