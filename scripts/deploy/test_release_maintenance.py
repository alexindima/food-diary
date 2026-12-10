"""Regression tests for planned downtime and narrowly reviewed overlap."""

from contextlib import redirect_stderr, redirect_stdout
import io
import json
import tempfile
import unittest
from unittest.mock import patch

import blue_green as deployment
from test_blue_green import Host, CONTRACT_SHA, NEXT, OLD_SHA, SHA


class MaintenanceTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="fd-maintenance-")
        self.addCleanup(temporary.cleanup)
        self.host = Host(temporary.name)

    def commands(self, action):
        return [event[0] for event in self.host.events if isinstance(event[0], tuple) and action in event[0]]

    def test_proxy_has_controlled_maintenance_response(self):
        self.assertIn("return 503", deployment.routes("blue"), "missing controlled maintenance response")
        routes = deployment.routes("blue", maintenance=True)
        self.assertIn('add_header Retry-After "30" always;', routes)
        self.assertIn('add_header Cache-Control "no-store" always;', routes)
        for group in ("fooddiary_api", "fooddiary_api_blue", "fooddiary_api_green", "fooddiary_ssr"):
            self.assertIn(f"upstream {group} {{ server 127.0.0.1:{deployment.MAINTENANCE_PORT}; }}", routes)

    def test_maintenance_is_enabled_and_drained_before_writers_stop(self):
        self.host.plan("maintenance")
        original = self.host.request
        def request(url, **kwargs):
            if f":{deployment.PROBE_PORT}/" in url and self.host.active_port == deployment.MAINTENANCE_PORT:
                return 503, ""
            return original(url, **kwargs)
        self.host.request = request
        self.host.worker_snapshots.extend([[10], [10], []])
        with patch.object(deployment.time, "sleep"):
            self.host.begin_maintenance()
        self.assertIn("api", self.host.services)
        self.assertEqual("maintenance-ready", self.host.load()["phase"])
        self.assertTrue(self.host.load()["maintenanceStartedAt"])
        self.assertEqual(deployment.MAINTENANCE_PORT, self.host.active_port)
        self.assertFalse(self.commands("stop"))
        self.assertIn(("workers", []), self.host.events)
        self.host.abort()
        self.assertEqual(5000, self.host.active_port)
        self.assertEqual("complete", self.host.load()["phase"])

    def test_failure_after_migration_keeps_maintenance(self):
        self.host.plan("maintenance")
        plan = self.host.load()
        plan["phase"] = "migration-started"
        deployment.write_atomic(self.host.route_path, deployment.routes("blue", maintenance=True))
        self.host.save(plan)
        with self.assertRaisesRegex(deployment.DeploymentError, "migration may have run"):
            self.host.abort()
        self.assertEqual(deployment.routes("blue", maintenance=True), self.host.route_path.read_text())
        self.assertFalse(self.commands("start"))

    def test_reload_prepares_rotated_logs_before_validation_and_signal(self):
        self.host.plan("maintenance")
        self.host.reload(self.host.load())
        commands = [event[0] for event in self.host.events if isinstance(event[0], tuple)]
        checks = [index for index, command in enumerate(commands) if command[-1] == "-t"]
        signals = [index for index, command in enumerate(commands) if command[:3] == ("docker", "kill", "--signal=HUP")]
        preparations = [index for index, command in enumerate(commands) if "chown" in command and "*.log" in command]
        self.assertTrue(preparations, "Rotated worker-owned logs must be prepared for the root master.")
        self.assertEqual(len(checks), 1)
        self.assertEqual(len(signals), 1)
        self.assertTrue(any(index < checks[0] for index in preparations))
        self.assertTrue(any(checks[0] < index < signals[0] for index in preparations))

    def test_failed_maintenance_activation_does_not_restart_running_writers(self):
        self.host.plan("maintenance")
        plan = self.host.load()
        plan.update(phase="maintenance-enabling", maintenanceStartedAt=100)
        self.host.save(plan)
        self.host.abort()
        self.assertFalse(self.commands("start"), "Already running writers must not enter Compose's dependency startup.")
        self.assertEqual("complete", self.host.load()["phase"])

    def test_plan_command_outputs_only_mode_after_recovering_maintenance(self):
        self.host.plan("maintenance")
        previous = self.host.load()
        previous.update(phase="maintenance-enabling", maintenanceStartedAt=100)
        self.host.save(previous)
        self.host.environment["DEPLOY_API_CONTRACT_SHA"] = "d" * 40
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr), \
                patch.object(deployment, "Deployment", return_value=self.host), \
                patch.object(deployment.sys, "argv", ["blue_green.py", "plan"]):
            self.assertEqual(0, deployment.main())
        self.assertEqual("maintenance\n", stdout.getvalue(), "Shell mode selection must not contain recovery diagnostics.")
        self.assertIn("Maintenance duration:", stderr.getvalue())
        self.assertIn("Primary release reasons: api-contract-changed", stderr.getvalue())
        self.assertEqual("planned", self.host.load()["phase"])
        self.assertIn("api", self.host.services)

    def test_failed_plan_command_emits_no_mode(self):
        self.host.environment["DEPLOY_COMMIT_SHA"] = "invalid"
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr), \
                patch.object(deployment, "Deployment", return_value=self.host), \
                patch.object(deployment.sys, "argv", ["blue_green.py", "plan"]):
            self.assertEqual(1, deployment.main())
        self.assertEqual("", stdout.getvalue())
        self.assertIn("Deployment handover failed:", stderr.getvalue())

    def test_empty_migration_inventory_does_not_launch_initializer(self):
        self.host.plan("maintenance")
        plan = self.host.load()
        plan["phase"] = "maintenance-ready"
        self.host.save(plan)
        self.host.migrate()
        updates = [command for command in self.commands("update") if "db-init" in command]
        self.assertEqual([], updates, "A verified empty migration inventory must not launch an initializer update.")
        self.assertEqual("migrated", self.host.load()["phase"])

    def test_exact_compatible_contract_without_migrations_can_overlap(self):
        target = "d" * 40
        self.host.environment["DEPLOY_API_CONTRACT_SHA"] = target
        approval = {"schemaVersion": 1, "candidateSha": SHA, "targetContractSha": target,
                    "transitions": [], "compatibility": {"fromSha": OLD_SHA,
                    "fromContractSha": CONTRACT_SHA, "backwardCompatible": True,
                    "auxiliaryUnchanged": True}}
        (self.host.root / ".deploy-overlap.json").write_text(json.dumps(approval), encoding="utf-8")
        self.assertEqual("overlap", self.host.plan(), "Exact verified compatible contracts must not force maintenance.")
        self.assertEqual("verified-compatible-contract", self.host.load()["reasons"][0])

    def test_compatible_report_cannot_bypass_pending_migrations_or_auxiliary_changes(self):
        for pending, changed in ((True, False), (False, True)):
            with self.subTest(pending=pending, auxiliary_changed=changed):
                self.host.inventory = "applied 20261017130323_InitialBaseline\n" + ("pending " + NEXT + "\n" if pending else "")
                approval = {"schemaVersion": 1, "candidateSha": SHA, "targetContractSha": CONTRACT_SHA,
                            "transitions": [], "compatibility": {"fromSha": OLD_SHA,
                            "fromContractSha": CONTRACT_SHA, "backwardCompatible": True,
                            "auxiliaryUnchanged": not changed}}
                (self.host.root / ".deploy-overlap.json").write_text(json.dumps(approval), encoding="utf-8")
                self.assertEqual("maintenance", self.host.plan())

    def test_stale_compatibility_baseline_stops_before_starting_candidates(self):
        approval = {"schemaVersion": 1, "candidateSha": SHA, "targetContractSha": CONTRACT_SHA,
                    "transitions": [], "compatibility": {"fromSha": "e" * 40,
                    "fromContractSha": CONTRACT_SHA, "backwardCompatible": True, "auxiliaryUnchanged": True}}
        (self.host.root / ".deploy-overlap.json").write_text(json.dumps(approval), encoding="utf-8")
        with self.assertRaisesRegex(deployment.DeploymentError, "baseline changed"):
            self.host.plan()
        self.assertFalse(self.commands("up"))

    def test_pre_migration_recovery_resumes_real_time_connections(self):
        self.host.realtime_supported = True
        self.host.plan("maintenance")
        original = self.host.request
        def request(url, **kwargs):
            if f":{deployment.PROBE_PORT}/" in url and self.host.active_port == deployment.MAINTENANCE_PORT:
                return 503, ""
            return original(url, **kwargs)
        self.host.request = request
        self.host.begin_maintenance()
        self.assertTrue(self.host.realtime_draining)
        self.assertEqual(OLD_SHA, self.host.assert_realtime_source)
        self.host.abort()
        self.assertFalse(self.host.realtime_draining)
        self.assertEqual(5000, self.host.active_port)

    def test_missing_nginx_prepares_logs_without_starting_dependencies(self):
        self.host.services.remove("nginx")
        self.host.plan("maintenance")
        self.host.reload(self.host.load())
        commands = [event[0] for event in self.host.events if isinstance(event[0], tuple)]
        preparation = next(index for index, command in enumerate(commands)
                           if "run" in command and "nginx" in command and "find" in command)
        startup = next(index for index, command in enumerate(commands) if "up" in command)
        self.assertLess(preparation, startup)
        self.assertIn("--no-deps", commands[preparation])
        self.assertFalse(self.commands("start"))
        self.assertIn("api", self.host.services)

    def test_recovery_refuses_ambiguous_previous_container_identity(self):
        self.host.plan("maintenance")
        self.host.services.remove("api")
        original = self.host.compose
        def compose(*arguments, **kwargs):
            result = original(*arguments, **kwargs)
            if arguments == ("ps", "--all", "--quiet", "api"):
                result.stdout = "id-api\nid-foreign\n"
            return result
        self.host.compose = compose
        with self.assertRaisesRegex(deployment.DeploymentError, "uniquely"):
            self.host.abort()
        self.assertFalse(self.commands("start"))

    def test_failed_post_migration_switch_restores_503_without_old_images(self):
        self.host.plan("maintenance")
        plan = self.host.load()
        plan.update(phase="switching", maintenanceStartedAt=100)
        self.host.save(plan)
        with self.assertRaisesRegex(deployment.DeploymentError, "migration may have run"):
            self.host.abort()
        self.assertEqual(deployment.MAINTENANCE_PORT, self.host.active_port)
        self.assertFalse(self.commands("start"))

    def test_maintenance_duration_is_persisted_after_verified_switch(self):
        self.host.plan("maintenance")
        self.host.start("api")
        self.host.start("ssr")
        plan = self.host.load()
        plan["maintenanceStartedAt"] = 100
        self.host.save(plan)
        with patch.object(deployment.time, "time", return_value=165):
            self.host.switch()
        self.assertEqual(65, self.host.load()["maintenanceDurationSeconds"])

    def test_controller_upgrade_accepts_previous_routing_format(self):
        legacy = deployment.routes("blue").split("server {\n    listen 127.0.0.1:5091;", 1)[0]
        deployment.write_atomic(self.host.route_path, legacy)
        self.assertEqual("overlap", self.host.plan())

    def test_unreviewed_migration_remains_maintenance_with_reason(self):
        self.host.inventory += "pending " + NEXT + "\n"
        self.assertEqual("maintenance", self.host.plan())
        self.assertIn("pending-migrations", self.host.load()["reasons"])

    def approve(self, *, from_sha=OLD_SHA, candidate_sha=SHA, target_contract=CONTRACT_SHA, migrations=None):
        deployment.write_atomic(self.host.root / ".deploy-overlap.json", json.dumps({
            "schemaVersion": 1, "candidateSha": candidate_sha, "targetContractSha": target_contract,
            "transitions": [{"fromSha": from_sha, "migrationIds": migrations or [], "review": "fixture-reviewed"}],
        }))

    def test_reviewed_migration_runs_online_without_stopping_active_api(self):
        self.host.inventory += "pending " + NEXT + "\n"
        self.approve(migrations=[NEXT])
        self.assertEqual("overlap", self.host.plan())
        self.assertIn("reviewed-compatible-transition", self.host.load()["reasons"])
        self.host.migrate()
        self.assertIn("api", self.host.services)
        self.assertFalse(self.commands("stop"))
        updates = [event for event in self.host.events if isinstance(event[0], tuple) and event[0][-1] == "update"]
        self.assertEqual(1, len(updates))

    def test_approval_must_cover_exact_old_revision_and_pending_migrations(self):
        self.host.inventory += "pending " + NEXT + "\n"
        for from_sha, migrations in (("d" * 40, [NEXT]), (OLD_SHA, [])):
            with self.subTest(from_sha=from_sha, migrations=migrations):
                self.approve(from_sha=from_sha, migrations=migrations)
                self.assertEqual("maintenance", self.host.plan())
                self.host.abort()

    def test_failed_reviewed_online_migration_leaves_previous_api_running(self):
        self.host.inventory += "pending " + NEXT + "\n"
        self.approve(migrations=[NEXT])
        self.host.plan()
        original = self.host.compose
        def compose(*args, **kwargs):
            if args[-1] == "update":
                raise deployment.DeploymentError("Initializer failed")
            return original(*args, **kwargs)
        self.host.compose = compose
        with self.assertRaisesRegex(deployment.DeploymentError, "Initializer failed"):
            self.host.migrate()
        self.host.abort()
        self.assertIn("api", self.host.services)
        self.assertEqual(5000, self.host.active_port)
        self.assertFalse(self.commands("stop"))

    def test_maintenance_listener_port_cannot_be_used_by_a_slot(self):
        self.host.config["services"]["api-green"]["ports"][0]["published"] = str(deployment.MAINTENANCE_PORT)
        with self.assertRaisesRegex(deployment.DeploymentError, "distinct"):
            self.host.plan()

    def test_stale_candidate_attestation_blocks_preflight(self):
        self.approve(candidate_sha="d" * 40)
        with self.assertRaisesRegex(deployment.DeploymentError, "candidate"):
            self.host.plan()
        self.assertFalse(self.commands("stop"))

    def test_reviewed_contract_change_can_overlap_but_manual_mode_still_wins(self):
        self.host.environment["DEPLOY_API_CONTRACT_SHA"] = "e" * 40
        self.approve(target_contract="e" * 40)
        self.assertEqual("overlap", self.host.plan())
        self.host.abort()
        self.assertEqual("maintenance", self.host.plan("maintenance"))
        self.assertIn("manual-maintenance", self.host.load()["reasons"])


if __name__ == "__main__":
    unittest.main()
