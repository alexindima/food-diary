import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const prefix = 'fd-public-lighthouse-';
const temporaryRoot = realpathSync(tmpdir());

export function createAuditProfile() {
    return mkdtempSync(path.join(temporaryRoot, prefix));
}

export async function withAuditResources(collect) {
    const resources = {};
    const errors = [];
    try {
        await collect(resources);
    } catch (error) {
        errors.push(error);
    }

    // Release partially acquired resources in order, even if an earlier step failed.
    const { chrome, server, chromeProfile } = resources;
    try {
        await chrome?.kill();
    } catch (error) {
        if (error?.code === 'EPERM') console.warn('Chrome exited; Windows retained its temporary profile directory.');
        else errors.push(error);
    }
    try {
        await server?.close();
    } catch (error) {
        errors.push(error);
    }
    try {
        if (chromeProfile && !removeAuditProfile(chromeProfile))
            console.warn('Windows retained a locked file in the task-owned temporary Chrome profile.');
    } catch (error) {
        errors.push(error);
    }

    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) {
        const message = errors.map(error => error?.message ?? String(error)).join('\n');
        throw new AggregateError(errors, message, { cause: errors[0] });
    }
}

export function removeAuditProfile(profile, remove = rmSync) {
    const target = path.resolve(profile);
    if (path.dirname(target) !== temporaryRoot || !path.basename(target).startsWith(prefix)) {
        throw new Error('Refusing to remove a directory outside the owned Lighthouse temporary profile scope.');
    }
    try {
        if (realpathSync(target) !== target) throw new Error('Refusing to remove a redirected Lighthouse profile.');
        remove(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') return true;
        if (['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) return false;
        throw error;
    }
}
