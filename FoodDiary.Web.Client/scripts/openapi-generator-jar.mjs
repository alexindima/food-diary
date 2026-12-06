import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { writeGeneratedFile } from './generated-file.mjs';

const repositories = ['https://repo.maven.apache.org/maven2/', 'https://maven-central.storage-download.googleapis.com/maven2/'];
const retryableStatuses = new Set([429, 500, 502, 503, 504]);

async function downloadGeneratorJar(artifact, fetchJar) {
    const maxRetries = 3;
    for (let retries = 0; ; retries++) {
        const failures = [];
        const retryDelays = [];
        for (const repository of repositories) {
            const url = new URL(artifact, repository);
            try {
                const response = await fetchJar(url, { signal: AbortSignal.timeout(30_000) });
                if (response.ok) {
                    const bytes = Buffer.from(await response.arrayBuffer());
                    if (failures.length) console.log(`Downloaded OpenAPI Generator from ${url.hostname} after ${failures.join(', ')}.`);
                    return bytes;
                }
                await response.body?.cancel().catch(() => undefined);
                failures.push(`${url.hostname} HTTP ${response.status}`);
                if (retryableStatuses.has(response.status)) {
                    const retryAfter = response.headers.get('retry-after') ?? '';
                    const serverDelay = /^\d+$/u.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
                    retryDelays.push(Number.isNaN(serverDelay) ? 0 : serverDelay);
                }
            } catch (error) {
                failures.push(`${url.hostname} ${error.message}`);
                retryDelays.push(0);
            }
        }

        const failure = `OpenAPI Generator download failed (${failures.join(', ')}).`;
        if (!retryDelays.length || retries === maxRetries) throw new Error(failure);
        const waitMs = Math.min(30_000, Math.max(2 ** (retries + 1) * 1000, ...retryDelays));
        console.log(`${failure} Retrying in ${waitMs} ms (${retries + 1}/${maxRetries}).`);
        await delay(waitMs);
    }
}

export async function ensureOpenApiGeneratorJar(artifactRoot, { version, sha256 }, fetchJar = fetch) {
    const name = `openapi-generator-cli-${version}.jar`;
    const path = join(artifactRoot, 'tools', name);
    let bytes;
    try {
        bytes = await readFile(path);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        console.log(`Downloading pinned OpenAPI Generator ${version}...`);
        bytes = await downloadGeneratorJar(`org/openapitools/openapi-generator-cli/${version}/${name}`, fetchJar);
    }

    if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
        throw new Error('OpenAPI Generator checksum mismatch; refusing to execute it.');
    }
    await mkdir(dirname(path), { recursive: true });
    await writeGeneratedFile(path, bytes);
    return path;
}
