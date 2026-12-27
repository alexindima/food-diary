# Dietologist consumer contracts

Dashboard consumes IDietologistDashboardAccessService and DietologistDashboardAccess. Dietologist translates invitation permissions into readable sections and goals, then rechecks the same relationship before audited delivery. Keep DietologistPermissionsReadModel for collaboration reads. Preserve result errors and cancellation. Do not expose repositories or aggregates.

Own SendClientTaskRemindersCommand, dispatched only by the trusted scheduler. It opts into the common command transaction behavior so notifications and task marks are committed together.
