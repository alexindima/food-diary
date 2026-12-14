import { booleanAttribute, ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

import { FdUiIconComponent } from '../icon/fd-ui-icon';
import { FdUiInlineAlertActionsComponent } from './fd-ui-inline-alert-actions';

export type FdUiInlineAlertSeverity = 'info' | 'warning' | 'success' | 'danger';
export type FdUiInlineAlertAppearance = 'alert' | 'notice';

@Component({
    selector: 'fd-ui-inline-alert',
    imports: [FdUiIconComponent, FdUiInlineAlertActionsComponent],
    templateUrl: './fd-ui-inline-alert.html',
    styleUrl: './fd-ui-inline-alert.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'fd-ui-inline-alert',
        '[class.fd-ui-inline-alert--alert]': 'appearance() === "alert"',
        '[class.fd-ui-inline-alert--notice]': 'appearance() === "notice"',
        '[class.fd-ui-inline-alert--info]': 'severity() === "info"',
        '[class.fd-ui-inline-alert--warning]': 'severity() === "warning"',
        '[class.fd-ui-inline-alert--success]': 'severity() === "success"',
        '[class.fd-ui-inline-alert--danger]': 'severity() === "danger"',
    },
})
export class FdUiInlineAlertComponent {
    private readonly translate = inject(TranslateService, { optional: true });

    public readonly appearance = input<FdUiInlineAlertAppearance>('alert');
    public readonly severity = input<FdUiInlineAlertSeverity>('info');
    public readonly title = input('');
    public readonly message = input('');
    public readonly primaryActionLabel = input<string | null>(null);
    public readonly secondaryActionLabel = input<string | null>(null);
    public readonly dismissible = input(false, { transform: booleanAttribute });

    public readonly primaryAction = output();
    public readonly secondaryAction = output();
    public readonly dismiss = output();

    protected readonly dismissLabel =
        this.translate === null ? signal('Close notification') : this.translate.translate('COMMON.CLOSE_NOTIFICATION');
    protected readonly iconName = computed(() => {
        switch (this.severity()) {
            case 'warning': {
                return 'warning_amber';
            }
            case 'success': {
                return 'task_alt';
            }
            case 'danger': {
                return 'error';
            }
            case 'info': {
                return 'info';
            }
        }
    });

    protected readonly hasActions = computed(() => this.primaryActionLabel() !== null || this.secondaryActionLabel() !== null);
}
