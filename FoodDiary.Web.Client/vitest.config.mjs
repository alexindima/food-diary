// Angular assigns a directory per project unless the local wrapper owns this run.
const localReportsDirectory = process.env.FOODDIARY_LOCAL_COVERAGE_REPORTS_DIRECTORY;

export default {
    test: {
        maxWorkers: 4,
        coverage: {
            ...(localReportsDirectory && { reportsDirectory: localReportsDirectory, clean: false }),
            reportOnFailure: true,
            reporter: ['text-summary', 'html', 'json', 'json-summary', 'lcov'],
        },
    },
};
