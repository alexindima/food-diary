# ADR 0068. Production MailRelay crash capture

- Status: Proposed
- Date: 2026-12-26
- Owners: MailRelay and deployment operations
- Related: [0057](0057-opt-in-native-diagnostics.md), [0060](0060-single-host-blue-green-deployment.md)
- Supersedes: None. The Job Manager decision in 0057 remains in force.

## Context

MailRelay recovered twice after exit 139 without evidence of the failing
native frame. The regular host collector sampled a different virtual host.
Waiting for manual intervention after an exit loses the opportunity to capture
the fault. These observations do not establish message loss or a shared cause.

## Decision drivers

Capture future native faults without exposing message contents, unbounded
storage, unrestricted debugging or diagnostic limits on ordinary writes.
Keep existing host-specific probes and the deployment ordering guarantees.

## Considered options

1. Enable capture manually after an incident. This leaves gaps after releases.
2. Apply the bounded overlay in the existing production MailRelay task.
3. Put capture in the base image. This extends diagnostic privileges to every environment.

## Decision

Choose option 2. Each authorized production deployment configures MailRelay
with triage capture and a separate, network-isolated retention helper.
Only MailRelay gains SYS_PTRACE. The base image, base Compose file and Job
Manager retain their previous defaults. Keep the 256 MiB private tmpfs,
four-file and seven-day retention limits and restricted retrieval of 0057.
Use the existing release digest, readiness checks and auxiliary phase.
The deployment owns just the RabbitMQ probe and its bounded command helper
on the existing metrics host.

## Consequences

The next crash can provide native frames. The capability remains enabled on
the production relay between releases. Dumps can contain sensitive data,
can be incomplete and are lost when the last mount or host stops.
An unrecognized collector change blocks preflight. A failed relay start
triggers plain-service recovery. A failed metrics check restores the changed
collector. Both failures stay visible in the release result.

## Enforcement

The [deployment tests](../../scripts/deploy/test_parallel_tasks.py),
[collector tests](../../scripts/deploy/test_install_rabbitmq_probe.py) and
[native crash fixture](../../scripts/deploy/test_runtime_diagnostics_docker.py)
exercise ordering, fallback, fresh observations and bounded storage.

## Follow-up

Check the first authorized deployment and review the need for continued
capture once a trace identifies the cause. See the
[production runbook](../backend/PRODUCTION_RUNTIME_DIAGNOSTICS.md).
