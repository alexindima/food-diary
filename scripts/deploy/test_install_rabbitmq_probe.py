import ast
from pathlib import Path
import os
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import install_rabbitmq_probe as installer


ROOT = Path(__file__).resolve().parents[2]
RELEASE = (ROOT / "infra/observability/host_collector.py").read_text(encoding="utf-8")
# Exact previous production boundary, excluding every unrelated probe.
OLD = '''# Local host policy
def run(args, timeout=8):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError("Probe command failed")
    if len(result.stdout) > 1024 * 1024:
        raise ValueError("Probe response limit")
    return result.stdout


def collect_rabbitmq(metrics):
    # The short-lived Erlang CLI has its own startup cost before the five-second
    # broker RPC deadline. Keep its VM small and allow startup on the shared VPS.
    queues = json.loads(run(["docker", "exec", "-e", "RABBITMQ_CTL_ERL_ARGS=+S 1:1 +A 1",
                             "fooddiary-rabbitmq-1", "rabbitmqctl", "-q", "--timeout", "5",
                             "list_queues", "--formatter", "json", "messages_ready", "messages_unacknowledged", "consumers"], timeout=20))
    metrics.add("rabbitmq_queues", len(queues))
    for key in ["messages_ready", "messages_unacknowledged", "consumers"]:
        metrics.add("rabbitmq_" + key, sum(int(q[key]) for q in queues))
    metrics.add("rabbitmq_queues_without_consumers", sum(int(q["messages_ready"]) > 0 and int(q["consumers"]) == 0 for q in queues))


def operator_probe():
    return 42
'''
GOOD = '''fooddiary_collector_component_success{component="rabbitmq"} 1
fooddiary_rabbitmq_queues 3
fooddiary_rabbitmq_consumers 1
'''


class ProbeTests(unittest.TestCase):
    def test_migration_preserves_other_probes_and_repeats_without_changes(self):
        merged = installer.candidate(OLD, RELEASE)
        self.assertTrue(merged.startswith("# Local host policy\n"))
        self.assertTrue(merged.endswith(OLD[OLD.index("def operator_probe"):]))
        self.assertEqual(merged, installer.candidate(merged, RELEASE))
        for name, node in installer.definitions(merged).items():
            expected = installer.definitions(RELEASE)[name]
            self.assertEqual(ast.dump(node), ast.dump(expected))

    def test_unknown_changes_do_not_get_overwritten(self):
        updated = installer.candidate(OLD, RELEASE)
        for source in (OLD.replace("timeout=8", "timeout=4"), OLD + "\ndef run(): pass",
                       OLD.replace("def collect_rabbitmq", "def local_probe"),
                       updated.replace("timeout=20", "timeout=22")):
            with self.subTest(), self.assertRaises(ValueError):
                installer.candidate(source, RELEASE)

    def test_rejects_failed_missing_duplicate_and_idle_samples(self):
        self.assertTrue(installer.healthy(GOOD))
        for sample in ("", GOOD.replace("} 1", "} 0"), GOOD.replace("queues 3", "queues 0"),
                       GOOD.replace("consumers 1", "consumers 0"), GOOD + GOOD,
                       GOOD.replace("consumers 1", "consumers NaN")):
            with self.subTest(sample=sample):
                self.assertFalse(installer.healthy(sample))

    @unittest.skipUnless(os.name == "posix", "Uses POSIX file modes")
    def test_refuses_symlink_and_writable_source(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "probe"
            source.write_text(OLD)
            source.chmod(0o666)
            link = Path(folder) / "link"
            link.symlink_to(source)
            for path in (source, link):
                with self.assertRaises(ValueError):
                    installer.protected(path)


@unittest.skipUnless(os.name == "posix", "Linux deployment paths and ownership")
class InstallTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        directory = Path(temp.name)
        self.target = directory / "collector.py"
        self.target.write_text(OLD)
        self.target.chmod(0o644)
        self.backup = directory / "collector.py.previous"
        self.metrics = directory / "fixture.prom"
        self.metrics.write_text(GOOD)
        os.utime(self.metrics, (1, 1))
        self.calls = []
        self.samples = []
        self.enterContext(patch.multiple(installer, COLLECTOR=self.target, SOURCE=ROOT / "infra/observability/host_collector.py",
                                         METRICS=self.metrics, systemctl=self.systemctl))
        self.enterContext(patch.object(installer, "protected", return_value=0o644))

    def systemctl(self, *args):
        self.calls.append(args)
        if args[0] == "start":
            sample = self.samples.pop(0)
            if isinstance(sample, Exception):
                raise sample
            if sample is not None:
                self.metrics.write_text(sample)
                os.utime(self.metrics, ns=(1, installer.time.time_ns()))

    def test_preflight_and_repeated_publication(self):
        installer.install(check=True)
        self.assertEqual(OLD, self.target.read_text())
        self.assertFalse(self.backup.exists())
        self.assertEqual(self.calls, [("is-active", "--quiet", "fooddiary-metrics.timer")])
        self.samples = [GOOD.replace("queues 3", "queues 0"), GOOD, GOOD]
        installer.install()
        self.assertEqual(installer.candidate(OLD, RELEASE), self.target.read_text())
        self.assertEqual(self.backup.read_text(), OLD)
        self.assertEqual(self.backup.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.target.stat().st_mode & 0o777, 0o644)
        first = self.target.stat().st_ino
        installer.install()
        self.assertEqual(first, self.target.stat().st_ino)
        self.assertEqual([], self.samples)

    def test_stale_or_failed_service_restores_original_and_republishes(self):
        for outcomes in ([None, None], [GOOD.replace("} 1", "} 0")] * 2,
                         [subprocess.TimeoutExpired(["systemctl"], 65)]):
            self.samples = outcomes + [GOOD]
            with self.subTest(), self.assertRaises((RuntimeError, subprocess.TimeoutExpired)):
                installer.install()
            self.assertEqual(self.target.read_text(), OLD)
            self.assertEqual(self.samples, [])

    def test_unchanged_probe_still_requires_a_new_sample(self):
        self.target.write_text(installer.candidate(OLD, RELEASE))
        self.samples = [None, None]
        with self.assertRaises(RuntimeError):
            installer.install()
        self.assertFalse(self.backup.exists())


if __name__ == "__main__":
    unittest.main()
