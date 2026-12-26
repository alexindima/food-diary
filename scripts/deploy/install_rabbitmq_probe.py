"""Update just the RabbitMQ probe of the existing production metrics timer."""

import argparse
import ast
import hashlib
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import time


COLLECTOR = Path("/opt/fooddiary-observability/host_collector.py")
METRICS = Path("/var/lib/prometheus/node-exporter/fooddiary.prom")
SOURCE = Path(__file__).with_name("host_collector.py")
# Pre-vhost definitions at 7e80f77974. Never replace an unknown operator edit.
LEGACY = {
    "run": "5022c64531180b6a38e6b568df2cb3a400e9cb693554fb9a306d81176114d572",
    "collect_rabbitmq": "8b20cdea6157dbe8ffe5758486f8ec3a5cadd0c55f63f52b5cd5e8fd69111ce2",
}
MARKER = "# FoodDiary managed probe SHA256 "


def definitions(source):
    result = {}
    for node in ast.parse(source).body:
        if getattr(node, "name", None) not in LEGACY:
            continue
        if not isinstance(node, ast.FunctionDef) or node.decorator_list or node.name in result:
            raise ValueError("Unexpected probe definition")
        result[node.name] = node
    if result.keys() != LEGACY.keys():
        raise ValueError("Incomplete collector")
    return result


def candidate(installed, release):
    """Keep host-only probes and settings byte-for-byte outside the two definitions."""
    current = definitions(installed)
    desired = definitions(release)
    lines = installed.splitlines(keepends=True)
    for name, node in sorted(current.items(), key=lambda item: -item[1].lineno):
        start = node.lineno - 1
        before = ast.get_source_segment(installed, node)
        after = ast.get_source_segment(release, desired[name])
        digest = hashlib.sha256(before.encode()).hexdigest()
        if start and lines[start - 1].startswith(MARKER):
            start -= 1
            if lines[start].strip() != MARKER + digest:
                raise ValueError("Managed probe was edited")
        elif digest != LEGACY[name] and before != after:
            raise ValueError("Unrecognized probe")
        marker = MARKER + hashlib.sha256(after.encode()).hexdigest()
        lines[start:node.end_lineno] = [marker + "\n", after + "\n"]
    merged = "".join(lines)
    compile(merged, "host_collector.py", "exec")
    return merged


def protected(path, directory=False):
    info = path.lstat()
    expected = stat.S_ISDIR if directory else stat.S_ISREG
    if not expected(info.st_mode) or info.st_uid != 0 or info.st_mode & 0o022:
        raise ValueError("Unsafe collector path")
    return stat.S_IMODE(info.st_mode)


def replace(path, content, mode):
    descriptor, temporary = tempfile.mkstemp(dir=path.parent, prefix=".fooddiary-probe-")
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(content)
            stream.flush()
            os.fchmod(stream.fileno(), mode)
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def systemctl(*args):
    subprocess.run(["systemctl", *args], check=True, timeout=65,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def healthy(sample):
    fields = {}
    for line in sample.splitlines():
        if line.startswith(('fooddiary_collector_component_success{component="rabbitmq"} ',
                            "fooddiary_rabbitmq_queues ", "fooddiary_rabbitmq_consumers ")):
            key, value = line.split()
            if key in fields or not value.isdecimal():
                return False
            fields[key] = int(value)
    return (fields.get('fooddiary_collector_component_success{component="rabbitmq"}') == 1
            and fields.get("fooddiary_rabbitmq_queues", 0) > 0
            and fields.get("fooddiary_rabbitmq_consumers", 0) > 0)


def publish():
    # A timer invocation already in progress may still run the previous code.
    for _ in range(2):
        started = time.time_ns()
        systemctl("start", "fooddiary-metrics.service")
        if METRICS.stat().st_mtime_ns >= started and healthy(METRICS.read_text(encoding="utf-8")):
            return
    raise RuntimeError("Missing fresh broker telemetry")


def install(check=False):
    protected(COLLECTOR.parent, directory=True)
    mode = protected(COLLECTOR)
    protected(SOURCE)
    systemctl("is-active", "--quiet", "fooddiary-metrics.timer")
    before = COLLECTOR.read_bytes()
    after = candidate(before.decode(), SOURCE.read_text(encoding="utf-8")).encode()
    if check:
        return
    if after != before:
        replace(COLLECTOR.with_suffix(".py.previous"), before, 0o600)
        replace(COLLECTOR, after, mode)
    try:
        publish()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        if before != after:
            replace(COLLECTOR, before, mode)
            print("Previous collector restored. Refreshing metrics.", file=sys.stderr)
            systemctl("start", "fooddiary-metrics.service")
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    try:
        install(args.check)
    except (OSError, ValueError, RuntimeError, SyntaxError, subprocess.SubprocessError) as error:
        # Never log source code, subprocess output or samples.
        sys.exit(f"RabbitMQ collector {'preflight' if args.check else 'update'} failed ({type(error).__name__}).")
    print("RabbitMQ collector preflight passed." if args.check else "RabbitMQ queues and consumers verified.")
