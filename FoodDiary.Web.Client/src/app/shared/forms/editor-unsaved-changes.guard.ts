import { inject } from '@angular/core';
import { type CanDeactivateFn, RedirectCommand, Router, type UrlTree } from '@angular/router';

import { SessionEventsService } from '../auth/session-events.service';
import type { UnsavedEditor } from './unsaved-editor';

const checkedDeparture = Symbol('checked editor departure');

// Only for redirects issued by canActivate, after the source editor has already
// allowed this navigation. Router info is transient and never persisted in history.
export function redirectAfterEditorCheck(destination: UrlTree): RedirectCommand {
    return new RedirectCommand(destination, { info: checkedDeparture });
}

export const editorUnsavedChangesGuard: CanDeactivateFn<UnsavedEditor | null> = async component =>
    inject(SessionEventsService).isSessionEndNavigation ||
    component === null ||
    inject(Router).currentNavigation()?.extras.info === checkedDeparture ||
    component.canLeaveAsync();
