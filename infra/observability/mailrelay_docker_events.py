"""Write allowlisted MailRelay lifecycle events to the service journal."""

import json
import re
import subprocess
import sys


PROJECT = "fooddiary"
SERVICE = "mail-relay"
ACTIONS = ("start", "die", "oom")
HEX_ID = re.compile(r"[a-f0-9]{64}")


def lifecycle_record(event):
    if not isinstance(event, dict) or event.get("Type") != "container":
        return None
    action = event.get("Action")
    if action not in ACTIONS:
        return None
    actor = event.get("Actor")
    if not isinstance(actor, dict):
        return None
    attributes = actor.get("Attributes")
    if not isinstance(attributes, dict) or (
        attributes.get("com.docker.compose.project") != PROJECT
        or attributes.get("com.docker.compose.service") != SERVICE
    ):
        return None

    container_id = actor.get("ID")
    time_ns = event.get("timeNano")
    if (not isinstance(container_id, str) or not HEX_ID.fullmatch(container_id)
            or type(time_ns) is not int or time_ns <= 0):
        return None

    record = {
        "event": action,
        "service": SERVICE,
        "container_id": container_id,
        # A string preserves nanosecond precision in downstream JSON readers.
        "time_unix_ns": str(time_ns),
    }
    exit_code = attributes.get("exitCode")
    if action == "die" and isinstance(exit_code, str) and re.fullmatch(r"[0-9]{1,3}", exit_code):
        record["exit_code"] = int(exit_code)
    image = attributes.get("image")
    if isinstance(image, str):
        digest = image.partition("@sha256:")[2]
        if HEX_ID.fullmatch(digest):
            record["image_digest"] = f"sha256:{digest}"
    return record


def collect(lines, output):
    for line in lines:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        record = lifecycle_record(event)
        if record is not None:
            print(json.dumps(record, separators=(",", ":")), file=output, flush=True)


def main():
    command = [
        "/usr/bin/docker", "--host", "unix:///run/docker.sock", "events",
        "--since", "2m", "--filter", "type=container",
        "--filter", f"label=com.docker.compose.service={SERVICE}", "--format", "{{json .}}",
    ]
    for action in ACTIONS:
        command.extend(("--filter", f"event={action}"))
    try:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                              encoding="utf-8", errors="replace") as docker:
            collect(docker.stdout, sys.stdout)
            print(f"MailRelay Docker event stream ended (exit {docker.wait()})", file=sys.stderr)
    except OSError:
        print("MailRelay Docker event stream unavailable", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
