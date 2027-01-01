import { isProductBarcode } from '../../../shared/lib/product-barcode';
import type { BrowserWindowService } from '../../../shared/platform/browser-window.service';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'code_128'];
const CAMERA_TIMEOUT_MS = 15_000;
const SCAN_TIMEOUT_MS = 30_000;
const MAX_DETECTION_ERRORS = 3;
const REARM_AFTER_MS = 400;

export type CameraFailure = 'BARCODE_SCANNER.UNSUPPORTED' | 'BARCODE_SCANNER.CAMERA_ERROR' | 'BARCODE_SCANNER.TIMEOUT';

type CaptureEvents = {
    ready: () => void;
    failed: (message: CameraFailure) => void;
    scanned: (code: string) => void;
};

/** One camera per preview. Each attempt owns its pending permission, playback and frame callbacks. */
export class BarcodeCapture {
    private active: symbol | null = null;
    private stream: MediaStream | null = null;
    private frameId: number | null = null;
    private timeoutId: number | null = null;
    private detectionErrors = 0;
    private lastCode: string | null = null;
    private absentSince: number | null = null;

    public constructor(
        private readonly browser: BrowserWindowService,
        private readonly video: HTMLVideoElement,
        private readonly events: CaptureEvents,
    ) {}

    public async startAsync(): Promise<void> {
        if (this.active !== null) {
            return;
        }
        const attempt = Symbol();
        this.active = attempt;
        this.detectionErrors = 0;
        this.absentSince = null;
        try {
            const detector = this.browser.createBarcodeDetector(FORMATS);
            if (detector === null) {
                this.fail('BARCODE_SCANNER.UNSUPPORTED');
                return;
            }
            this.setTimeout(attempt, CAMERA_TIMEOUT_MS);
            if (this.stream === null) {
                const stream = await this.browser.getUserMediaAsync({ video: { facingMode: 'environment' } });
                if (this.active !== attempt) {
                    stopStream(stream);
                    return;
                }
                this.stream = stream;
                this.video.srcObject = stream;
                for (const track of stream.getTracks()) {
                    track.onended = (): void => {
                        this.fail('BARCODE_SCANNER.CAMERA_ERROR');
                    };
                }
            }
            await this.video.play();
            if (this.active === attempt) {
                this.events.ready();
                this.setTimeout(attempt, SCAN_TIMEOUT_MS);
                this.nextFrame(attempt, detector);
            }
        } catch {
            if (this.active === attempt) {
                this.fail('BARCODE_SCANNER.CAMERA_ERROR');
            }
        }
    }

    public pause(): void {
        this.active = null;
        this.browser.cancelAnimationFrame(this.frameId);
        this.frameId = null;
        this.browser.clearTimeout(this.timeoutId);
        this.timeoutId = null;
        if (!this.video.paused) {
            this.video.pause();
        }
    }

    public stop(): void {
        this.pause();
        if (this.stream !== null) {
            stopStream(this.stream);
            this.stream = null;
            this.video.srcObject = null;
        }
    }

    private setTimeout(attempt: symbol, delay: number): void {
        this.browser.clearTimeout(this.timeoutId);
        this.timeoutId = this.browser.setTimeout(() => {
            if (this.active === attempt) {
                this.fail('BARCODE_SCANNER.TIMEOUT');
            }
        }, delay);
    }

    private fail(message: CameraFailure): void {
        this.stop();
        this.events.failed(message);
    }

    private nextFrame(attempt: symbol, detector: BarcodeDetector): void {
        this.frameId = this.browser.requestAnimationFrame(time => {
            if (this.active === attempt) {
                this.frameId = null;
                void this.readFrameAsync(attempt, detector, time);
            }
        });
    }

    private async readFrameAsync(attempt: symbol, detector: BarcodeDetector, time: number): Promise<void> {
        if (this.video.readyState >= this.video.HAVE_CURRENT_DATA) {
            try {
                const results = await detector.detect(this.video);
                if (this.active !== attempt) {
                    return;
                }
                this.detectionErrors = 0;
                const code = this.nextCode(results, time);
                if (code !== null) {
                    this.lastCode = code;
                    this.pause();
                    this.events.scanned(code);
                    return;
                }
            } catch {
                if (this.active !== attempt) {
                    return;
                }
                if (++this.detectionErrors >= MAX_DETECTION_ERRORS) {
                    this.fail('BARCODE_SCANNER.CAMERA_ERROR');
                    return;
                }
            }
        }
        this.nextFrame(attempt, detector);
    }

    private nextCode(results: DetectedBarcode[], time: number): string | null {
        const codes = results
            .filter(result => FORMATS.includes(result.format))
            .map(result => result.rawValue.trim())
            .filter(isProductBarcode);
        if (this.lastCode !== null && !codes.includes(this.lastCode)) {
            // A single blurry frame must not re-arm the code still held in front of the camera.
            this.absentSince ??= time;
            if (time - this.absentSince >= REARM_AFTER_MS) {
                this.lastCode = null;
            }
        } else {
            this.absentSince = null;
        }
        return codes.find(code => code !== this.lastCode) ?? null;
    }
}

function stopStream(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
        track.onended = null;
        track.stop();
    }
}
