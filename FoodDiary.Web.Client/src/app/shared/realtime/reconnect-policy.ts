import type { IRetryPolicy } from '@microsoft/signalr';

const FIRST_RETRY_DELAY_MS = 2_000;
const SECOND_RETRY_DELAY_MS = 10_000;
const MAX_RETRY_DELAY_MS = 30_000;

// A planned maintenance window can outlast SignalR's default four attempts.
// Connection.stop() and terminal server closes still end the connection.
export const realtimeReconnectPolicy: IRetryPolicy = {
    nextRetryDelayInMilliseconds: ({ previousRetryCount }) => {
        if (previousRetryCount === 0) {
            return 0;
        }
        if (previousRetryCount === 1) {
            return FIRST_RETRY_DELAY_MS;
        }
        if (previousRetryCount === 2) {
            return SECOND_RETRY_DELAY_MS;
        }
        return MAX_RETRY_DELAY_MS;
    },
};
