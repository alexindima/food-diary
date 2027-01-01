import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    type ElementRef,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { form, FormField, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiFocusWhenDirective, FdUiInputComponent, FdUiLoaderComponent, FdUiTextEnterDirective } from 'fd-ui-kit';

import { isProductBarcode } from '../../../shared/lib/product-barcode';
import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { BarcodeCapture, type CameraFailure } from './barcode-capture';

@Component({
    selector: 'fd-barcode-camera',
    imports: [
        TranslatePipe,
        FormField,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiFocusWhenDirective,
        FdUiLoaderComponent,
        FdUiTextEnterDirective,
    ],
    templateUrl: './barcode-camera.html',
    styleUrl: './barcode-scanner.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BarcodeCameraComponent {
    private readonly browser = inject(BrowserWindowService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');

    /** Keep the component mounted and pause while reviewing a scan. Resume for the next item. */
    public readonly paused = input(false);
    public readonly cancellation = input<AbortSignal>();
    public readonly scanned = output<string>();

    protected readonly state = signal<'starting' | 'ready' | 'manual' | CameraFailure>('starting');
    protected readonly manual = computed(() => this.state() !== 'starting' && this.state() !== 'ready');
    protected readonly failure = computed(() => (this.manual() && this.state() !== 'manual' ? this.state() : null));
    private readonly code = signal('');
    protected readonly field = form(this.code, path => {
        validate(path, ({ value }) => (isProductBarcode(value().trim()) ? undefined : { kind: 'barcode' }));
    });
    protected readonly invalid = computed(() => this.field().touched() && this.field().invalid());
    private capture: BarcodeCapture | null = null;
    private accepted = false;

    public constructor() {
        afterRenderEffect(onCleanup => {
            const paused = this.paused();
            const cancellation = this.cancellation();
            if (cancellation?.aborted === true) {
                this.capture?.stop();
                return;
            }
            const stop = (): void => this.capture?.stop();
            cancellation?.addEventListener('abort', stop, { once: true });
            onCleanup(() => cancellation?.removeEventListener('abort', stop));
            const video = this.video().nativeElement;
            untracked(() => {
                this.capture ??= new BarcodeCapture(this.browser, video, {
                    ready: (): void => {
                        this.state.set('ready');
                    },
                    failed: (message): void => {
                        this.state.set(message);
                    },
                    scanned: (code): void => {
                        this.accept(code);
                    },
                });
                if (paused) {
                    this.capture.pause();
                    return;
                }
                this.accepted = false;
                if (!this.manual()) {
                    void this.capture.startAsync();
                }
            });
        });
        this.destroyRef.onDestroy(() => {
            this.capture?.stop();
        });
    }

    protected enterManually(): void {
        this.capture?.stop();
        this.state.set('manual');
    }

    protected restartCamera(): void {
        this.state.set('starting');
        void this.capture?.startAsync();
    }

    protected submitCode(): void {
        if (this.field().invalid()) {
            this.field().markAsTouched();
            return;
        }
        this.accept(this.code().trim());
    }

    private accept(code: string): void {
        if (this.accepted || this.paused()) {
            return;
        }
        this.accepted = true;
        this.field().reset('');
        this.scanned.emit(code);
    }
}
