#!/usr/bin/env python3
"""Bounded, read-only production probes. Publish numeric aggregates atomically.

Run as a short-lived root systemd service. Never log subprocess output: it can
contain private diagnostics. Failed components publish success=0 and no invented
measurements. Service/database labels come from the fixed inventory below.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import hashlib
import http.client
import json
import math
import os
import pathlib
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.parse

from external_monitor import run_probes as public_probe_run

PROC_ROOT = pathlib.Path("/proc")

SERVICES = frozenset([
    "api", "job-manager", "telegram-bot", "client-ssr", "nginx", "postgres",
    "redis", "rabbitmq", "mail-relay", "mail-inbox", "mailrelay-postgres",
    "mailinbox-postgres", "tech-radar", "bugtriage-api", "bugtriage-postgres",
])
DATABASES = {
    "main": "fooddiary-postgres-1", "mailrelay": "fooddiary-mailrelay-postgres-1",
    "mailinbox": "fooddiary-mailinbox-postgres-1",
    "bugtriage": "fooddiary-bugtriage-bugtriage-postgres-1",
}
BACKUPS = ("fooddiary", "mailrelay", "mailinbox")
JOB_INTERVALS = {
    "fasting.notifications": 60, "achievements.evaluation_outbox": 60,
    "billing.cancellation-email": 60, "billing.cancellation-telegram": 60, "billing.webhook-inbox": 60,
    "email.outbox": 60, "images.object_deletion_outbox": 60,
    "notifications.web_push_outbox": 60, "notifications.personal_reminders": 60,
    "atomic-command-receipts.cleanup": 900, "users.pending_body_goals": 900,
    "weekly_analysis.scheduler": 300, "weekly_analysis.processing": 60,
    "weekly_analysis.notification": 300,
    "weekly_goals.reminders": 900, "billing.renewal": 3600,
    "billing.paddle-notification-recovery": 3600, "images.cleanup": 3600,
    "dietologist.client_task_reminders": 3600, "notifications.cleanup": 86400,
    "users.cleanup": 86400, "users.login_events_cleanup": 86400,
    "users.sessions_cleanup": 86400, "marketing.attribution_cleanup": 86400,
    "fasting.telemetry_cleanup": 86400, "admin.mcp_drafts_cleanup": 86400,
}
# Only these fixed dimensions may appear outside PostgreSQL. Exhaustion is
# terminal even on old rows that still have a (now meaningless) next attempt.
BILLING_QUEUES = ("webhook", "cancellation_email", "cancellation_telegram")
BILLING_SQL = """
BEGIN READ ONLY;
SET LOCAL statement_timeout = '3000ms';
WITH pending AS (
    SELECT 'webhook' AS queue, "AttemptCount" AS attempts,
           coalesce("NextAttemptAtUtc", "ReceivedAtUtc") AS due, NULL::timestamptz AS dispatch
    FROM "BillingWebhookEvents" WHERE "Status" IN ('received', 'failed')
    UNION ALL
    SELECT 'cancellation_email', "ConfirmationEmailAttemptCount",
           coalesce("ConfirmationEmailNextAttemptAtUtc", "RequestedAtUtc"), NULL
    FROM "BillingCancellations" WHERE "ConfirmationEmailHandledAtUtc" IS NULL
    UNION ALL
    SELECT 'cancellation_telegram', "ConfirmationTelegramAttemptCount",
           coalesce("ConfirmationTelegramNextAttemptAtUtc", "RequestedAtUtc"), "ConfirmationTelegramDispatchStartedAtUtc"
    FROM "BillingCancellations" WHERE "Provider" = 'TelegramStars' AND "ConfirmationTelegramHandledAtUtc" IS NULL
), counts AS (
    SELECT queue, count(*) FILTER (WHERE dispatch IS NULL AND attempts >= 10) AS exhausted,
           count(*) FILTER (WHERE dispatch IS NULL AND attempts < 10 AND due < now() - interval '5 minutes') AS overdue,
           count(*) FILTER (WHERE dispatch < now() - interval '15 minutes') AS uncertain
    FROM pending GROUP BY queue
)
SELECT coalesce(json_object_agg(queue, json_build_array(exhausted, overdue, uncertain)), '{}'::json) FROM counts;
COMMIT;
"""
# Match the eligibility conditions in RecipeModerationProcessor. A future
# backoff or a live lease is not a waiting item. Observe the backlog even
# when JobManager is down, the store is disabled or processing is paused.
WORKER_QUEUES = ("food_recognition", "recipe_moderation", "recipe_observation")
WORKER_SQL = """
BEGIN READ ONLY;
SET LOCAL statement_timeout = '3000ms';
SELECT json_build_object(
    'food_recognition', (SELECT greatest(0, extract(epoch FROM now() - min("CreatedOnUtc")))::bigint
        FROM "FoodRecognitionJobs" WHERE "Status" = 'Queued'),
    'recipe_moderation', (SELECT greatest(0, extract(epoch FROM now() - min("NextAttemptAt")))::bigint
        FROM "RecipePublicationRevisions" WHERE "IsCurrent" AND "NextAttemptAt" <= now()
        AND ("LeaseUntil" IS NULL OR "LeaseUntil" <= now())),
    'recipe_observation', (SELECT greatest(0, extract(epoch FROM now() - min("ShadowNextAttemptAt")))::bigint
        FROM "RecipePublicationRevisions" WHERE "ShadowNextAttemptAt" <= now()
        AND ("ShadowLeaseUntil" IS NULL OR "ShadowLeaseUntil" <= now())),
    'moderation_blocked', (SELECT count(*) FROM "RecipePublicationRevisions"
        WHERE "IsCurrent" AND "Status" = 'CheckDelayed' AND "NextAttemptAt" IS NULL),
    'recognition_failed', (SELECT count(*) FROM "FoodRecognitionJobs"
        WHERE "Status" = 'Failed' AND "UpdatedOnUtc" >= now() - interval '15 minutes'));
COMMIT;
"""
POSTGRES_SQL = """
BEGIN READ ONLY;
SET LOCAL statement_timeout = '3000ms';
SELECT json_build_object(
 'connections', (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend'),
 'connections_max', current_setting('max_connections')::int,
 'active', (SELECT count(*) FROM pg_stat_activity WHERE state = 'active' AND pid <> pg_backend_pid()),
 'waiting_locks', (SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'),
 'idle_in_transaction', (SELECT count(*) FROM pg_stat_activity WHERE state LIKE 'idle in transaction%'),
 'oldest_transaction_seconds', (SELECT coalesce(max(extract(epoch FROM clock_timestamp()-xact_start)),0) FROM pg_stat_activity WHERE pid <> pg_backend_pid()),
 'deadlocks_total', (SELECT coalesce(sum(deadlocks),0) FROM pg_stat_database),
 'commits_total', (SELECT coalesce(sum(xact_commit),0) FROM pg_stat_database),
 'rollbacks_total', (SELECT coalesce(sum(xact_rollback),0) FROM pg_stat_database),
 'size_bytes', pg_database_size(current_database()));
COMMIT;
"""


class UnixHTTPConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect("/var/run/docker.sock")


def docker_get(path):
    connection = UnixHTTPConnection("localhost", timeout=4)
    try:
        connection.request("GET", "/v1.44" + path)
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError("Docker probe failed")
        body = response.read(4 * 1024 * 1024 + 1)
        if len(body) > 4 * 1024 * 1024:
            raise ValueError("Docker response limit")
        return json.loads(body)
    finally:
        connection.close()


def run(args, timeout=8, *, input_text=None):
    result = subprocess.run(args, input=input_text, capture_output=True, text=True, timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError("Probe command failed")
    if len(result.stdout) > 1024 * 1024:
        raise ValueError("Probe response limit")
    return result.stdout


class Metrics:
    def __init__(self):
        self.lines = []
        self.types = set()

    def add(self, name, value, kind="gauge", **labels):
        number = float(value)
        if not math.isfinite(number) or number < 0:
            raise ValueError("Invalid observation")
        name = "fooddiary_" + name
        if name not in self.types:
            help_text = {
                "fooddiary_collector_component_success": "One for a completed valid probe, zero on failure; failed observations are omitted.",
                "fooddiary_container_restarts": "Current Docker restart-count snapshot; resets when the container is replaced.",
                "fooddiary_container_process_open_fds": "Open file descriptors sampled for the container primary process.",
                "fooddiary_container_process_max_fds": "Effective soft open-file limit of the same primary process; absent for an unlimited limit.",
                "fooddiary_backup_verified": "One when the newest completed dump matches its SHA256 manifest; does not prove a full restore.",
                "fooddiary_backup_last_success_timestamp_seconds": "Modification time of the newest checksum-verified dump; zero for a corrupt newest dump.",
                "fooddiary_public_probe_tls_seconds_remaining": "Remaining verified public TLS certificate lifetime in seconds.",
            }.get(name, "FoodDiary " + name.removeprefix("fooddiary_").replace("_", " ") + ".")
            self.lines.append(f"# HELP {name} {help_text}")
            self.lines.append(f"# TYPE {name} {kind}")
            self.types.add(name)
        tags = ",".join(f"{k}={json.dumps(str(v), ensure_ascii=True)}" for k, v in sorted(labels.items()))
        self.lines.append(f"{name}" + ("{" + tags + "}" if tags else "") + f" {number:.12g}")

    def render(self):
        return "\n".join(self.lines) + "\n"

    def merge(self, other):
        for line in other.lines:
            if line.startswith("# HELP ") and line.split()[2] in self.types:
                continue
            if line.startswith("# TYPE "):
                name = line.split()[2]
                if name in self.types:
                    continue
                self.types.add(name)
            self.lines.append(line)


def container_state(info):
    state = info["State"]
    # Python 3.10 accepts microseconds; Docker reports nanosecond precision.
    started_text = re.sub(r"(\.\d{6})\d+", r"\1", state["StartedAt"])
    started = dt.datetime.fromisoformat(started_text.replace("Z", "+00:00")).timestamp()
    return {
        "running": int(state["Running"]),
        "healthy": int(state["Running"] and state.get("Health", {}).get("Status", "healthy") == "healthy"),
        "restarts": info["RestartCount"],
        "oom_killed": int(state.get("OOMKilled", False)),
        "started_timestamp_seconds": started,
    }


def container_resources(info, stats):
    memory = stats.get("memory_stats", {})
    if "usage" not in memory or "total_usage" not in stats.get("cpu_stats", {}).get("cpu_usage", {}):
        raise ValueError("Incomplete Docker resource observation")
    cache = memory.get("stats", {}).get("inactive_file", memory.get("stats", {}).get("cache", 0))
    return {
        "memory_working_set_bytes": max(0, memory.get("usage", 0) - cache),
        "memory_limit_bytes": memory.get("limit", 0),
        "cpu_usage_seconds_total": stats.get("cpu_stats", {}).get("cpu_usage", {}).get("total_usage", 0) / 1e9,
        "cpu_limit_cores": info.get("HostConfig", {}).get("NanoCpus", 0) / 1e9,
    }


def running_containers():
    inventory = docker_get("/containers/json?all=true")
    # Aggregate blue/green generations under their stable service. Completed
    # migration/init containers and the legacy static image are not workloads.
    selected = {}
    for item in inventory:
        labels = item.get("Labels", {})
        project = labels.get("com.docker.compose.project", "")
        if project not in {"fooddiary", "fooddiary-bugtriage"}:
            continue
        service = labels.get("com.docker.compose.service", "")
        if project == "fooddiary-bugtriage" and service == "api":
            service = "bugtriage-api"
        service = service.removesuffix("-green")
        if service not in SERVICES:
            continue
        if item["State"] == "running":
            selected.setdefault(service, []).append(item["Id"])
    return [(service, identifier) for service, ids in selected.items() for identifier in ids]


def collect_container_observations(observe, containers=None):
    totals = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        for service, values in executor.map(observe, running_containers() if containers is None else containers):
            previous = totals.setdefault(service, {})
            for key, value in values.items():
                if key == "started_timestamp_seconds":
                    previous[key] = max(previous.get(key, 0), value)
                else:
                    previous[key] = previous.get(key, 0) + value
    return totals


def collect_containers(metrics, containers=None):
    def observe(item):
        service, container_id = item
        return service, container_state(docker_get(f"/containers/{container_id}/json"))
    totals = collect_container_observations(observe, containers)
    for service in sorted(SERVICES):
        metrics.add("container_running", totals.get(service, {}).get("running", 0), service=service)
        for key, value in totals.get(service, {}).items():
            if key != "running":
                metrics.add("container_" + key, value, service=service)


def collect_container_resources(metrics, containers=None):
    # Docker statistics can time out during image extraction/recreation. Keep
    # their failure boundary separate from running/health/restart/OOM evidence.
    def observe(item):
        service, container_id = item
        info = docker_get(f"/containers/{container_id}/json")
        stats = docker_get(f"/containers/{container_id}/stats?stream=false&one-shot=true")
        return service, container_resources(info, stats)
    for service, values in collect_container_observations(observe, containers).items():
        for key, value in values.items():
            kind = "counter" if key == "cpu_usage_seconds_total" else "gauge"
            metrics.add("container_" + key, value, kind, service=service)


def process_file_descriptors(info):
    state = info["State"]
    pid = state["Pid"]
    if not state["Running"] or type(pid) is not int or pid <= 0:
        raise ValueError("Container primary process is not running")
    process = PROC_ROOT / str(pid)

    def start_time():
        # Field 22 follows the parenthesized command, which can contain spaces,
        # parentheses, and non-UTF-8 bytes.
        fields = (process / "stat").read_bytes().rpartition(b") ")[2].split()
        if len(fields) <= 19 or not fields[19].isdigit():
            raise ValueError("Invalid primary process identity")
        return fields[19]

    started = start_time()
    limits = (process / "limits").read_text(encoding="ascii")
    limit = re.search(r"^Max open files[ \t]+([0-9]+|unlimited)[ \t]+(?:[0-9]+|unlimited)[ \t]+files[ \t]*$",
                      limits, re.MULTILINE)
    if limit is None:
        raise ValueError("Missing primary process file limit")
    # Count directory entries without exposing descriptor targets.
    with os.scandir(process / "fd") as descriptors:
        values = {"open_fds": sum(1 for _ in descriptors)}
    if start_time() != started:
        raise RuntimeError("Primary process changed during observation")
    if limit[1] != "unlimited":
        values["max_fds"] = int(limit[1])
    return values


def collect_container_file_descriptors(metrics, containers):
    def observe(item):
        service, container_id = item
        path = f"/containers/{container_id}/json"
        info = docker_get(path)
        values = process_file_descriptors(info)
        state = info["State"]
        current = docker_get(path)["State"]
        if not current["Running"] or current["Pid"] != state["Pid"] or current["StartedAt"] != state["StartedAt"]:
            raise RuntimeError("Container restarted during observation")
        raw_service = info["Config"]["Labels"]["com.docker.compose.service"]
        slot = "primary"
        if service in {"api", "client-ssr"}:
            slot = "green" if raw_service.endswith("-green") else "blue"
        return (service, slot), values

    # Each slot has its own limit. A duplicate label set cannot be interpreted
    # as one process, and no samples are published until the probe completes.
    observations = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        for identity, values in executor.map(observe, containers):
            if identity in observations:
                raise ValueError("Duplicate container primary process slot")
            observations[identity] = values
    for (service, slot), values in observations.items():
        for key, value in values.items():
            metrics.add("container_process_" + key, value, service=service, slot=slot)


def query_postgres(container, sql):
    command = 'exec psql --no-password --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v ON_ERROR_STOP=1 -XqAt -c "$1"'
    return json.loads(run(["docker", "exec", container, "sh", "-c", command, "probe", sql]))


def collect_billing_queues(metrics):
    values = query_postgres(DATABASES["main"], BILLING_SQL)
    if not isinstance(values, dict) or set(values) - set(BILLING_QUEUES):
        raise ValueError("Unexpected Billing queue")
    for queue in BILLING_QUEUES:
        counts = values.get(queue, [0, 0, 0])
        if not isinstance(counts, list) or len(counts) != 3 or any(type(v) is not int or v < 0 for v in counts):
            raise ValueError("Invalid Billing queue counts")
        metrics.add("billing_queue_exhausted", counts[0], queue=queue)
        metrics.add("billing_queue_overdue", counts[1], queue=queue)
        if queue == "cancellation_telegram":
            metrics.add("billing_telegram_dispatch_uncertain", counts[2])


def collect_worker_queues(metrics):
    values = query_postgres(DATABASES["main"], WORKER_SQL)
    keys = {*WORKER_QUEUES, "moderation_blocked", "recognition_failed"}
    if (not isinstance(values, dict) or set(values) != keys or
            any(type(value) is not int or value < 0 for value in values.values())):
        raise ValueError("Invalid worker queue metrics")
    for worker in WORKER_QUEUES:
        metrics.add("worker_queue_age_seconds", values[worker], fooddiary_worker_name=worker)
    metrics.add("recipe_moderation_blocked", values["moderation_blocked"])
    metrics.add("food_recognition_failed_15m", values["recognition_failed"])


def collect_postgres(metrics, alias, container):
    values = query_postgres(container, POSTGRES_SQL)
    for key, value in values.items():
        metrics.add("postgres_" + key, value, "counter" if key.endswith("_total") else "gauge", database=alias)


def parse_redis(text):
    return dict(line.split(":", 1) for line in text.splitlines() if line and not line.startswith("#") and ":" in line)


def collect_redis(metrics):
    info = parse_redis(run(["docker", "exec", "fooddiary-redis-1", "redis-cli", "--raw", "INFO"]))
    fields = {
        "used_memory": "memory_used_bytes", "maxmemory": "memory_max_bytes",
        "connected_clients": "connected_clients", "blocked_clients": "blocked_clients",
        "evicted_keys": "evicted_keys_total", "keyspace_hits": "keyspace_hits_total",
        "keyspace_misses": "keyspace_misses_total", "total_commands_processed": "commands_total",
        "rejected_connections": "rejected_connections_total", "uptime_in_seconds": "uptime_seconds",
    }
    for source, name in fields.items():
        metrics.add("redis_" + name, info[source], "counter" if name.endswith("_total") else "gauge")


def collect_rabbitmq(metrics):
    # Match MailRelayBrokerOptions and the service environment projected by Compose.
    # Keep vhost and queue names out of Docker exec events, logs and Prometheus.
    env = docker_get("/containers/fooddiary-mail-relay-1/json")["Config"]["Env"]
    settings = {}
    for entry in env:
        key, _, value = entry.partition("=")
        if key.casefold() in ("mailrelaybroker__virtualhost", "mailrelaybroker__queuename"):
            settings[key.casefold()] = value
    vhost = settings.get("mailrelaybroker__virtualhost", "/")
    outbound = settings.get("mailrelaybroker__queuename", "fooddiary.mailrelay.outbound")
    if not vhost.strip() or vhost.startswith("-") or "\n" in vhost or "\r" in vhost or not outbound.strip():
        raise ValueError("Invalid MailRelay broker settings")

    # One bounded CLI invocation. Read one literal line without evaluating its contents.
    command = ('IFS= read -r vhost || exit 1; '
               'exec rabbitmqctl -q --timeout 5 list_queues -p "$vhost" --formatter json '
               'name messages_ready messages_unacknowledged consumers')
    queues = json.loads(run(["docker", "exec", "-i", "-e", "RABBITMQ_CTL_ERL_ARGS=+S 1:1 +A 1",
                             "fooddiary-rabbitmq-1", "sh", "-c", command], timeout=20, input_text=vhost + "\n"))
    fields = ("messages_ready", "messages_unacknowledged", "consumers")
    if not isinstance(queues, list) or any(
        not isinstance(row, dict) or not isinstance(row.get("name"), str)
        or any(type(row.get(key)) is not int or row[key] < 0 for key in fields)
        for row in queues
    ):
        raise ValueError("Invalid RabbitMQ queue observation")
    work = [row for row in queues if row["name"] == outbound]
    if len(work) != 1:
        raise ValueError("Missing or ambiguous MailRelay work queue")
    metrics.add("rabbitmq_queues", len(queues))
    for key in fields:
        metrics.add("rabbitmq_" + key, sum(q[key] for q in queues))
    # Retry and dead-letter queues intentionally have no consumer.
    metrics.add("rabbitmq_queues_without_consumers", int(work[0]["messages_ready"] > 0 and work[0]["consumers"] == 0))


def backup_observation(root, label):
    directories = sorted((p for p in root.iterdir() if p.is_dir() and len(p.name) == 16 and p.name.endswith("Z")), reverse=True)
    # Only the newest completed set counts. A missing/corrupt newest member must
    # never be hidden by falling back to an older successful set.
    if not directories:
        raise FileNotFoundError("No completed backup")
    directory = directories[0]
    dump = directory / (label + ".dump")
    manifest = directory / "SHA256SUMS"
    expected = {}
    for line in manifest.read_text(encoding="ascii").splitlines():
        digest, filename = line.split(maxsplit=1)
        expected[filename.lstrip("*")] = digest
    digest = hashlib.sha256()
    with dump.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    valid = dump.stat().st_size > 0 and digest.hexdigest() == expected.get(dump.name)
    return {"size_bytes": dump.stat().st_size, "verified": int(valid),
            "last_success_timestamp_seconds": dump.stat().st_mtime if valid else 0}


def collect_backup(metrics, root, label):
    for key, value in backup_observation(root, label).items():
        metrics.add("backup_" + key, value, database=label)


def collect_public(metrics):
    run = public_probe_run(check_origin=True)
    print(json.dumps(run), flush=True)
    for observation in run["observations"]:
        for field in ["success", "duration_seconds"]:
            metrics.add("public_probe_" + field, observation[field], target=observation["target"])
        metrics.add("public_probe_tls_seconds_remaining", observation["tls_days_remaining"]*86400, target=observation["target"])


def atomic_write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(prefix=".fooddiary-", dir=path.parent)
    try:
        with os.fdopen(descriptor, "w", encoding="ascii", newline="\n") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temporary, 0o644)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def collect(root):
    metrics = Metrics()
    probes = [("redis", collect_redis), ("rabbitmq", collect_rabbitmq), ("public", collect_public)]
    probes += [("postgres_" + a, lambda m, a=a, c=c: collect_postgres(m, a, c)) for a, c in DATABASES.items()]
    if "main" in DATABASES:
        probes.append(("billing_queues", collect_billing_queues))
        probes.append(("worker_queues", collect_worker_queues))
    probes += [("backup_" + b, lambda m, b=b: collect_backup(m, root, b)) for b in BACKUPS]
    def perform(item):
        component, probe = item
        partial = Metrics()
        try:
            probe(partial)
        except (OSError, ValueError, RuntimeError, KeyError, subprocess.SubprocessError, http.client.HTTPException) as error:
            # Never stringify exceptions: commands, response bodies and private
            # diagnostics can be embedded in their message or subprocess output.
            print(f"FoodDiary metric probe failed: component={component}; error={type(error).__name__}", file=sys.stderr)
            return component, None
        else:
            return component, partial
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        # Share one fresh inventory (or its failure) so independent probes do
        # not compete for the same slow Docker listing on a busy daemon.
        containers = executor.submit(running_containers)
        docker_probes = [
            ("containers", lambda m: collect_containers(m, containers.result())),
            ("container_resources", lambda m: collect_container_resources(m, containers.result())),
            ("container_file_descriptors", lambda m: collect_container_file_descriptors(m, containers.result())),
        ]
        for component, partial in executor.map(perform, docker_probes + probes):
            if partial is not None:
                metrics.merge(partial)
            metrics.add("collector_component_success", int(partial is not None), component=component)
    for job, interval in JOB_INTERVALS.items():
        metrics.add("job_expected_interval_seconds", interval, fooddiary_job_name=job)
    metrics.add("collector_last_run_timestamp_seconds", time.time())
    return metrics.render()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=pathlib.Path, default=pathlib.Path("/var/lib/prometheus/node-exporter/fooddiary.prom"))
    parser.add_argument("--backup-root", type=pathlib.Path, default=pathlib.Path("/var/backups/fooddiary/postgres"))
    args = parser.parse_args()
    started = time.monotonic()
    text = collect(args.backup_root)
    text += f"# HELP fooddiary_collector_duration_seconds Wall-clock duration of the completed probe cycle.\n# TYPE fooddiary_collector_duration_seconds gauge\nfooddiary_collector_duration_seconds {time.monotonic()-started:.6f}\n"
    atomic_write(args.output, text)


if __name__ == "__main__":
    main()
