export type FdUiCalendarMarkerTone = 'brand' | 'danger' | 'warning';

export type FdUiCalendarMarker = {
    date: string;
    tone: FdUiCalendarMarkerTone;
    label: string;
};

export type FdUiCalendarCell = {
    date: Date;
    iso: string;
    label: string;
    isCurrentMonth: boolean;
    isToday: boolean;
    isSelected: boolean;
    isWeekSelected: boolean;
    isActive: boolean;
    isDisabled: boolean;
    ariaLabel: string;
    markers: readonly FdUiCalendarMarker[];
};
