export function desktopUrl(ipv4 = false) {
    return ipv4 ? 'http://127.0.0.1:4200' : 'http://localhost:4200';
}

export function angularArgs(frontend) {
    const { hostname, port } = new URL(frontend);
    return [
        // Repeated Angular rebuilds can exhaust Node's default 4 GiB heap.
        '--max-old-space-size=12288',
        'node_modules/@angular/cli/bin/ng.js',
        'serve',
        '--configuration=local',
        '--host=' + hostname,
        '--port=' + port,
    ];
}

export function createLocalSession({ startApi, startFrontend, enablePhone, stopPhone, desktopOnly, onPhoneError }) {
    let requested = !desktopOnly;
    let frontend;

    async function setPhone(enabled) {
        requested = enabled;
        if (!enabled) return stopPhone();
        if (!frontend) return;
        try {
            await enablePhone(frontend);
        } catch (error) {
            onPhoneError(error);
        }
    }

    return {
        get desktopReady() {
            return Boolean(frontend);
        },
        setPhone,
        async start() {
            [, frontend] = await Promise.all([startApi(), startFrontend()]);
            if (requested) await setPhone(true);
            return frontend;
        },
        async recoverFrontend() {
            // Never publish the port while another checkout could take it.
            if (!frontend) throw new Error('Angular stopped during startup.');
            frontend = undefined;
            stopPhone();
            frontend = await startFrontend();
            if (requested) await setPhone(true);
        },
    };
}
