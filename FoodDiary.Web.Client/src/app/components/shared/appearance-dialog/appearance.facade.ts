import { computed, inject, Injectable, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { finalize } from 'rxjs';

import { translatedMessage } from '../../../shared/i18n/translated-message';
import { UserFacade } from '../../../shared/lib/user.facade';
import { UpdateUserAppearanceDto } from '../../../shared/models/user.data';
import { ThemeService } from '../../../shared/theme/theme.service';
import {
    APP_SURFACE_STYLES,
    APP_THEMES,
    APP_UI_STYLES,
    type AppSurfaceStyleName,
    type AppThemeName,
    type AppUiStyleName,
    isAppSurfaceStyleName,
    isAppThemeName,
    isAppUiStyleName,
} from '../../../theme/app-theme.config';

export type AppearanceDialogData = {
    theme: AppThemeName;
    uiStyle: AppUiStyleName;
    persistence?: 'account' | 'local';
};

@Injectable()
export class AppearanceFacade {
    private readonly themeService = inject(ThemeService);
    private readonly userFacade = inject(UserFacade);
    private readonly translateService = inject(TranslateService);
    private readonly data = inject<AppearanceDialogData>(FD_UI_DIALOG_DATA);
    private readonly initialTheme = this.data.theme;
    private readonly initialUiStyle = this.data.uiStyle;
    private pendingPersist = false;

    public readonly persistenceHintKey =
        this.data.persistence === 'local' ? 'DASHBOARD.APPEARANCE.LOCAL_DEVICE_HINT' : 'DASHBOARD.APPEARANCE.SURFACE_DEVICE_HINT';

    public readonly themes = APP_THEMES.map(theme => ({
        ...theme,
        descriptionKey: `DASHBOARD.APPEARANCE.THEME_DESCRIPTION_${theme.name.toUpperCase()}`,
    }));
    public readonly uiStyles = APP_UI_STYLES.map(uiStyle => ({
        ...uiStyle,
        descriptionKey: `DASHBOARD.APPEARANCE.UI_STYLE_DESCRIPTION_${uiStyle.name.toUpperCase()}`,
    }));
    public readonly selectedTheme = signal<AppThemeName>(this.initialTheme);
    public readonly surfaceStyles = APP_SURFACE_STYLES.map(value => ({
        value,
        labelKey: `DASHBOARD.APPEARANCE.SURFACE_${value.toUpperCase()}`,
    }));
    public readonly selectedSurfaceStyle = signal<AppSurfaceStyleName>(this.themeService.surfaceStyle());
    public readonly persistedSurfaceStyle = signal<AppSurfaceStyleName>(this.themeService.surfaceStyle());
    public readonly surfaceDescriptionKey = computed(
        () => `DASHBOARD.APPEARANCE.SURFACE_DESCRIPTION_${this.selectedSurfaceStyle().toUpperCase()}`,
    );

    public readonly selectedUiStyle = signal<AppUiStyleName>(this.initialUiStyle);
    public readonly persistedTheme = signal<AppThemeName>(this.initialTheme);
    public readonly persistedUiStyle = signal<AppUiStyleName>(this.initialUiStyle);
    public readonly isSaving = signal(false);
    private readonly submitErrorKey = signal<string | null>(null);
    public readonly submitError = translatedMessage(this.translateService, this.submitErrorKey);
    public readonly hasChanges = computed(
        () =>
            this.selectedTheme() !== this.persistedTheme() ||
            this.selectedUiStyle() !== this.persistedUiStyle() ||
            this.selectedSurfaceStyle() !== this.persistedSurfaceStyle(),
    );

    public selectSurfaceStyle(value: string): void {
        if (!isAppSurfaceStyleName(value) || value === this.selectedSurfaceStyle()) {
            return;
        }

        this.selectedSurfaceStyle.set(value);
        this.themeService.setSurfaceStyle(value);
        this.submitErrorKey.set(null);
        this.persistSelection();
    }

    public selectTheme(theme: AppThemeName): void {
        if (this.selectedTheme() === theme) {
            return;
        }

        this.selectedTheme.set(theme);
        this.themeService.setTheme(theme);
        this.submitErrorKey.set(null);
        this.persistSelection();
    }

    public selectUiStyle(uiStyle: AppUiStyleName): void {
        if (this.selectedUiStyle() === uiStyle) {
            return;
        }

        this.selectedUiStyle.set(uiStyle);
        this.themeService.setUiStyle(uiStyle);
        this.submitErrorKey.set(null);
        this.persistSelection();
    }

    private persistSelection(): void {
        if (!this.hasChanges()) {
            return;
        }

        if (this.data.persistence === 'local') {
            this.persistedTheme.set(this.selectedTheme());
            this.persistedUiStyle.set(this.selectedUiStyle());
            this.persistedSurfaceStyle.set(this.selectedSurfaceStyle());
            return;
        }

        if (this.isSaving()) {
            this.pendingPersist = true;
            return;
        }

        const requestedTheme = this.selectedTheme();
        const requestedUiStyle = this.selectedUiStyle();
        const requestedSurfaceStyle = this.selectedSurfaceStyle();
        this.isSaving.set(true);

        this.userFacade
            .updateAppearance(
                new UpdateUserAppearanceDto({ theme: requestedTheme, uiStyle: requestedUiStyle, surfaceStyle: requestedSurfaceStyle }),
            )
            .pipe(
                finalize(() => {
                    this.isSaving.set(false);
                    if (this.pendingPersist) {
                        this.pendingPersist = false;
                        this.persistSelection();
                    }
                }),
            )
            .subscribe({
                next: user => {
                    if (user === null) {
                        this.handlePersistError();
                        return;
                    }

                    const persistedTheme = isAppThemeName(user.theme) ? user.theme : requestedTheme;
                    const persistedUiStyle = isAppUiStyleName(user.uiStyle) ? user.uiStyle : requestedUiStyle;
                    this.persistedTheme.set(persistedTheme);
                    this.persistedUiStyle.set(persistedUiStyle);
                    const persistedSurfaceStyle = isAppSurfaceStyleName(user.surfaceStyle) ? user.surfaceStyle : requestedSurfaceStyle;
                    this.persistedSurfaceStyle.set(persistedSurfaceStyle);

                    if (
                        this.selectedTheme() === requestedTheme &&
                        this.selectedUiStyle() === requestedUiStyle &&
                        this.selectedSurfaceStyle() === requestedSurfaceStyle
                    ) {
                        this.themeService.syncWithUserPreferences(persistedTheme, persistedUiStyle, persistedSurfaceStyle);
                    }
                },
                error: () => {
                    this.handlePersistError();
                },
            });
    }

    private handlePersistError(): void {
        this.pendingPersist = false;
        this.selectedTheme.set(this.persistedTheme());
        this.selectedUiStyle.set(this.persistedUiStyle());
        this.selectedSurfaceStyle.set(this.persistedSurfaceStyle());
        this.themeService.syncWithUserPreferences(this.persistedTheme(), this.persistedUiStyle(), this.persistedSurfaceStyle());
        this.submitErrorKey.set('DASHBOARD.APPEARANCE.ERROR');
    }
}
