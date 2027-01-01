import type {
    DashboardBlockId,
    DashboardBlockState,
    DashboardBlockStateOptions,
    DashboardHeaderState,
    DashboardMealsPreviewState,
} from './dashboard-view.types';

const EMPTY_INDEX = -1;

export function buildDashboardHeaderState(isToday: boolean, selectedDateLabel: string): DashboardHeaderState {
    return {
        fullTitleKey: isToday ? 'DASHBOARD.TITLE' : 'DASHBOARD.TITLE_FOR_DATE',
        compactTitleKey: isToday ? 'DASHBOARD.TITLE_SHORT' : 'DASHBOARD.TITLE_FOR_DATE_SHORT',
        titleParams: isToday ? null : { date: selectedDateLabel },
        selectedDateLabel,
    };
}

export function buildDashboardMealsPreviewState(isToday: boolean): DashboardMealsPreviewState {
    return {
        emptyKey: isToday ? 'DASHBOARD.MEALS_EMPTY' : 'DASHBOARD.MEALS_EMPTY_FOR_DATE',
        showDateActions: isToday,
        showEmptyState: !isToday,
    };
}

type BlockOptions = {
    blockId: DashboardBlockId;
    loading?: DashboardBlockState['loading'];
    editing: boolean;
    compact?: boolean;
    ariaDescription?: string | null;
    isVisible: boolean;
    canToggle: boolean;
    ariaLabel: string | null;
    stateOptions?: Pick<DashboardBlockStateOptions, 'alwaysInteractive' | 'locked'>;
};

function editAttributes(options: BlockOptions): Pick<DashboardBlockState, 'compact' | 'ariaDescription' | 'ariaDisabled'> {
    if (!options.editing) {
        return { compact: false, ariaDescription: null, ariaDisabled: null };
    }
    return {
        compact: options.compact === true,
        ariaDescription: options.ariaDescription ?? null,
        ariaDisabled: options.stateOptions?.locked === true || !options.canToggle || null,
    };
}

export function buildDashboardBlockState(options: BlockOptions): DashboardBlockState {
    const stateOptions = options.stateOptions ?? {};
    const isInteractive = options.editing || stateOptions.alwaysInteractive === true;

    return {
        blockId: options.blockId,
        loading: options.loading ?? 'idle',
        ...editAttributes(options),
        hidden: options.editing && !options.isVisible,
        role: isInteractive ? 'button' : null,
        tabIndex: isInteractive ? 0 : EMPTY_INDEX,
        ariaPressed: options.editing ? options.isVisible : null,
        ariaLabel: options.ariaLabel,
        inert: options.editing ? '' : null,
    };
}

export function isDashboardAsideBlock(blockId: string): boolean {
    return (
        blockId === 'hydration' ||
        blockId === 'cycle' ||
        blockId === 'weight' ||
        blockId === 'waist' ||
        blockId === 'tdee' ||
        blockId === 'advice'
    );
}
