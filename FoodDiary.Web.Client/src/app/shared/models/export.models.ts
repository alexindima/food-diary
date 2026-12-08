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

export type ExportSensitiveCycleRequest = ExportCycleRequest & {
    currentPassword: string;
};
