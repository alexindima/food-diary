import { inject, Service } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { PremiumRequiredDialogComponent } from '../../components/shared/premium-required-dialog/premium-required-dialog';
import { AuthService } from '../../services/auth.service';
import { NavigationService } from '../../services/navigation.service';
@Service()
export class EditorDialogsService {
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly authService = inject(AuthService);
    private readonly navigationService = inject(NavigationService);
    public async confirmDiscardChangesAsync(data: ConfirmDeleteDialogData): Promise<boolean> {
        const confirmed = await firstValueFrom(
            this.fdDialogService
                .open<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
                    preset: 'confirm',
                    data,
                })
                .afterClosed(),
        );

        return confirmed === true;
    }

    public ensurePremiumAccess(): boolean {
        if (this.authService.isPremium()) {
            return true;
        }

        this.fdDialogService
            .open<PremiumRequiredDialogComponent, never, boolean>(PremiumRequiredDialogComponent, { preset: 'confirm' })
            .afterClosed()
            .subscribe(confirmed => {
                if (confirmed === true) {
                    void this.navigationService.navigateToPremiumAccessAsync();
                }
            });
        return false;
    }
}
