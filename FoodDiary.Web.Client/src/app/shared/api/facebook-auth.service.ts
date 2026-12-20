import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import type { AuthResponse } from '../auth/auth.data';
import { authResponseFromSdk } from './sdk/auth-sdk.mapper';
import { AuthFacebookSdk } from './sdk/generated/api/auth-facebook.service';
import { createSdkConnection } from './sdk/sdk-connection';
import { requireSdkFields } from './sdk/sdk-response';

@Service()
export class FacebookAuthService {
    private readonly sdk = createSdkConnection(AuthFacebookSdk, environment.apiUrls.auth, inject(HttpClient));

    public enabled(): Observable<boolean> {
        return this.sdk.client.getAuthFacebookConfiguration({ version: this.sdk.version }).pipe(map(value => value.enabled === true));
    }

    public status(): Observable<boolean | null> {
        return this.sdk.client
            .getAuthFacebookStatus({ version: this.sdk.version })
            .pipe(map(value => (value.enabled === true && typeof value.linked === 'boolean' ? value.linked : null)));
    }

    public start(link: boolean): Observable<string> {
        return this.sdk.client
            .postAuthFacebookStart({ version: this.sdk.version, startFacebookHttpRequest: { link } })
            .pipe(map(value => requireSdkFields(value, ['authorizationUrl']).authorizationUrl));
    }

    public login(code: string, state: string, rememberMe: boolean): Observable<AuthResponse> {
        return this.sdk.client
            .postAuthFacebook({
                version: this.sdk.version,
                facebookLoginHttpRequest: { code, state, rememberMe },
            })
            .pipe(map(authResponseFromSdk));
    }

    public link(code: string, state: string): Observable<string> {
        return this.sdk.client
            .postAuthFacebookLink({ version: this.sdk.version, facebookLinkHttpRequest: { code, state } })
            .pipe(map(value => requireSdkFields(value, ['id']).id));
    }
}
