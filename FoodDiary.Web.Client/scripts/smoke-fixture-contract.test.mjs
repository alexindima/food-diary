import assert from 'node:assert/strict';
import test from 'node:test';

import { CLIENT_API_MOCKS, createClientApiResponse } from '../e2e/support/client-api-fixtures.ts';
import { OpenApiFixtures } from '../e2e/support/openapi-fixtures.mjs';

test('default authenticated smoke fixtures serve unique, contract-valid responses for each verb and path', () => {
    const contract = new OpenApiFixtures();
    const seen = new Set();
    const failures = [];
    for (const { method = 'GET', path } of CLIENT_API_MOCKS) {
        const url = `/api/v1${path}`;
        const key = `${method} ${url}`;
        assert.ok(!seen.has(key), `Duplicate smoke fixture: ${key}`);
        seen.add(key);
        try {
            const response = createClientApiResponse(contract, method, url);
            const body = response.body === undefined ? undefined : JSON.parse(response.body);
            contract.assertResponse(method, url, response.status, body);
        } catch (error) {
            failures.push(`${key}: ${error.message}`);
        }
    }
    assert.deepEqual(failures, []);
});

test('recommendation and lesson read receipts return no content and reject mismatched methods or IDs', () => {
    const contract = new OpenApiFixtures();
    const recommendation = '/api/v1/recommendations/bbc948ab-4f01-5f7b-bc57-ad66195674ef/read';
    const lesson = '/api/v1/lessons/555f41d3-cf0b-5793-8bf0-3aba16050966/read';
    assert.deepEqual(createClientApiResponse(contract, 'PUT', recommendation), { status: 204 });
    assert.deepEqual(createClientApiResponse(contract, 'POST', lesson), { status: 204 });
    assert.throws(() => createClientApiResponse(contract, 'POST', recommendation), /Undeclared client scenario/u);
    assert.throws(
        () => createClientApiResponse(contract, 'PUT', recommendation.replace('bbc948ab', '11111111')),
        /Undeclared client scenario/u,
    );
});
