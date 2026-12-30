import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { NutritionAssistantSdk } from '../../../shared/api/sdk/generated/api/nutrition-assistant.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import type { AssistantConsent } from '../contracts/assistant-availability';
import type { AssistantChange, AssistantSendRequest, AssistantSettings, AssistantState } from '../models/nutrition-assistant.data';
import { assistantFromSdk } from './nutrition-assistant.mapper';

@Service()
export class NutritionAssistantService {
    private readonly sdk = createSdkConnection(NutritionAssistantSdk, environment.apiUrls.nutritionAssistant, inject(HttpClient));

    public readConsent(): Observable<AssistantConsent> {
        return this.sdk.client.getNutritionAssistantAvailability({ version: this.sdk.version }).pipe(
            map(response => {
                if (response.enabled === false) {
                    return 'disabled';
                }
                if (response.enabled === true && 'consentAccepted' in response && typeof response.consentAccepted === 'boolean') {
                    return response.consentAccepted ? 'granted' : 'not-granted';
                }
                return 'unknown';
            }),
        );
    }

    public load(): Observable<AssistantState> {
        return this.sdk.client.getNutritionAssistant({ version: this.sdk.version }).pipe(map(assistantFromSdk));
    }

    public save(settings: AssistantSettings): Observable<AssistantState> {
        // Confirm only the notice bundled with this client, even if the server has moved on.
        const assistantSettingsHttpRequest = { ...settings, noticeVersion: settings.accepted ? 'nutrition-assistant-v2' : null };
        return this.sdk.client
            .postNutritionAssistantSettings({ version: this.sdk.version, assistantSettingsHttpRequest })
            .pipe(map(assistantFromSdk));
    }

    public send(message: AssistantSendRequest): Observable<AssistantState> {
        return this.sdk.client
            .postNutritionAssistantMessages({ version: this.sdk.version, assistantMessageHttpRequest: message })
            .pipe(map(assistantFromSdk));
    }

    public change(revision: number, change: AssistantChange): Observable<AssistantState> {
        return this.sdk.client
            .postNutritionAssistantManage({ version: this.sdk.version, manageAssistantHttpRequest: { revision, ...change } })
            .pipe(map(assistantFromSdk));
    }
}
