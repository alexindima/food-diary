# Shared audit infrastructure

Own audit adapters and explicit service registration. Consume the same scoped
SharedPersistenceDbContext so owner changes and shared records commit together.
Do not reference module implementations, the complete migration model or hosts.
Do not register persistence coordination implicitly. The scoped IAuditLogger
captures immutable fields for the command's post-commit queue. Keep the singleton
structured writer internal. The queue is best effort. Mandatory journal records
must participate in the shared transaction. Preserve SQL and cancellation.
