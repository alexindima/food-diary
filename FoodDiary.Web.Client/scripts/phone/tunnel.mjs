const firstRetry = 5000;
const maxRetry = 60_000;
const checkInterval = 30_000;
const startupTimeout = 60_000;

export async function checkManifest(origin, signal) {
    try {
        const response = await fetch(origin + '/assets/manifest.webmanifest?phone=' + Date.now(), {
            redirect: 'manual',
            signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
        });
        if (response.ok && (await response.json()).name === 'Food Diary Local') return 'online';
        if (response.status === 530 && /\berror code:\s*1033\b/iu.test(await response.text())) return '1033';
        if (!response.bodyUsed) await response.body?.cancel();
    } catch {
        // A local DNS or network failure does not prove the connector is down.
    }
    return 'unreachable';
}

// Each attempt owns its connector, listener and timers through one abort signal.
export function createPhoneTunnel({ prepare, launch, probe, log }) {
    let current;
    let timer;
    let status = 'offline';
    let retry = firstRetry;

    function stop() {
        const previous = current;
        current = undefined;
        clearTimeout(timer);
        status = 'offline';
        retry = firstRetry;
        previous?.abort();
    }

    async function connect() {
        const attempt = new AbortController();
        const { signal } = attempt;
        current = attempt;
        status = 'connecting';

        function failed(reason) {
            // An exit can follow an error or a manual stop, even after a new start.
            if (current !== attempt) return;
            current = undefined;
            clearTimeout(timer);
            status = 'retrying';
            attempt.abort();
            log(`${reason}. Retrying phone in ${retry / 1000}s.`);
            timer = setTimeout(connect, retry);
            retry = Math.min(2 * retry, maxRetry);
        }

        try {
            const args = await prepare(signal);
            if (signal.aborted) return;
            const child = launch(args, signal);
            child.on('error', error => failed('cloudflared error ' + (error.code ?? 'unknown')));
            child.once('exit', (code, cause) => failed('cloudflared exited with ' + (cause ?? code)));
        } catch (error) {
            failed(error.message);
            return;
        }

        const deadline = Date.now() + startupTimeout;
        let failures = 0;
        let onlineSince;
        async function check() {
            const result = await probe(signal);
            if (signal.aborted) return;
            if (result === 'online') {
                if (status !== 'online') {
                    status = 'online';
                    onlineSince = Date.now();
                    log('Phone online.');
                }
                if (Date.now() - onlineSince >= maxRetry) retry = firstRetry;
            } else if (status === 'connecting' && Date.now() >= deadline) {
                failed('Phone startup timed out (' + result + ')');
                return;
            }

            // Give cloudflared time to recover before replacing a live process.
            failures = status === 'online' && result === '1033' ? failures + 1 : 0;
            if (failures >= 3) {
                failed('Cloudflare returned 1033 three times');
                return;
            }
            timer = setTimeout(check, status === 'online' ? checkInterval : 1500);
        }
        await check();
    }

    return {
        start() {
            if (status === 'offline') void connect();
        },
        stop,
        get status() {
            return status;
        },
    };
}
