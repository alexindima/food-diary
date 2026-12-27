export type ExportFormat = 'csv' | 'pdf';

export type ExportDiaryRequest = {
    dateFrom: string;
    dateTo: string;
    dateToExclusive?: boolean;
    format?: ExportFormat;
    locale?: string;
    timeZoneOffsetMinutes?: number;
    timeZoneId?: string;
};

export type ExportCycleRequest = {
    dateFrom: string;
    dateTo: string;
    timeZoneOffsetMinutes?: number;
};

export type CycleExportCodeRequest = ExportCycleRequest & {
    channel: 'email' | 'telegram';
};

export type CycleExportChallenge = {
    challengeId: string;
    expiresInSeconds: number;
    resendAfterSeconds: number;
};

export type ExportSensitiveCycleRequest =
    (ExportCycleRequest & { currentPassword: string }) | (CycleExportCodeRequest & { challengeId: string; confirmationCode: string });
