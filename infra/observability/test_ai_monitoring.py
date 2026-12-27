"""Verify the provisioned AI dashboard and exercise pilot rules with synthetic counters."""

import json
from pathlib import Path
import unittest

import yaml

from build_config import ROOT, ai_rules


class AiMonitoringTests(unittest.TestCase):
    def test_dashboard_and_rules_are_generated_and_safe(self):
        board = json.loads((ROOT / "grafana/fooddiary-ai-operations.json").read_text(encoding="utf-8"))
        self.assertEqual(board["title"], "FoodDiary — AI Monitoring")
        self.assertEqual(board["uid"], "fooddiary-ai-operations")
        self.assertEqual(len(board["panels"]), len({panel["id"] for panel in board["panels"]}))
        self.assertTrue(any(panel["type"] == "row" for panel in board["panels"]))
        provisioned = yaml.safe_load((ROOT / "grafana/fooddiary-operational-alerting.yml").read_text(encoding="utf-8"))
        rules = [rule for rule in provisioned["groups"][0]["rules"] if rule["uid"].startswith("fd-ai-")]
        self.assertEqual(rules, ai_rules())
        self.assertEqual(len(rules), 8)
        self.assertNotRegex(json.dumps([board, rules]).lower(), "user_id|report_id|operation_id|request_id|subscription_id|endpoint")
        self.assertEqual([r["for"] for r in rules], ["0m", "15m", "0m", "0m", "0m", "10m", "5m", "0m"])

    def test_prometheus_fixture_matches_grafana(self):
        expected = yaml.safe_load((ROOT / "prometheus/fooddiary-ai-tests.yml").read_text(encoding="utf-8"))
        self.assertEqual(expected, fixtures())


def fixtures():
    rules = {rule["uid"]: rule for rule in ai_rules()}

    def condition(uid):
        rule = rules["fd-ai-" + uid]
        query = rule["data"][0]["model"]["expr"]
        threshold = rule["data"][2]["model"]["conditions"][0]["evaluator"]["params"][0]
        return f"(({query}) > bool {threshold}) or vector(0)"

    def case(title, series, checks):
        return {
            "name": title, "interval": "1m",
            "input_series": [{"series": metric, "values": values} for metric, values in series.items()],
            "promql_expr_test": [
                {"expr": condition(name), "eval_time": time, "exp_samples": [{"labels": "{}", "value": value}]}
                for name, time, value in checks
            ],
        }

    return {"rule_files": [], "evaluation_interval": "1m", "tests": [
        case("rate limit warning and recovery", {
            'fooddiary_ai_http_attempts_total{fooddiary_ai_status="429",fooddiary_ai_outcome="rate_limited"}': "0 1 2 3+0x10",
            'fooddiary_ai_http_attempts_total{fooddiary_ai_status="429",fooddiary_ai_outcome="provider_balance"}': "0 1+0x12",
        }, [("throttled", "2m", 0), ("throttled", "3m", 1), ("throttled", "10m", 0),
            ("blocked", "1m", 1), ("blocked", "10m", 0), ("sustained", "10m", 0)]),
        case("sustained throttling then recovery", {
            'fooddiary_ai_http_attempts_total{fooddiary_ai_status="429"}': "0+1x18 18+0x8",
        }, [("sustained", "16m", 1), ("sustained", "25m", 0)]),
        case("operation volume and strict five percent threshold", {
            'fooddiary_ai_operations_total{fooddiary_ai_outcome="success"}': "0 18 19 19 40",
            'fooddiary_ai_operations_total{fooddiary_ai_outcome="schema"}': "0 1 1 2 2",
        }, [("errors", "1m", 0), ("errors", "2m", 0), ("errors", "3m", 1), ("errors", "4m", 0)]),
        case("only closed cohorts and fresh growing backlog", {
            'fooddiary_ai_weekly_reports{state="due_0915"}': "0 20 20 20+0x25",
            'fooddiary_ai_weekly_reports{state="ready_0915"}': "0 19 18 18+0x25",
            "fooddiary_ai_weekly_sampled_seconds": "0+0x28",
            "fooddiary_ai_weekly_enabled": "1+0x25 0+0x2",
            'fooddiary_ai_weekly_events_total{event="coverage_limit"}': "0+0x10 1+0x16",
            "fooddiary_ai_weekly_oldest_seconds": "0+60x18 0+0x9",
        }, [("readiness", "0m", 0), ("readiness", "1m", 0), ("readiness", "2m", 1),
            ("readiness", "22m", 0), ("queue", "17m", 1), ("queue", "22m", 0),
            ("stale", "18m", 0), ("stale", "22m", 1), ("stale", "27m", 0),
            ("coverage", "5m", 0), ("coverage", "15m", 1)]),
    ]}


if __name__ == "__main__":
    Path(ROOT / "prometheus/fooddiary-ai-tests.yml").write_text(
        yaml.safe_dump(fixtures(), sort_keys=False), encoding="utf-8", newline="\n")
