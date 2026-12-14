import { computed, type Signal } from '@angular/core';
import type { InterpolationParameters, TranslateService } from '@ngx-translate/core';

export type MessageWithParams = { key: string; params: InterpolationParameters };
export type LiteralMessage = { text: string };

export function translatedMessage(
    translate: TranslateService,
    source: Signal<string | MessageWithParams | LiteralMessage | null>,
): Signal<string | null> {
    return computed(() => {
        const message = source();
        if (message === null) {
            return null;
        }

        // instant() reads ngx-translate's language and dictionary signals in this computed context.
        if (typeof message === 'string') {
            return translate.instant(message);
        }

        return 'text' in message ? message.text : translate.instant(message.key, message.params);
    });
}
