import { ChangeDetectionStrategy, Component, input, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardFooterDirective } from 'fd-ui-kit/card/fd-ui-card-footer.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';

@Component({
    selector: 'fd-hydration-card-actions',
    imports: [FdUiCardFooterDirective, TranslatePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './hydration-card-actions.html',
    styleUrl: './hydration-card-actions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HydrationCardActionsComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly canAdd = input.required<boolean>();
    public readonly isLoading = input.required<boolean>();
    public readonly amount = input.required<number>();
    public readonly confirmed = input.required<boolean>();
    public readonly addClick = output();
    public readonly customClick = output();
    public readonly previewChange = output<boolean>();
    public readonly custom = viewChild<FdUiButtonComponent>('custom');
    public readonly quick = viewChild<FdUiButtonComponent>('quick');
}
