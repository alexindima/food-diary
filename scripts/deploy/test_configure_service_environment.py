import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

from configure_service_environment import read_environment, write_environments


class ServiceEnvironmentTests(unittest.TestCase):
    def test_weekly_analysis_release_scope_and_operator_pause(self):
        repo = Path(__file__).resolve().parents[2]
        compose = (repo / "docker-compose.yml").read_text(encoding="utf-8")
        prefix = "WeeklyNutritionAnalysis__"
        release = "scripts/deploy/weekly-analysis.production.env"
        destination = ".weekly-analysis.env"
        workflow = (repo / ".github/workflows/deploy.yml").read_text(encoding="utf-8")
        self.assertIn(f"$SCP_CMD {release} " + "root@${{ env.SERVER_IP }}:/opt/fooddiary/" + destination, workflow)

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            # Resolve only synthetic local inputs, even on a host with production configuration.
            (root / "docker-compose.yml").write_text(
                compose.replace("/etc/fooddiary/google-auth.env", ".google-auth.env"), encoding="utf-8")
            placeholders = "".join(f"{key}=test\n" for key in sorted(set(re.findall(r"\$\{(\w+):\?", compose))))

            def weekly_settings(override=""):
                (root / ".env").write_text(placeholders + override, encoding="utf-8")
                result = subprocess.run(
                    ["docker", "compose", "--profile", "*", "config", "--format", "json"],
                    cwd=root, check=True, capture_output=True, text=True, encoding="utf-8", timeout=30)
                services = json.loads(result.stdout)["services"]
                return {name: settings for name, service in services.items()
                        if (settings := {key: value for key, value in service.get("environment", {}).items()
                                         if key.startswith(prefix)})}

            self.assertEqual({}, weekly_settings())
            (root / destination).write_bytes((repo / release).read_bytes())
            expected = {prefix + key: "true" for key in
                        ("AllEligibleUsers", "SchedulerEnabled", "ProcessingEnabled", "NotificationEnabled")}
            expected[prefix + "EnabledFromUtc"] = expected[prefix + "AllEligibleFromUtc"] = "2026-12-28T01:25:00Z"
            self.assertEqual(expected, read_environment(root / destination))
            consumers = ("api", "api-green", "job-manager")
            self.assertEqual(dict.fromkeys(consumers, expected), weekly_settings())
            paused = {**expected, prefix + "ProcessingEnabled": "false"}
            with_override = weekly_settings(prefix + "ProcessingEnabled=false\n")
            for service in consumers:
                self.assertEqual(paused, with_override[service], service)

    def test_projection_keeps_own_settings_and_round_trips_sensitive_characters(self):
        environment = {
            "POSTGRES_PASSWORD": "foreign-database-canary",
            "Jwt__Secret": "foreign-signing-canary",
            "Paddle__ApiKey": "foreign-billing-canary",
            "MailRelayBroker__Password": "dollar $UNSET ${POSTGRES_PASSWORD} slash \\ quote \"\nsecond line",
            "RelaySmtp__Password": "own-smtp-password",
            "DirectMx__LocalDomain": "mail.example.test",
            "MailRelayDkim__PrivateKeyPath": "/run/secrets/dkim.pem",
            "MailRelayQueue__MaxAttempts": "8",
            "MAILRELAY_MailRelayQueue__BatchSize": "20",
            "FOODDIARY_ConnectionStrings__DefaultConnection": "foreign-connection-canary",
            "MailInboxSmtp__AllowedRecipients__19": "проверка@example.test",
            "MailInboxHttp__MetadataApiKey": "own-inbox-key",
            "TelegramBot__Token": "own-bot-token",
            "TelegramBot__OperationsEnabled": "true",
        }
        with tempfile.TemporaryDirectory() as directory:
            write_environments(directory, environment)
            relay = read_environment(Path(directory) / ".env.mail-relay")
            inbox = read_environment(Path(directory) / ".env.mail-inbox")
            bot = read_environment(Path(directory) / ".env.telegram-bot")
            initializer = read_environment(Path(directory) / ".env.mailrelay-init")

            for actual in [relay, inbox, bot, initializer]:
                for foreign in ["POSTGRES_PASSWORD", "Jwt__Secret", "Paddle__ApiKey", "FOODDIARY_ConnectionStrings__DefaultConnection"]:
                    self.assertNotIn(foreign, actual)
                for key, value in actual.items():
                    self.assertEqual(environment[key], value)
            self.assertIn("MailRelayBroker__Password", relay)
            self.assertNotIn("TelegramBot__Token", relay)
            self.assertNotIn("MailRelayBroker__Password", inbox)
            self.assertNotIn("MailInboxHttp__MetadataApiKey", bot)
            self.assertIn("MailInboxSmtp__AllowedRecipients__19", inbox)
            self.assertEqual({"MailRelayQueue__MaxAttempts": "8", "MAILRELAY_MailRelayQueue__BatchSize": "20"}, initializer)
            if os.name != "nt":
                self.assertEqual(0o600, (Path(directory) / ".env.mail-relay").stat().st_mode & 0o777)

    def test_replaces_old_values_and_drops_removed_keys(self):
        with tempfile.TemporaryDirectory() as directory:
            write_environments(directory, {"TelegramBot__Token": "old"})
            write_environments(directory, {"TelegramBot__WebAppUrl": "https://example.test"})
            self.assertEqual({"TelegramBot__WebAppUrl": "https://example.test"},
                             read_environment(Path(directory) / ".env.telegram-bot"))

    @unittest.skipIf(os.name == "nt", "Windows symlink creation depends on host privileges")
    def test_refuses_symlink_destination(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            other = root / "outside"
            other.write_text("keep")
            (root / ".env.mail-relay").symlink_to(other)
            with self.assertRaises(ValueError):
                write_environments(root, {"RelaySmtp__Password": "owned"})
            self.assertEqual("keep", other.read_text())


if __name__ == "__main__":
    unittest.main()
