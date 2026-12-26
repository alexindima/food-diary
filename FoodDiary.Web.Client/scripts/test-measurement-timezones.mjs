import { spawnSync } from 'node:child_process';

const zones = [
    'UTC',
    'Asia/Tbilisi',
    'America/Los_Angeles',
    'America/St_Johns',
    'Asia/Kathmandu',
    'Pacific/Kiritimati',
    'Pacific/Pago_Pago',
    'Europe/Berlin',
    'Australia/Lord_Howe',
];
for (const zone of zones) {
    console.log(`Measurement, dashboard, meal, diary export and profile calendar tests: ${zone}`);
    const result = spawnSync(
        process.execPath,
        [
            'node_modules/@angular/cli/bin/ng.js',
            'test',
            'food-diary-web-client',
            '--watch=false',
            '--include=**/measurement-calendar-timezone.spec.ts',
            '--include=**/weight-trend-card.spec.ts',
            '--include=**/measurement-history-chart.spec.ts',
            '--include=**/measurement-history-calendar.spec.ts',
            '--include=**/measurement-history-pager.spec.ts',
            '--include=**/dashboard-calendar-timezone.spec.ts',
            '--include=**/navigation.service.spec.ts',
            '--include=**/meal-calendar-timezone.spec.ts',
            '--include=**/statistics-export.mapper.spec.ts',
            '--include=**/user-manage-form.mapper.spec.ts',
        ],
        { stdio: 'inherit', env: { ...process.env, TZ: zone } },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}
