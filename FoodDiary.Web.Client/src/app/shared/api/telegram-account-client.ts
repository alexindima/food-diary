import type { HttpClient } from '@angular/common/http';
import { map, type Observable } from 'rxjs';

import type { AuthResponse, TelegramDisconnectConfirmation } from '../auth/auth.data';
import type { TelegramDiaryPreview } from '../auth/telegram-diary.data';
import type { TelegramOAuthCode, TelegramOAuthState } from '../auth/telegram-oidc-values';
import { authResponseFromSdk } from './sdk/auth-sdk.mapper';
import { TelegramAuthSdk } from './sdk/generated/api/telegram-auth.service';
import { createSdkConnection } from './sdk/sdk-connection';
import { requireSdkFields } from './sdk/sdk-response';
import { telegramDiaryPreviewFromSdk } from './sdk/telegram-diary-sdk.mapper';

/** Loaded with the Telegram SDK only when the account owner starts a Telegram action. */
export class TelegramAccountClient {
    private readonly sdk: ReturnType<typeof createSdkConnection<TelegramAuthSdk>>;

    public constructor(baseUrl: string, http: HttpClient) {
        this.sdk = createSdkConnection(TelegramAuthSdk, baseUrl, http);
    }

    public unlink(initData: string): Observable<void> {
        return this.sdk.client.postAuthTelegramUnlink({ version: this.sdk.version, telegramAuthHttpRequest: { initData } });
    }

    public disconnect(confirmation: TelegramDisconnectConfirmation, rememberMe: boolean): Observable<AuthResponse> {
        return this.sdk.client
            .postAuthConfirmTelegramDisconnect({
                version: this.sdk.version,
                disconnectTelegramHttpRequest: { ...confirmation, rememberMe },
            })
            .pipe(map(authResponseFromSdk));
    }

    public completeUnlink(code: TelegramOAuthCode, state: TelegramOAuthState): Observable<void> {
        return this.sdk.client.postAuthTelegramUnlinkOidcComplete({
            version: this.sdk.version,
            exchangeTelegramOidcHttpRequest: { code, state },
        });
    }

    public requestBackupEmail(email: string, initData: string): Observable<void> {
        return this.sdk.client.postAuthTelegramBackupEmail({
            version: this.sdk.version,
            telegramBackupEmailHttpRequest: { email, initData },
        });
    }

    public verifyBackupEmail(userId: string, token: string): Observable<string | null> {
        return this.sdk.client
            .postAuthTelegramBackupEmailVerify({ version: this.sdk.version, verifyEmailHttpRequest: { userId, token } })
            .pipe(map(response => response.transferTicket ?? null));
    }

    public transferDiary(ticket: string, useTelegramGoals?: boolean): Observable<TelegramDiaryPreview> {
        return this.sdk.client
            .postAuthTelegramDiaryTransfer({
                version: this.sdk.version,
                transferTelegramDiaryHttpRequest: { ticket, useTelegramGoals },
            })
            .pipe(map(telegramDiaryPreviewFromSdk));
    }

    public startBackupEmail(email: string): Observable<{ authorizationUrl: string }> {
        return this.sdk.client
            .postAuthTelegramBackupEmailOidcStart({
                version: this.sdk.version,
                startTelegramBackupEmailHttpRequest: { email },
            })
            .pipe(map(value => requireSdkFields(value, ['authorizationUrl'])));
    }

    public completeBackupEmail(code: TelegramOAuthCode, state: TelegramOAuthState): Observable<void> {
        return this.sdk.client.postAuthTelegramBackupEmailOidcComplete({
            version: this.sdk.version,
            exchangeTelegramOidcHttpRequest: { code, state },
        });
    }
}
