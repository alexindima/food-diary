import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { environment } from '../../../../../../environments/environment';
import { scrollElementIntoView } from '../../../../../shared/ui/scroll/scroll-element-into-view';

@Component({
    selector: 'fd-premium-support-card',
    imports: [FdUiCardComponent, FdUiButtonComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './premium-support-card.html',
    styleUrl: '../../premium-access/premium-access-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumSupportCardComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly termsToggle = viewChild<FdUiButtonComponent>('termsToggle');
    public readonly openRequest = input(0);
    public readonly provider = input<string | null>(null);
    protected readonly expanded = signal(false);
    protected readonly terms = computed(() => {
        const provider = this.provider()?.toLowerCase();
        if (provider === 'telegramstars') {
            return 'PREMIUM_PAGE.STARS';
        }
        return provider === 'paddle' ? 'PREMIUM_PAGE.SUPPORT.PADDLE' : null;
    });
    protected readonly supportEmail = environment.supportEmail ?? 'admin@fooddiary.club';
    protected readonly supportEmailHref = `mailto:${this.supportEmail}`;

    public constructor() {
        effect(() => {
            if (this.openRequest() > 0) {
                this.expanded.set(true);
                this.termsToggle()?.focus();
                scrollElementIntoView(this.host.nativeElement);
            }
        });
    }
}
