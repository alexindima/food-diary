#!/usr/bin/env python3
"""Public HTTP/TLS probes with bounded diagnostic fields."""
from __future__ import annotations

import argparse
import concurrent.futures
import contextlib
import http.client
import json
import os
import pathlib
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

TARGETS = {
    "site": "https://fooddiary.club/",
    "admin": "https://admin.fooddiary.club/",
    # Public readiness is intentionally private at ingress. A protected route's
    # Bearer challenge verifies the public API transport without test accounts.
    "api": "https://fooddiary.club/api/v1/products",
    "grafana": "https://grafana.fooddiary.club/api/health",
}
HEADERS = {"User-Agent": "FoodDiary-Availability/1.0", "Cache-Control": "no-cache"}
BODY_LIMIT = 65537
ORIGIN_TIMEOUT = 3


class RejectRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        raise urllib.error.HTTPError(request.full_url, code, "Unexpected redirect", headers, response)


def connect_tcp(addresses, timeout):
    last_error = OSError("No probe address available")
    deadline = time.monotonic() + timeout
    for family, kind, protocol, _, address in addresses:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError()
        try:
            candidate = socket.socket(family, kind, protocol)
        except OSError as error:
            last_error = error
            continue
        try:
            candidate.settimeout(remaining)
            candidate.connect(address)
            return candidate
        except OSError as error:
            candidate.close()
            last_error = error
    raise last_error


def expected_response(name, status, response):
    if name == "api" and status == 401:
        if not response.getheader("Content-Type", "").startswith("application/json"):
            return False
        body = json.loads(response.read(BODY_LIMIT - 1))
        return isinstance(body, dict) and {"error", "message", "traceId"} <= body.keys()
    if status != 200:
        return False
    body = response.read(BODY_LIMIT)
    if name in {"site", "admin"}:
        return b"<html" in body.lower()
    payload = json.loads(body)
    return isinstance(payload, dict) and payload.get("database") == "ok"


def measure_get(name, url, *, origin=False):
    started = time.monotonic()
    phase_started = started
    phase = "dns"
    result = {
        "success": False, "http_status": 0, "tls_days_remaining": 0,
        "outcome": "error", "failed_phase": None, "phase_seconds": {},
    }

    def finish_phase(next_phase):
        nonlocal phase, phase_started
        now = time.monotonic()
        result["phase_seconds"][phase] = round(now - phase_started, 6)
        phase, phase_started = next_phase, now

    def response_with_first_byte(sock, **options):
        response = http.client.HTTPResponse(sock, **options)
        try:
            # Peek keeps the first HTTP bytes available to the standard parser.
            if response.fp.peek(1):
                finish_phase("response_headers")
        except OSError:
            response.close()
            raise
        return response

    try:
        target = urllib.parse.urlsplit(url)
        host, port = target.hostname, target.port or 443
        path = urllib.parse.urlunsplit(("", "", target.path or "/", target.query, ""))
        if origin:
            # Preserve the HTTPS host, SNI and certificate verification. Only
            # the socket destination changes for the comparison with Nginx.
            phase = "tcp"
            addresses = [(socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", ("127.0.0.1", port))]
        else:
            addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            finish_phase("tcp")

        connect_timeout = ORIGIN_TIMEOUT if origin else 6
        request_timeout = ORIGIN_TIMEOUT if origin else 8
        with contextlib.closing(connect_tcp(addresses, connect_timeout)) as connection:
            finish_phase("tls")
            connection.settimeout(connect_timeout)
            context = ssl.create_default_context()
            context.set_alpn_protocols(["http/1.1"])
            with context.wrap_socket(connection, server_hostname=host) as tls:
                expiry = ssl.cert_time_to_seconds(tls.getpeercert()["notAfter"])
                result["tls_days_remaining"] = max(0, (expiry - time.time()) / 86400)
                finish_phase("request")

                tls.settimeout(request_timeout)
                with contextlib.closing(http.client.HTTPSConnection(host, port, context=context)) as client:
                    client.sock = tls
                    client.response_class = response_with_first_byte
                    client.request("GET", path, headers=HEADERS)
                    finish_phase("first_byte")
                    with client.getresponse() as response:
                        result["http_status"] = response.status
                        finish_phase("response_body")
                        result["success"] = expected_response(name, response.status, response)
        result["outcome"] = "success" if result["success"] else "unexpected_response"
    except TimeoutError:
        result.update(outcome="timeout", failed_phase=phase)
    except (OSError, http.client.HTTPException, ValueError):
        result["failed_phase"] = phase
    finish_phase(None)
    result["duration_seconds"] = round(phase_started - started, 6)
    return result


def probe(item, *, check_origin=False):
    name, url = item
    result = {"target": name, **measure_get(name, url)}
    if check_origin and result["outcome"] == "timeout":
        result["origin"] = measure_get(name, url, origin=True)
    return result


def run_probes(*, check_origin=False):
    run = {
        "event": "fooddiary_public_probe_run",
        "run_id": uuid.uuid4().hex,
        "source": "vps" if check_origin else "external",
        "started_at": time.time(),
    }
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        run["observations"] = list(executor.map(
            lambda item: probe(item, check_origin=check_origin), TARGETS.items()))
    run["observed_at"] = time.time()
    return run


def transition(previous, observations, now):
    """Two failed observations page; successful observation confirms recovery.

    Cache loss restarts the failure grace period. A missing observation is not
    fabricated as success; runs that never execute remain a scheduler limitation.
    """
    states, changes = {}, []
    for observation in observations:
        name = observation["target"]
        old = previous.get("targets", {}).get(name, {})
        failures = 0 if observation["success"] else min(100, int(old.get("failures", 0))) + 1
        unhealthy = failures >= 2 or observation["tls_days_remaining"] < 14
        was_unhealthy = bool(old.get("alerting", False))
        # TLS is only an actionable expiry observation when HTTPS was reachable.
        if not observation["success"] and failures < 2:
            unhealthy = was_unhealthy
        if unhealthy != was_unhealthy:
            changes.append((name, unhealthy))
        states[name] = {"failures": failures, "alerting": unhealthy}
    return {"version": 1, "observed_at": now, "targets": states}, changes


def notify(changes):
    if not changes:
        return
    token, chat = os.environ["TELEGRAM_BOT_TOKEN"], os.environ["TELEGRAM_CHAT_ID"]
    lines = ["FoodDiary: внешняя проверка"]
    for name, unhealthy in changes:
        lines.append(("🔴 Недоступен или TLS истекает: " if unhealthy else "✅ Проверка снова проходит: ") + TARGETS[name])
    body = urllib.parse.urlencode({"chat_id": chat, "text": "\n".join(lines), "disable_web_page_preview": "true"}).encode()
    # Errors are deliberately not rendered: the endpoint contains a credential.
    request = urllib.request.Request("https://api.telegram.org/bot" + token + "/sendMessage", data=body)
    try:
        with urllib.request.build_opener(RejectRedirect()).open(request, timeout=15) as response:
            if not json.load(response).get("ok"):
                raise RuntimeError("Notification rejected")
    except (OSError, ValueError, urllib.error.URLError):
        raise RuntimeError("External-monitor notification failed") from None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--state", type=pathlib.Path, default=pathlib.Path(".state/external-monitoring/state.json"))
    parser.add_argument("--result", type=pathlib.Path, default=pathlib.Path(".artifacts/external-monitoring/observation.json"))
    parser.add_argument("--notify", action="store_true")
    args = parser.parse_args()
    previous = {}
    if args.state.exists():
        try:
            previous = json.loads(args.state.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            previous = {}
    run = run_probes()
    observations = run["observations"]
    state, changes = transition(previous, observations, run["observed_at"])
    args.result.parent.mkdir(parents=True, exist_ok=True)
    args.result.write_text(json.dumps(run, indent=2), encoding="utf-8")
    print(json.dumps(run), flush=True)
    if args.notify:
        notify(changes)
    args.state.parent.mkdir(parents=True, exist_ok=True)
    args.state.write_text(json.dumps(state), encoding="utf-8")
    return int(any(not observation["success"] for observation in observations))


if __name__ == "__main__":
    raise SystemExit(main())
