import { HttpStatusCode } from '@angular/common/http';

// Angular responses expose a numeric status, including 0 and non-standard server codes.
export const HTTP_STATUS: Readonly<Record<keyof typeof HttpStatusCode, number>> = HttpStatusCode;
