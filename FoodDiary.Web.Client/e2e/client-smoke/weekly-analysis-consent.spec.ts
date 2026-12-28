import { expect, test } from '@playwright/test';

import type { UpdatePrivacyConsentHttpRequest } from '../../src/app/shared/api/sdk/generated/model/update-privacy-consent-http-request';
import { PrivacyConsentPurpose } from '../../src/app/shared/privacy/privacy-consent-purpose';
import { PRIVACY_NOTICE_VERSION, WEEKLY_ANALYSIS_NOTICE_VERSION } from '../../src/app/shared/privacy/privacy-notice-version';
import { consentingPrivacyFixture, userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createBillingOverview } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const HTTP_NO_CONTENT = 204;
const ACCEPTED_AT = '2026-12-28T08:00:00Z';

test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

test('existing Premium users can opt in to recognition and weekly analysis separately from the dashboard', async ({ page }) => {
    const user = userFixture();
    const api = await installClientAuthApiAsync(page, user);
    await page.route('**/api/v1/auth/session', async route => {
        await route.fulfill(
            jsonFixture(contract, 'POST', route.request().url(), {
                sessionId: fixtureUuid('weekly-analysis-session'),
                roles: ['User', 'Premium'],
                user,
            }),
        );
    });
    await page.route('**/api/v1/billing/overview', async route => {
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...createBillingOverview(), isPremium: true }));
    });
    const writes: UpdatePrivacyConsentHttpRequest[] = [];
    const privacy = consentingPrivacyFixture();
    privacy.weeklyAnalysisAvailable = true;
    privacy.weeklyAnalysisNoticeVersion = WEEKLY_ANALYSIS_NOTICE_VERSION;
    privacy.weeklyAnalysisPushAvailable = false;
    await page.route('**/api/v1/users/privacy', async route => {
        const request = route.request();
        if (request.method() === 'GET') {
            await route.fulfill(jsonFixture(contract, 'GET', request.url(), privacy));
            return;
        }
        expect(request.method()).toBe('PUT');
        const body = contract.assertSchema('UpdatePrivacyConsentHttpRequest', request.postDataJSON() as UpdatePrivacyConsentHttpRequest);
        writes.push(body);
        if (body.purpose === PrivacyConsentPurpose.AiProcessing) {
            privacy.aiAcceptedAtUtc = ACCEPTED_AT;
        } else if (body.purpose === PrivacyConsentPurpose.WeeklyNutritionAnalysis) {
            privacy.weeklyAnalysisAcceptedAtUtc = ACCEPTED_AT;
        }
        contract.assertResponse('PUT', request.url(), HTTP_NO_CONTENT, undefined);
        await route.fulfill({ status: HTTP_NO_CONTENT });
    });

    // A previous diary day has neither the initial setup card nor the passkey promotion.
    await page.goto('/dashboard?date=2026-04-19');
    await page.locator('fd-weekly-analysis-offer').getByRole('button', { name: 'Set up review' }).click();
    const dialog = page.locator('fd-weekly-analysis-offer-dialog');
    const options = dialog.locator('fd-ui-checkbox');
    await expect(options).toHaveCount(2);
    const recognition = options.first().getByRole('checkbox');
    const weekly = options.last().getByRole('checkbox');
    await expect(recognition).not.toBeChecked();
    await expect(weekly).not.toBeChecked();
    await expect(weekly).toBeDisabled();
    await options.first().locator('label').click();
    await expect(weekly).toBeEnabled();
    await options.last().locator('label').click();
    await expect(weekly).toBeChecked();
    expect(writes).toEqual([]);
    await dialog.getByRole('button', { name: 'Save choices' }).click();
    await expect(dialog).toContainText('AI review enabled');
    expect(writes).toEqual([
        { purpose: PrivacyConsentPurpose.AiProcessing, granted: true, noticeVersion: PRIVACY_NOTICE_VERSION },
        { purpose: PrivacyConsentPurpose.WeeklyNutritionAnalysis, granted: true, noticeVersion: WEEKLY_ANALYSIS_NOTICE_VERSION },
    ]);
    expect(api.unexpectedRequests).toEqual([]);
});
