import io
import json
import unittest

from mailrelay_docker_events import collect


def event(action, *, project="fooddiary", service="mail-relay", **attributes):
    return {
        "Type": "container",
        "Action": action,
        "timeNano": 1796463316591364678,
        "Actor": {
            "ID": "a" * 64,
            "Attributes": {
                "com.docker.compose.project": project,
                "com.docker.compose.service": service,
                **attributes,
            },
        },
    }


class MailRelayDockerEventsTests(unittest.TestCase):
    def test_writes_only_allowed_metadata_and_keeps_lifecycle_order(self):
        events = [
            event("die", exitCode="139", image="internal/image@sha256:" + "b" * 64,
                  name="private-name", custom="private-value"),
            event("start", image="internal/image:tag", exitCode="139"),
            event("oom"),
        ]
        output = io.StringIO()
        collect(map(json.dumps, events), output)
        self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()], [
            {
                "event": "die", "service": "mail-relay", "container_id": "a" * 64,
                "time_unix_ns": "1796463316591364678", "exit_code": 139,
                "image_digest": "sha256:" + "b" * 64,
            },
            {"event": "start", "service": "mail-relay", "container_id": "a" * 64,
             "time_unix_ns": "1796463316591364678"},
            {"event": "oom", "service": "mail-relay", "container_id": "a" * 64,
             "time_unix_ns": "1796463316591364678"},
        ])

    def test_ignores_unrelated_and_malformed_events_without_echoing_input(self):
        lines = [
            "not JSON: private-value",
            json.dumps(event("start", project="other")),
            json.dumps(event("die", service="api")),
            json.dumps(event("exec_start")),
            json.dumps({**event("die"), "Actor": {"ID": "private-value"}}),
            json.dumps({**event("start"), "timeNano": "private-value"}),
            json.dumps(event("die", exitCode="private-value")),
        ]
        output = io.StringIO()
        collect(lines, output)
        self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()], [
            {"event": "die", "service": "mail-relay", "container_id": "a" * 64,
             "time_unix_ns": "1796463316591364678"},
        ])
