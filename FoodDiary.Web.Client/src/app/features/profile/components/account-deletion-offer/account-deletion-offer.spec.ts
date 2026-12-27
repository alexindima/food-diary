import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { AccountDeletionFacade } from '../../lib/account-deletion.facade';
import { AccountDeletionOfferComponent } from './account-deletion-offer';

describe('Account data archive', () => {
    const privacy = { state: signal(null), busy: signal(false), downloadAsync: vi.fn<PrivacyConsentFacade['downloadAsync']>() };
    const deletion = { failed: signal(false), busy: signal(false), confirmAsync: vi.fn() };
    let fixture: ComponentFixture<AccountDeletionOfferComponent>;

    beforeEach(() => {
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        privacy.busy.set(false);
        privacy.downloadAsync.mockReset().mockResolvedValue(undefined);
        TestBed.configureTestingModule({
            imports: [AccountDeletionOfferComponent],
            providers: [provideTranslateTesting(), { provide: PrivacyConsentFacade, useValue: privacy }],
        }).overrideComponent(AccountDeletionOfferComponent, {
            set: { providers: [{ provide: AccountDeletionFacade, useValue: deletion }] },
        });
        fixture = TestBed.createComponent(AccountDeletionOfferComponent);
        fixture.detectChanges();
    });

    afterEach(() => {
        TestBed.inject(FdUiDialogService).closeAll();
        vi.unstubAllGlobals();
    });

    function button(root: ParentNode, key: string): HTMLButtonElement {
        const action = Array.from(root.querySelectorAll('button')).find(
            item => item.querySelector('.fd-ui-button__label')?.textContent.trim() === key,
        );
        assert.isDefined(action, key);
        return action;
    }

    async function openDetailsAsync(): Promise<HTMLElement> {
        const info = button(fixture.nativeElement as HTMLElement, 'PRIVACY_CHOICES.ARCHIVE_INFO');
        info.click();
        info.click();
        await fixture.whenStable();
        const dialogs = document.querySelectorAll('fd-privacy-consent-dialog');
        expect(dialogs).toHaveLength(1);
        const dialog = dialogs[0];
        assert.instanceOf(dialog, HTMLElement);
        return dialog;
    }

    it('previews the archive scope without exporting and only downloads on explicit confirmation', async () => {
        const preview = await openDetailsAsync();
        expect(preview.textContent).toContain('PRIVACY_CHOICES.DOWNLOAD_SCOPE');
        expect(preview.textContent).toContain('PRIVACY_CHOICES.DOWNLOAD_EXTRA');
        button(preview, 'COMMON.CANCEL').click();
        await fixture.whenStable();
        expect(privacy.downloadAsync).not.toHaveBeenCalled();

        const reopened = await openDetailsAsync();
        button(reopened, 'PRIVACY_CHOICES.DOWNLOAD').click();
        await fixture.whenStable();
        expect(privacy.downloadAsync).toHaveBeenCalledOnce();
        expect(deletion.confirmAsync).not.toHaveBeenCalled();
    });

    it('dismisses the archive preview on account change without downloading a replacement account’s data', async () => {
        const dialog = await openDetailsAsync();
        TestBed.inject(SessionEventsService).notifyAuthenticated();
        await fixture.whenStable();
        expect(dialog.isConnected).toBe(false);
        expect(privacy.downloadAsync).not.toHaveBeenCalled();
    });

    it('locks downloads during a consent change without indicating a download is in progress', async () => {
        privacy.busy.set(true);
        fixture.detectChanges();
        const download = button(fixture.nativeElement as HTMLElement, 'PRIVACY_CHOICES.DOWNLOAD');
        expect(download.disabled).toBe(true);
        expect(download.getAttribute('aria-busy')).toBeNull();
        download.click();
        await fixture.componentInstance['downloadAsync']();
        expect(privacy.downloadAsync).not.toHaveBeenCalled();
    });
});
