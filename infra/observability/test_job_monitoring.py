"""Check the independent host inventory against real Hangfire registrations and defaults."""
import json
import pathlib
import re
import unittest
from unittest.mock import patch

import yaml

import build_config
import host_collector as collector

ROOT = pathlib.Path(__file__).resolve().parent
REPO = ROOT.parents[1]
HOST = REPO / "FoodDiary.JobManager"


def service(name):
    return (HOST / "Services" / (name + ".cs")).read_text(encoding="utf-8-sig")


class JobMonitoringTests(unittest.TestCase):
    def test_all_registrations_have_a_matching_independent_deadline_and_pause_signal(self):
        scheduled = re.findall(
            r'Register\(\s*(\w+)\.JobName,\s*RecurringJobIds\.(\w+),\s*Job\.FromExpression<(\w+)>.*?\n'
            r'\s*(?:ResolveCron\([^,]+,\s*)?"([^"]+)"([^;]+);',
            service("RecurringJobsHostedService"))
        self.assertEqual(set(re.findall(r'public const string (\w+) =', service("RecurringJobIds"))),
                         {item[1] for item in scheduled})
        self.assertEqual(set(re.findall(r'AddTransient<(\w+Job)>', service("JobManagerServiceCollectionExtensions"))),
                         {item[2] for item in scheduled})
        settings = json.loads((HOST / "appsettings.json").read_text(encoding="utf-8-sig"))
        expected, paused = {}, set()
        for owner, _, job_type, cron, tail in scheduled:
            self.assertEqual(owner, job_type)
            job = service(job_type)
            name = re.search(r'const string JobName = "([^"]+)"', job)[1]
            self.assertNotIn(name, expected)
            option = re.search(r'IOptions<(\w+)>', job)
            if option:
                options = service(option[1])
                section = re.search(r'const string SectionName = "([^"]+)"', options)[1]
                config = settings.get(section, {})
                cron = config.get("Cron", re.search(r'string Cron .*?= "([^"]+)"', options)[1])
                has_switch = "bool Enabled" in options
                self.assertEqual(has_switch, ".Enabled" in tail, name)
                self.assertEqual(has_switch, "RecordDisabled(JobName)" in job, name)
                if has_switch and not config.get("Enabled", bool(re.search(r'bool Enabled .*?= true;', options))):
                    paused.add(name)
            minute, hour, *days = cron.split()
            self.assertEqual(["*", "*", "*"], days)
            if hour != "*":
                self.assertTrue(hour.isdigit() and minute.isdigit(), cron)
                expected[name] = 86400
            elif minute.isdigit():
                expected[name] = 3600
            else:
                self.assertRegex(minute, r'^\*(/\d+)?$')
                expected[name] = 60 if minute == "*" else int(minute[2:]) * 60
        self.assertEqual(collector.JOB_INTERVALS, expected)
        self.assertEqual({"billing.renewal"}, paused)

    def test_workers_and_billing_queue_signals_have_active_alerts(self):
        program = (HOST / "Program.cs").read_text(encoding="utf-8-sig")
        hosted = re.findall(r'AddHostedService<(\w+)>', program)
        for worker in ("FoodRecognitionWorker", "RecipeModerationWorker"):
            self.assertLess(hosted.index(worker), hosted.index("RecurringJobsHostedService"))
        self.assertEqual(set(build_config.WORKERS),
                         set(re.findall(r'internal const string \w+ = "([^"]+)"', service("JobManagerHealth"))))
        config = yaml.safe_load((ROOT / "grafana/fooddiary-operational-alerting.yml").read_text(encoding="utf-8"))
        rules = {item["uid"]: item for item in config["groups"][0]["rules"]}
        for uid in ["fd-worker-stalled", "fd-worker-paused", "fd-worker-backlog", "fd-moderation-blocked",
                    "fd-recognition-failed", "fd-job-registration", "fd-job-configuration", "fd-job-failed",
                    "fd-job-schedule-missed", "fd-billing-exhausted", "fd-billing-overdue", "fd-billing-uncertain"]:
            self.assertFalse(rules[uid]["isPaused"], uid)
            if uid.startswith("fd-billing-"):
                self.assertEqual("Alerting", rules[uid]["noDataState"])
        backend = yaml.safe_load((ROOT / "grafana/fooddiary-backend-alerting.yml").read_text(encoding="utf-8"))
        streak = next(rule for group in backend["groups"] for rule in group["rules"] if rule["uid"] == "fd-job-failure-streak")
        self.assertIn("by(fooddiary_job_name)", streak["data"][0]["model"]["expr"])
        template = (ROOT / "grafana/fooddiary-telegram-notifications.tmpl").read_text(encoding="utf-8")
        for dimension in ["fooddiary_job_name", "fooddiary_worker_name", "queue"]:
            self.assertIn(".Labels." + dimension, template)
        for entity, constant in [("BillingCancellation", "MaximumConfirmationAttempts"), ("BillingWebhookEvent", "MaximumAttempts")]:
            domain = (REPO / "Modules/Billing/Domain/Entities" / (entity + ".cs")).read_text(encoding="utf-8-sig")
            limit = re.search(rf'const int {constant} = (\d+);', domain)[1]
            self.assertIn(f"attempts >= {limit})", collector.BILLING_SQL)
            self.assertIn(f"attempts < {limit} ", collector.BILLING_SQL)

    def test_database_probe_is_read_only_and_publishes_only_fixed_aggregate_labels(self):
        metrics = collector.Metrics()
        with patch.object(collector, "run", return_value='{"webhook":[1,2,0],"cancellation_telegram":[3,4,5]}') as run:
            collector.collect_billing_queues(metrics)
        command = run.call_args.args[0]
        self.assertEqual(collector.DATABASES["main"], command[2])
        self.assertIn("BEGIN READ ONLY;", command[-1])
        self.assertIn("statement_timeout", command[-1])
        text = metrics.render()
        self.assertIn('fooddiary_billing_queue_exhausted{queue="webhook"} 1', text)
        self.assertIn('fooddiary_billing_queue_overdue{queue="cancellation_email"} 0', text)
        self.assertIn('fooddiary_billing_queue_overdue{queue="cancellation_telegram"} 4', text)
        self.assertIn('fooddiary_billing_telegram_dispatch_uncertain 5', text)
        for response in ['{"arbitrary":[1,2,3]}', '{"webhook":[1,null,0]}', 'null', '']:
            with patch.object(collector, "run", return_value=response), self.assertRaises(ValueError):
                collector.collect_billing_queues(collector.Metrics())

    def test_worker_backlog_is_measured_independently_of_polling_and_never_exports_input_labels(self):
        self.assertEqual(collector.WORKER_QUEUES, build_config.WORKERS)
        values = dict(zip(collector.WORKER_QUEUES, [0, 960, 15]), moderation_blocked=1, recognition_failed=3)
        metrics = collector.Metrics()
        with patch.object(collector, "query_postgres", return_value=values) as sql:
            collector.collect_worker_queues(metrics)
        sql.assert_called_once_with(collector.DATABASES["main"], collector.WORKER_SQL)
        self.assertIn("BEGIN READ ONLY;", collector.WORKER_SQL)
        self.assertIn("SET LOCAL statement_timeout", collector.WORKER_SQL)
        text = metrics.render()
        for name in collector.WORKER_QUEUES:
            self.assertIn(f'fooddiary_worker_queue_age_seconds{{fooddiary_worker_name="{name}"}} {values[name]}', text)
        self.assertIn("fooddiary_recipe_moderation_blocked 1", text)
        self.assertIn("fooddiary_food_recognition_failed_15m 3", text)
        for invalid in [None, {}, {**values, "payload": 0}, {**values, "recipe_moderation": -1},
                        {**values, "food_recognition": True}]:
            with patch.object(collector, "query_postgres", return_value=invalid), self.assertRaises(ValueError):
                collector.collect_worker_queues(collector.Metrics())
