import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

@Component({
    selector: 'fd-ui-loader',
    templateUrl: './fd-ui-loader.html',
    styleUrl: './fd-ui-loader.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiLoaderComponent {
    private readonly translate = inject(TranslateService, { optional: true });
    protected readonly loadingLabel = this.translate === null ? signal('Loading') : this.translate.translate('COMMON.LOADING');
}
