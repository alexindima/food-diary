import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import {
    APP_SURFACE_STYLES,
    APP_THEMES,
    APP_UI_STYLES,
    type AppSurfaceStyleName,
    type AppThemeName,
    type AppUiStyleName,
    DEFAULT_APP_THEME,
    DEFAULT_APP_UI_STYLE,
} from '../../../../../theme/app-theme.config';
import { AppearanceLandscapeComponent } from './appearance-landscape';

@Component({
    selector: 'fd-appearance-samples',
    imports: [AppearanceLandscapeComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './appearance-samples.html',
    styleUrl: './appearance-samples.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppearanceSamplesComponent {
    public readonly theme = input.required<AppThemeName | null>();
    public readonly uiStyle = input.required<AppUiStyleName | null>();
    public readonly surfaceStyle = input.required<AppSurfaceStyleName>();
    public readonly surfaceStyleSelected = output<AppSurfaceStyleName>();
    public readonly themeSelected = output<AppThemeName>();
    public readonly uiStyleSelected = output<AppUiStyleName>();

    protected readonly themes = APP_THEMES;
    protected readonly styles = APP_UI_STYLES;
    protected readonly surfaces = APP_SURFACE_STYLES.map(name => ({
        name,
        labelKey: `DASHBOARD.APPEARANCE.SURFACE_${name.toUpperCase()}`,
    }));
    protected readonly activeTheme = computed(() => this.theme() ?? DEFAULT_APP_THEME);
    protected readonly activeStyle = computed(() => this.uiStyle() ?? DEFAULT_APP_UI_STYLE);
    protected readonly hint = computed(() => `USER_MANAGE.SURFACE_HINT.${this.surfaceStyle().toUpperCase()}`);
}
