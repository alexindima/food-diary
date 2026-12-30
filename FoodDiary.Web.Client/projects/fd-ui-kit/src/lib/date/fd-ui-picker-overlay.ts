import type { CdkConnectedOverlayConfig } from '@angular/cdk/overlay';

const PICKER_GAP = 8;

// A field in a row of inputs can have too little room for its popup on either side.
export const FD_UI_PICKER_OVERLAY: CdkConnectedOverlayConfig = {
    backdropClass: 'cdk-overlay-transparent-backdrop',
    hasBackdrop: true,
    push: true,
    viewportMargin: PICKER_GAP,
    positions: [
        { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: PICKER_GAP },
        { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: PICKER_GAP },
        { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: PICKER_GAP },
        { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -PICKER_GAP },
        { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -PICKER_GAP },
        { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -PICKER_GAP },
    ],
};
