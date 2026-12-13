import assert from 'node:assert/strict';
import test from 'node:test';

import { mutate, verifyResult } from './verify-frontend-mutations.mjs';

test('edits a single matching source fragment on both Windows and Unix', () => {
    const fault = { before: 'a\nb', after: 'c' };
    assert.equal(mutate('a\r\nb', fault), 'c');
    assert.throws(() => mutate('a', fault), /exactly one/);
    assert.throws(() => mutate('a\nb a\nb', fault), /exactly one/);
    assert.throws(() => mutate('a\nb', { ...fault, after: fault.before }), /exactly one/);
});

const title = 'saves once';
const passed = { title, fullName: 'Queue ' + title, status: 'passed', failureMessages: [] };
const failed = { ...passed, status: 'failed', failureMessages: ['AssertionError: expected one call'] };

function results(...tests) {
    const numFailedTests = tests.filter(item => item.status === 'failed').length;
    return { success: numFailedTests === 0, numFailedTests, testResults: [{ assertionResults: tests }] };
}

test('requires a unique passing baseline for the intended scenario', () => {
    verifyResult(results(passed), 0, title, false);
    assert.throws(() => verifyResult(results(failed), 1, title, false), /Baseline failed/);
    assert.throws(() => verifyResult(results(passed), 0, 'missing', false), /Expected one test/);
    assert.throws(() => verifyResult(results(passed, passed), 0, title, false), /Expected one test/);
    assert.throws(() => verifyResult(results({ ...passed, status: 'pending' }), 0, title, false), /Baseline failed/);
});

test('only the targeted assertion failure proves detection', () => {
    verifyResult(results(failed), 1, title, true);
    const rejection = 'Error: expected Error: Forbidden to be an instance of HttpErrorResponse\n    at Assertion.__VITEST_REJECTS__';
    verifyResult(results({ ...failed, failureMessages: [rejection] }), 1, title, true);
    assert.throws(() => verifyResult(results(passed), 0, title, true), /survived/);
    assert.throws(() => verifyResult(results(failed), null, title, true), /Inconclusive/);
    for (const failureMessages of [
        ['Error: Test timed out'],
        ['Error: expected something else\n    at setup'],
        ['Error: wrapped AssertionError: expected one call'],
        [...failed.failureMessages, 'Error: cleanup failed'],
    ]) {
        assert.throws(() => verifyResult(results({ ...failed, failureMessages }), 1, title, true), /Inconclusive/);
    }
    assert.throws(() => verifyResult(results(failed, { ...failed, title: 'unrelated' }), 1, title, true), /Inconclusive/);
});
