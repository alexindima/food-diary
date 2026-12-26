"""Execute the deployment shell against isolated tools; never contact Docker or a host."""

import json
import os
from pathlib import Path
import re
import shutil
import shlex
import signal
import socket
import subprocess
import tempfile
import textwrap
import threading
import unittest


ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "scripts/deploy/parallel_tasks.sh"
SHA = "a" * 40

TRACE = r'''
import json, os, socket
from pathlib import Path

def emit(name, **values):
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as connection:
        connection.sendto(json.dumps(dict(name=name, **values)).encode(), os.environ['EVENT_SOCKET'])

def gate(name):
    path = Path(os.environ['FIXTURE']) / 'gates' / name
    if path.exists():
        descriptor = os.open(path, os.O_RDWR)
        emit('gate', gate=name)
        try:
            os.read(descriptor, 1)
        finally:
            os.close(descriptor)
'''

TOOL = r'''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
from trace_fixture import emit, gate
tool, arguments = Path(sys.argv[0]).name, sys.argv[1:]
emit('command', tool=tool, arguments=arguments,
     compose_parallel_limit=os.environ.get('COMPOSE_PARALLEL_LIMIT'))
if tool == 'docker':
    if any('pg_dump' in value for value in arguments):
        emit('backup')
        if os.environ.get('FAIL_BACKUP'):
            sys.exit(23)
        print('verified fixture dump')
    elif 'pg_restore' in arguments:
        assert sys.stdin.read().strip()
        gate('backup-verify')
        if os.environ.get('FAIL_VERIFY'):
            sys.exit(24)
        emit('backup_verified')
    elif 'run' in arguments and any(value.endswith('db-init') for value in arguments):
        service = next(value for value in arguments if value.endswith('db-init'))
        emit('initializer_start', service=service)
        gate('initializer-' + service)
        if service == 'db-init' and os.environ.get('FAIL_MAIN'):
            emit('main_failed')
            sys.exit(31)
        emit('initializer_end', service=service)
    elif 'up' in arguments:
        service = arguments[-1]
        emit('service', service=service)
        if service == 'tech-radar':
            gate('tech-radar')
        if service == 'mail-relay-diagnostics-retention' and os.environ.get('FAIL_KEEPER'):
            sys.exit(19)
        if service == 'mail-relay' and os.environ.get('FAIL_CAPTURE') and '-f' in arguments:
            sys.exit(20)
        if service == 'mail-relay' and os.environ.get('FAIL_AUXILIARY'):
            sys.exit(17)
        if service == 'mail-inbox':
            assert '--wait' in arguments
            assert arguments[arguments.index('--wait-timeout') + 1] == '240'
            gate('mail-inbox-health')
            if os.environ.get('FAIL_MAIL_INBOX_HEALTH'):
                sys.exit(18)
            emit('mail_inbox_ready')
    elif arguments[:1] == ['create']:
        print('fixture-image')
    elif arguments[:1] == ['cp']:
        destination = Path(arguments[-1])
        destination.mkdir(parents=True, exist_ok=True)
        (destination / 'index.html').write_text('fixture')
elif tool == 'curl':
    if any('/internal/version' in value for value in arguments):
        print(json.dumps({'commitSha': os.environ['DEPLOY_COMMIT_SHA'],
                          'imageTag': os.environ['DEPLOY_IMAGE_TAG']}, separators=(',', ':')))
    elif any('/health/ready' in value for value in arguments):
        emit('api_ready')
        print('Healthy')
    elif '--write-out' in arguments:
        print('401')
'''

BUG_TRIAGE = '''from trace_fixture import emit, gate
emit('initializer_start', service='bugtriage')
gate('initializer-bugtriage')
emit('initializer_end', service='bugtriage')
emit('bugtriage_started')
gate('bugtriage')
emit('bugtriage_finished')
'''


HANDOVER = '''from pathlib import Path
import os, subprocess, sys
from trace_fixture import emit, gate
command = sys.argv[1]
mode = os.environ.get('RELEASE_MODE', 'maintenance')
marker = Path(os.environ['FIXTURE']) / 'migration-started'
prefix = ['docker', 'compose', '--profile', 'backend', '--profile', 'full']
api, ssr = ('api-green', 'client-ssr-green') if mode == 'overlap' else ('api', 'client-ssr')
emit('handover', command=command, mode=mode)
if command == 'plan':
    print(mode)
elif command == 'auxiliary-phase':
    print(os.environ.get('AUXILIARY_PHASE', 'before-switch'))
elif command == 'migration-started':
    marker.touch()
elif command == 'begin-maintenance':
    emit('maintenance_enabled')
elif command == 'migrate' and (mode == 'maintenance' or os.environ.get('APPROVED_MIGRATION')):
    marker.touch()
    subprocess.run(prefix + ['run', '-T', '--rm', '--no-deps', 'db-init', 'update'], check=True)
elif command in ('start-api', 'start-ssr'):
    service = api if command == 'start-api' else ssr
    subprocess.run(prefix + ['up', '-d', '--force-recreate', '--no-deps', service], check=True)
    if command == 'start-api':
        gate('api-ready')
        emit('api_ready')
elif command == 'switch':
    emit('nginx_reload')
elif command == 'finish':
    emit('retired')
elif command == 'abort' and mode == 'maintenance' and not marker.exists():
    subprocess.run(prefix + ['start', 'api', 'telegram-bot', 'job-manager'], check=True)
'''


@unittest.skipUnless(os.name == "posix", "Run POSIX deployment tests in a Linux container on Windows")
class DeploymentFixture(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="fd-deploy-")
        self.root = Path(self.temporary.name)
        self.events = []
        self.condition = threading.Condition()
        self.processes = []
        self.socket = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        self.socket.bind(str(self.root / "events.sock"))
        self.reader = threading.Thread(target=self.read_events, daemon=True)
        self.reader.start()
        self.bin = self.root / "bin"
        self.bin.mkdir()
        (self.bin / "trace_fixture.py").write_text(TRACE)
        for name in ("docker", "curl", "logrotate"):
            path = self.bin / name
            path.write_text(TOOL)
            path.chmod(0o700)
        (self.root / "gates").mkdir()
        self.environment = dict(os.environ, PATH=str(self.bin) + os.pathsep + os.environ["PATH"],
                                PYTHONPATH=str(self.bin), EVENT_SOCKET=str(self.root / "events.sock"),
                                FIXTURE=str(self.root), DEPLOY_COMMIT_SHA=SHA, DEPLOY_IMAGE_TAG="sha-" + SHA)
        self.environment['DEPLOY_MODE'] = 'auto'

    def tearDown(self):
        for path in (self.root / "gates").iterdir():
            self.release(path.name)
        for process in self.processes:
            try:
                process.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.communicate(timeout=5)
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as connection:
            connection.sendto(b'{"name":"stop"}', str(self.root / "events.sock"))
        self.reader.join(timeout=5)
        self.socket.close()
        self.temporary.cleanup()

    def read_events(self):
        while True:
            event = json.loads(self.socket.recv(8192))
            if event["name"] == "stop":
                return
            with self.condition:
                self.events.append(event)
                self.condition.notify_all()

    def wait_for(self, predicate, timeout=5):
        with self.condition:
            return self.condition.wait_for(lambda: predicate(self.events), timeout=timeout)

    def make_gate(self, name):
        os.mkfifo(self.root / "gates" / name)

    def release(self, name):
        try:
            descriptor = os.open(self.root / "gates" / name, os.O_WRONLY | os.O_NONBLOCK)
        except (FileNotFoundError, OSError):
            return
        try:
            os.write(descriptor, b"1")
        finally:
            os.close(descriptor)

    def start(self, script, **environment):
        path = self.root / f"script-{len(self.processes)}.sh"
        path.write_text(script)
        wrapper = '''bash "$1"; code=$?; python3 -c 'from trace_fixture import emit; import sys; emit("process_exit", code=int(sys.argv[1]), identity=sys.argv[2])' "$code" "$2"; exit "$code"'''
        identity = str(len(self.processes))
        process = subprocess.Popen(["bash", "-c", wrapper, "fixture", str(path), identity], cwd=self.root,
                                   env=self.environment | environment, text=True,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        self.processes.append(process)
        process.fixture_identity = identity
        return process

    def result(self, process):
        output, _ = process.communicate(timeout=15)
        self.assertTrue(self.wait_for(lambda rows: any(row["name"] == "process_exit" and
                                                     row["identity"] == process.fixture_identity for row in rows)))
        return process.returncode, output

    def workflow(self):
        workflow = (ROOT / ".github/workflows/deploy.yml").read_text()
        source = textwrap.dedent(workflow.split("<< 'SCRIPT_EOF'\n", 1)[1].split("          SCRIPT_EOF", 1)[0])
        source = re.sub(r"\$\{\{.*?\}\}", "fixture", source)
        source = source.replace('"/tmp/fooddiary-deploy-', f'"{self.root}/task-logs-')
        for prefix in ("/opt/fooddiary", "/var/www", "/var/log", "/var/backups", "/var/lock", "/etc"):
            source = source.replace(prefix, str(self.root / prefix.lstrip("/")))
        application = self.root / "opt/fooddiary"
        scripts = application / "scripts/deploy"
        scripts.mkdir(parents=True, exist_ok=True)
        if HELPER.exists():
            shutil.copy(HELPER, scripts / HELPER.name)
        for name in ("install_nginx_logrotate.py", "configure_forwarded_proxy.py", "configure_service_environment.py"):
            (scripts / name).write_text("# isolated host policy fixture\n")
        # The state machine has its own portable/real-Nginx tests; this fixture
        # owns the shell/initializer/publication boundary only.
        (application / "docker-compose.override.yml").write_text("services: {}\n")
        (scripts / "mail-relay-diagnostics.sh.source").write_text("# fixture\n")
        (scripts / "install_rabbitmq_probe.py").write_text(
            "from trace_fixture import emit\nimport os, sys\n"
            "check = '--check' in sys.argv\nemit('probe_preflight' if check else 'probe_published')\n"
            "sys.exit(42 if os.environ.get('FAIL_PROBE_CHECK' if check else 'FAIL_PROBE') else 0)\n")
        (scripts / "blue_green.py").write_text(HANDOVER)
        (scripts / "publish_frontend.py").write_text(
            "from trace_fixture import emit\nimport os, sys\nemit('activation' if sys.argv[1] == 'activate' else 'preparation')\n"
            "sys.exit(41 if os.environ.get('FAIL_PUBLISH') else 0)\n")
        (application / "bugtriage").mkdir(exist_ok=True)
        (application / "bugtriage/deploy.py").write_text(BUG_TRIAGE)
        for relative in ("etc/fooddiary/fooddiary.env", "etc/letsencrypt/renewal-hooks/deploy/restart-fooddiary-mail-inbox.sh",
                         "opt/fooddiary/scripts/bootstrap-tech-radar-tls.sh"):
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("# fixture\n")
        for relative in ("var/lock", "var/log/nginx"):
            (self.root / relative).mkdir(parents=True, exist_ok=True)
        environment = {name: "fixture@sha256:" + "b" * 64 for name in re.findall(r"\b[A-Z_]+_IMAGE_REF\b", source)}
        return self.start(source, **environment)


class DeployWorkflowTests(DeploymentFixture):
    def test_diagnostics_use_override_and_publish_only_after_ready(self):
        code, output = self.result(self.workflow())
        self.assertEqual(0, code, output)
        names = [event["name"] for event in self.events]
        self.assertLess(names.index("probe_preflight"), names.index("maintenance_enabled"))
        calls = [e["arguments"] for e in self.events if e.get("tool") == "docker"
                 and "up" in e["arguments"] and e["arguments"][-1].startswith("mail-relay")]
        self.assertEqual([cmd[-1] for cmd in calls], ["mail-relay-diagnostics-retention", "mail-relay"])
        for cmd in calls:
            self.assertEqual([cmd[i + 1] for i, value in enumerate(cmd) if value == "-f"],
                             ["docker-compose.yml", "docker-compose.override.yml", "docker-compose.mail-relay-diagnostics.yml"])
            self.assertIn("--wait", cmd)
            self.assertIn("--no-deps", cmd)
            self.assertIn("--no-build", cmd)
            self.assertEqual("never", cmd[cmd.index("--pull") + 1])
        relay = next(i for i, row in enumerate(self.events) if row.get("service") == "mail-relay")
        self.assertLess(relay, names.index("probe_published"))
        self.assertLess(names.index("probe_published"), names.index("activation"))

    def test_failed_capture_recovers_plain_relay_without_hiding_failure(self):
        self.environment["FAIL_CAPTURE"] = "1"
        code, output = self.result(self.workflow())
        self.assertNotEqual(0, code, output)
        calls = [e["arguments"] for e in self.events if e.get("tool") == "docker"
                 and "up" in e["arguments"] and e["arguments"][-1] == "mail-relay"]
        self.assertEqual(2, len(calls))
        self.assertNotIn("docker-compose.mail-relay-diagnostics.yml", calls[-1])
        self.assertIn("--wait", calls[-1])
        self.assertFalse(any(e["name"] in {"activation", "probe_published"} for e in self.events))

    def test_probe_preflight_failure_precedes_any_migration(self):
        self.environment["FAIL_PROBE_CHECK"] = "1"
        code, output = self.result(self.workflow())
        self.assertNotEqual(0, code, output)
        self.assertFalse(any(e["name"] in {"maintenance_enabled", "initializer_start"} for e in self.events))

    def test_keeper_failure_leaves_existing_relay_running(self):
        self.environment["FAIL_KEEPER"] = "1"
        code, output = self.result(self.workflow())
        self.assertNotEqual(0, code, output)
        self.assertFalse(any(e.get("service") == "mail-relay" for e in self.events))

    def test_probe_failure_after_primary_remains_a_failure(self):
        self.environment.update(AUXILIARY_PHASE="after-primary", FAIL_PROBE="1")
        code, output = self.result(self.workflow())
        self.assertNotEqual(0, code, output)
        names = [e["name"] for e in self.events]
        self.assertLess(names.index("activation"), names.index("probe_published"))

    def test_publication_waits_for_mail_inbox_health(self):
        self.make_gate("mail-inbox-health")
        process = self.workflow()
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "mail-inbox-health" for row in rows)))
        self.assertTrue(any(row["name"] == "api_ready" for row in self.events))
        self.assertFalse(any(row["name"] in {"activation", "nginx_reload"} for row in self.events))
        self.release("mail-inbox-health")
        code, output = self.result(process)
        self.assertEqual(0, code, output)
        names = [row["name"] for row in self.events]
        self.assertLess(names.index("mail_inbox_ready"), names.index("activation"))

    def test_mail_inbox_health_failure_blocks_publication(self):
        self.environment["FAIL_MAIL_INBOX_HEALTH"] = "1"
        code, output = self.result(self.workflow())
        self.assertNotEqual(0, code, output)
        self.assertTrue(any(row["name"] == "service" and row["service"] == "mail-inbox" for row in self.events))
        self.assertFalse(any(row["name"] in {"activation", "nginx_reload"} for row in self.events))

    def test_api_ready_does_not_wait_for_independent_bugtriage(self):
        self.make_gate("bugtriage")
        process = self.workflow()
        self.assertTrue(self.wait_for(lambda rows: any(row["name"] == "api_ready" for row in rows)),
                        "API readiness must not wait for independent BugTriage")
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "bugtriage" for row in rows)))
        self.assertFalse(any(row["name"] == "activation" for row in self.events))
        self.release("bugtriage")
        code, output = self.result(process)
        self.assertEqual(0, code, output)
        names = [row["name"] for row in self.events]
        self.assertLess(names.index("api_ready"), names.index("bugtriage_finished"))
        self.assertLess(names.index("bugtriage_finished"), names.index("activation"))

    def test_unchanged_auxiliary_tasks_wait_until_primary_is_serving(self):
        self.environment["AUXILIARY_PHASE"] = "after-primary"
        self.make_gate("bugtriage")
        process = self.workflow()
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "bugtriage" for row in rows)))
        names = [row["name"] for row in self.events]
        self.assertIn("nginx_reload", names)
        self.assertIn("retired", names)
        self.assertIn("activation", names)
        self.assertLess(names.index("retired"), names.index("activation"))
        self.assertLess(names.index("activation"), names.index("bugtriage_started"))
        self.release("bugtriage")
        code, output = self.result(process)
        self.assertEqual(0, code, output)

    def test_deferred_auxiliary_failure_remains_a_deployment_failure(self):
        self.environment["AUXILIARY_PHASE"] = "after-primary"
        self.environment["FAIL_AUXILIARY"] = "1"
        code, output = self.result(self.workflow())
        self.assertNotEqual(0, code, output)
        self.assertTrue(any(row["name"] == "retired" for row in self.events))
        self.assertTrue(any(row["name"] == "activation" for row in self.events))

    def test_auxiliary_failure_blocks_frontend_after_primary_api_recovers(self):
        self.environment["FAIL_AUXILIARY"] = "1"
        self.make_gate("bugtriage")
        process = self.workflow()
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "bugtriage" for row in rows)))
        self.assertTrue(self.wait_for(lambda rows: any(row["name"] == "api_ready" for row in rows)))
        self.assertFalse(self.wait_for(lambda rows: any(row["name"] == "process_exit" for row in rows), timeout=0.2))
        self.release("bugtriage")
        code, output = self.result(process)
        self.assertNotEqual(0, code, output)
        self.assertTrue(any(row["name"] == "api_ready" for row in self.events), output)
        self.assertFalse(any(row["name"] == "activation" for row in self.events), output)

    def test_backup_failure_restores_writers_without_any_migration(self):
        for variable in ("FAIL_BACKUP", "FAIL_VERIFY"):
            with self.subTest(variable=variable):
                self.events.clear()
                self.environment[variable] = "1"
                code, output = self.result(self.workflow())
                self.assertNotEqual(0, code, output)
                self.assertFalse(any(row["name"] == "initializer_start" for row in self.events), output)
                self.assertFalse(any(row["name"] == "activation" for row in self.events), output)
                self.assertFalse(any(row["name"] == "service" and row["service"] in ("api", "mail-relay", "mail-inbox")
                                     for row in self.events), output)
                self.assertTrue(any(row["name"] == "command" and "start" in row.get("arguments", [])
                                    and "api" in row["arguments"] for row in self.events), output)
                del self.environment[variable]

    def test_auxiliary_tasks_run_one_at_a_time_after_api_readiness(self):
        self.environment["COMPOSE_PARALLEL_LIMIT"] = "2"
        self.make_gate("api-ready")
        self.make_gate("tech-radar")
        self.make_gate("mail-inbox-health")
        process = self.workflow()
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "api-ready" for row in rows)))
        self.assertFalse(self.wait_for(
            lambda rows: any(row.get("service") == "tech-radar" for row in rows), timeout=0.2))
        self.release("api-ready")

        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "tech-radar" for row in rows)))
        lock = self.root / "var/lock/fooddiary-deploy.lock"
        self.assertNotEqual(0, subprocess.run(["flock", "-n", str(lock), "true"], capture_output=True).returncode)
        self.assertFalse(self.wait_for(
            lambda rows: any(row.get("service") == "mailrelay-db-init" for row in rows), timeout=0.2))
        self.release("tech-radar")

        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "mail-inbox-health" for row in rows)))
        self.assertFalse(self.wait_for(
            lambda rows: any(row.get("service") == "bugtriage" for row in rows), timeout=0.2))
        self.release("mail-inbox-health")
        code, output = self.result(process)
        self.assertEqual(0, code, output)
        self.assertEqual(0, subprocess.run(["flock", "-n", str(lock), "true"], capture_output=True).returncode)
        compose_calls = [row for row in self.events if row.get("tool") == "docker"
                         and row["arguments"][:1] == ["compose"]]
        self.assertTrue(any("pull" in row["arguments"] for row in compose_calls))
        self.assertEqual({"1"}, {row["compose_parallel_limit"] for row in compose_calls})

    def test_main_failure_stops_before_auxiliary_tasks(self):
        self.environment["FAIL_MAIN"] = "1"
        code, output = self.result(self.workflow())
        # The controller reports a sanitized deployment failure (exit 1), while
        # the isolated provider still records the original initializer failure.
        self.assertEqual(1, code, output)
        self.assertTrue(any(row["name"] == "main_failed" for row in self.events), output)
        self.assertFalse(any(row["name"] in {"api_ready", "activation"} for row in self.events), output)
        self.assertFalse(any(row.get("service") in {"tech-radar", "mailrelay-db-init", "mailinbox-db-init", "bugtriage"}
                             for row in self.events), output)
        self.assertTrue(any(row.get("command") == "abort" for row in self.events), output)

    def test_initializers_are_serialized_across_primary_and_auxiliary_databases(self):
        services = ("db-init", "mailrelay-db-init", "mailinbox-db-init", "bugtriage")
        for service in services:
            self.make_gate("initializer-" + service)
        process = self.workflow()
        for count in range(1, 5):
            self.assertTrue(self.wait_for(lambda rows: sum(row["name"] == "initializer_start" for row in rows) >= count))
            starts = [row for row in self.events if row["name"] == "initializer_start"]
            self.assertEqual(count, len(starts))
            self.assertFalse(self.wait_for(
                lambda rows: sum(row["name"] == "initializer_start" for row in rows) > count, timeout=0.2))
            if count == 1:
                self.assertEqual("db-init", starts[0]["service"])
                self.assertFalse(any(row["name"] == "service" and row["service"] in ("api", "telegram-bot", "job-manager")
                                     for row in self.events))
            self.release("initializer-" + starts[-1]["service"])
        code, output = self.result(process)
        self.assertEqual(0, code, output)
        active = 0
        for row in self.events:
            if row["name"] == "initializer_start":
                active += 1
                self.assertEqual(1, active)
            elif row["name"] == "initializer_end":
                active -= 1
        self.assertEqual(0, active)

    def test_publication_failure_cleans_image_container_without_starting_ssr(self):
        self.environment["FAIL_PUBLISH"] = "1"
        code, output = self.result(self.workflow())
        self.assertEqual(1, code, output)
        self.assertIn("exit status 41", output)
        self.assertFalse(any(row["name"] == "maintenance_enabled" for row in self.events))
        self.assertFalse(any(row["name"] == "initializer_start" for row in self.events))
        self.assertFalse(any(row["name"] == "service" and row["service"] == "client-ssr" for row in self.events))
        self.assertTrue(any(row["name"] == "command" and row.get("arguments") == ["rm", "fixture-image"]
                            for row in self.events), output)

    def test_primary_and_frontend_order(self):
        self.make_gate("backup-verify")
        process = self.workflow()
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "backup-verify" for row in rows)))
        self.assertFalse(any(row["name"] == "initializer_start" for row in self.events))
        self.release("backup-verify")
        code, output = self.result(process)
        self.assertEqual(0, code, output)
        rows = self.events
        index = lambda predicate: next(i for i, row in enumerate(rows) if predicate(row))
        stopped = index(lambda row: row["name"] == "command" and "stop" in row.get("arguments", []))
        backup = index(lambda row: row["name"] == "backup")
        verified = index(lambda row: row["name"] == "backup_verified")
        migration = index(lambda row: row["name"] == "initializer_end" and row["service"] == "db-init")
        api = index(lambda row: row["name"] == "service" and row["service"] == "api")
        preparation = index(lambda row: row["name"] == "preparation")
        activation = index(lambda row: row["name"] == "activation")
        ssr = index(lambda row: row["name"] == "service" and row["service"] == "client-ssr")
        nginx = index(lambda row: row["name"] == "nginx_reload")
        enabled = index(lambda row: row["name"] == "maintenance_enabled")
        self.assertEqual(sorted([preparation, enabled, stopped, backup, verified, migration, api, ssr, nginx, activation]),
                         [preparation, enabled, stopped, backup, verified, migration, api, ssr, nginx, activation])
        for i, row in enumerate(rows):
            if row["name"] == "service" and row["service"] in ("api", "telegram-bot", "job-manager"):
                self.assertGreater(i, migration)

    def test_overlap_path_keeps_primary_writers_running_and_skips_primary_mutation(self):
        self.environment['RELEASE_MODE'] = 'overlap'
        code, output = self.result(self.workflow())
        self.assertEqual(0, code, output)
        self.assertFalse(any(row['name'] == 'command' and 'stop' in row.get('arguments', []) for row in self.events))
        self.assertFalse(any(row['name'] == 'initializer_start' and row['service'] == 'db-init' for row in self.events))
        self.assertTrue(any(row['name'] == 'service' and row['service'] == 'api-green' for row in self.events))
        names = [row['name'] for row in self.events]
        self.assertLess(names.index('preparation'), names.index('nginx_reload'))
        self.assertLess(names.index('nginx_reload'), names.index('retired'))

    def test_maintenance_response_precedes_stopping_writers(self):
        code, output = self.result(self.workflow())
        self.assertEqual(0, code, output)
        enabled = next(i for i, row in enumerate(self.events) if row['name'] == 'maintenance_enabled')
        stopped = next(i for i, row in enumerate(self.events) if row['name'] == 'command' and 'stop' in row.get('arguments', []))
        self.assertLess(enabled, stopped)

    def test_approved_online_migration_finishes_before_candidate_without_stopping_writers(self):
        self.environment.update(RELEASE_MODE='overlap', APPROVED_MIGRATION='1')
        code, output = self.result(self.workflow())
        self.assertEqual(0, code, output)
        self.assertFalse(any(row['name'] == 'command' and 'stop' in row.get('arguments', []) for row in self.events))
        migration = next(i for i, row in enumerate(self.events) if row['name'] == 'initializer_end' and row['service'] == 'db-init')
        api = next(i for i, row in enumerate(self.events) if row['name'] == 'service' and row['service'] == 'api-green')
        self.assertLess(migration, api)


class ParallelTaskTests(DeploymentFixture):
    def setUp(self):
        super().setUp()
        self.logs = self.root / "logs"
        self.logs.mkdir(mode=0o700)
        (self.root / "task.py").write_text('''import sys
from trace_fixture import emit, gate
name = sys.argv[1]
emit('task_start', task=name)
gate(name)
print('log:' + name)
emit('task_end', task=name)
''')

    def batch(self, limit="2", names=("alpha", "beta", "gamma"), definitions=""):
        functions = '''alpha() { python3 "$FIXTURE/task.py" alpha; }
beta() { python3 "$FIXTURE/task.py" beta; }
gamma() { python3 "$FIXTURE/task.py" gamma; }
'''
        source = functions + definitions + '\nexport -f alpha beta gamma\n'
        arguments = [str(HELPER), str(self.logs), limit, *names]
        return self.start(source + "bash " + " ".join(shlex.quote(value) for value in arguments) + "\n")

    def test_two_workers_and_queued_task_obey_the_concurrency_bound(self):
        self.make_gate("alpha")
        self.make_gate("beta")
        process = self.batch()
        self.assertTrue(self.wait_for(lambda rows: sum(row["name"] == "task_start" for row in rows) == 2))
        self.assertFalse(self.wait_for(lambda rows: any(row.get("task") == "gamma" for row in rows), timeout=0.2))
        self.release("alpha")
        self.assertTrue(self.wait_for(lambda rows: any(row.get("task") == "gamma" for row in rows)))
        self.release("beta")
        code, output = self.result(process)
        self.assertEqual(0, code, output)
        active = 0
        for row in self.events:
            if row["name"] == "task_start":
                active += 1
                self.assertLessEqual(active, 2)
            elif row["name"] == "task_end":
                active -= 1
        self.assertEqual(0, active)

    def test_early_failure_is_retained_and_later_commands_cannot_hide_it(self):
        self.make_gate("beta")
        process = self.batch(definitions="alpha() { echo before_failure; false; echo forbidden_success; }")
        self.assertTrue(self.wait_for(lambda rows: any(row.get("gate") == "beta" for row in rows)))
        self.assertFalse(self.wait_for(lambda rows: any(row["name"] == "process_exit" for row in rows), timeout=0.2))
        self.release("beta")
        code, output = self.result(process)
        self.assertNotEqual(0, code)
        self.assertIn("before_failure", output)
        self.assertNotIn("forbidden_success", output)
        self.assertTrue(any(row["name"] == "task_end" and row["task"] == "gamma" for row in self.events))

    def test_already_exited_workers_are_waited_and_logs_are_private(self):
        code, output = self.result(self.batch(definitions="alpha() { echo alpha_log; return 7; }\nbeta() { :; }\ngamma() { :; }"))
        self.assertEqual(1, code, output)
        self.assertIn("exit=7", output)
        self.assertIn("gamma finished: exit=0", output)
        self.assertEqual(0o700, self.logs.stat().st_mode & 0o777)
        self.assertEqual({"alpha.log", "beta.log", "gamma.log"}, {path.name for path in self.logs.iterdir()})
        for path in self.logs.iterdir():
            self.assertEqual(0o600, path.stat().st_mode & 0o777)

    def test_invalid_or_duplicate_inputs_start_no_worker(self):
        for limit, names in (("0", ("alpha",)), ("3", ("alpha",)), ("invalid", ("alpha",)),
                             ("2", ()), ("2", ("alpha", "alpha")), ("2", ("unknown",)),
                             ("2", ("alpha;echo injected",))):
            with self.subTest(limit=limit, names=names):
                code, output = self.result(self.batch(limit, names))
                self.assertEqual(64, code, output)
                self.assertFalse(any(row["name"] == "task_start" for row in self.events))
                self.assertEqual([], list(self.logs.iterdir()))

    def test_existing_log_cannot_be_overwritten(self):
        path = self.logs / "alpha.log"
        path.write_text("retained evidence")
        code, output = self.result(self.batch())
        self.assertEqual(64, code, output)
        self.assertEqual("retained evidence", path.read_text())
        self.assertFalse(any(row["name"] == "task_start" for row in self.events))


if __name__ == "__main__":
    unittest.main()
