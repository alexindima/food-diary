"""Attest compatibility from the exact authorized source and deployed baseline.

SQL overlap still requires an exact review covering old/new clients, rollback,
old workers and partial failure. Migration-free wire compatibility uses the
repository's canonical contract comparison against the exact deployed source.
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess


ROOT = Path(__file__).resolve().parents[2]
SHA = re.compile(r"[a-f0-9]{40}")
MIGRATION = re.compile(r"\d{14}_[A-Za-z0-9_]+")
SNAPSHOTS = "Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots"
AUXILIARY_INPUTS = ("Services", "FoodDiary.TechRadar", "Shared", "FoodDiary.Analyzers",
                    "Directory.Build.props", "Directory.Packages.props", "FoodDiary.slnx", "NuGet.config",
                    ".nuget", ".dockerignore", ".editorconfig", ".github/workflows/deploy.yml",
                    "scripts/deploy/configure_service_environment.py", "docker-compose.yml",
                    "docker-compose.mail-relay-diagnostics.yml", "scripts/deploy/job-manager-diagnostics.sh",
                    "scripts/deploy/install_rabbitmq_probe.py", "infra/observability/host_collector.py",
                    "docker-compose.mailrelay-secrets.yml", "docs/architecture/persistence-technical-sources.txt")


def git(root, *arguments):
    return subprocess.check_output(["git", *arguments], cwd=root, text=True).strip()


def compatibility_evidence(baseline, report, auxiliary_changed):
    if (not isinstance(baseline, dict) or set(baseline) != {"sha", "apiContractSha"}
            or not all(isinstance(value, str) and SHA.fullmatch(value) for value in baseline.values())):
        raise ValueError("Invalid deployed compatibility baseline")
    if (not isinstance(report, dict) or report.get("baseRef") != baseline["sha"]
            or report.get("snapshotPath") != SNAPSHOTS + "/openapi-full-contract.json"
            or report.get("payloadSnapshotPath") != SNAPSHOTS + "/payload-contract-snapshots.json"):
        raise ValueError("Compatibility report does not match the exact deployed baseline")
    for name in ("breakingCount", "behavioralRestrictionCount"):
        if type(report.get(name)) is not int or report[name] < 0:
            raise ValueError("Incomplete API compatibility report")
    compatible = (report["breakingCount"] == 0 and report["behavioralRestrictionCount"] == 0
                  and isinstance(report.get("behavioralCompatibility"), dict)
                  and report["behavioralCompatibility"].get("status") == "compatible")
    return {"fromSha": baseline["sha"], "fromContractSha": baseline["apiContractSha"],
            "backwardCompatible": compatible, "auxiliaryUnchanged": not auxiliary_changed}


def migration_hash(root, identifier):
    if not isinstance(identifier, str) or not MIGRATION.fullmatch(identifier):
        raise ValueError("Invalid reviewed migration ID")
    digest = hashlib.sha256()
    for suffix in (".cs", ".Designer.cs"):
        name = identifier + suffix
        path = root / "FoodDiary.Infrastructure/Migrations" / name
        if path.is_symlink() or not path.is_file():
            raise ValueError("Reviewed migration source is missing or is a symlink")
        digest.update(name.encode() + b"\0" + path.read_bytes().replace(b"\r\n", b"\n") + b"\0")
    return digest.hexdigest()


def attest(root, policy, source_sha, contract_sha):
    if not all(isinstance(value, str) and SHA.fullmatch(value) for value in (source_sha, contract_sha)):
        raise ValueError("Invalid source/contract SHA")
    if not isinstance(policy, dict) or set(policy) != {"schemaVersion", "transitions"} or policy["schemaVersion"] != 1:
        raise ValueError("Invalid overlap policy schema")
    if not isinstance(policy["transitions"], list):
        raise ValueError("Invalid overlap policy transitions")
    transitions = []
    seen = set()
    for entry in policy["transitions"]:
        if not isinstance(entry, dict) or set(entry) != {"fromSha", "toContractSha", "migrations", "review", "bidirectionalCompatibility"}:
            raise ValueError("Invalid reviewed transition fields")
        if not all(isinstance(entry[key], str) and SHA.fullmatch(entry[key]) for key in ("fromSha", "toContractSha")):
            raise ValueError("Invalid reviewed transition SHA")
        if (entry["bidirectionalCompatibility"] is not True or not isinstance(entry["review"], str)
                or not 1 <= len(entry["review"].strip()) <= 500 or any(ord(c) < 32 for c in entry["review"])):
            raise ValueError("Overlap requires an explicit bidirectional compatibility review")
        migrations = entry["migrations"]
        if not isinstance(migrations, dict):
            raise ValueError("Invalid reviewed migration hashes")
        # Validate every entry, even when it targets another contract, so stale
        # or edited migration approvals cannot survive unnoticed.
        for identifier, expected in migrations.items():
            if migration_hash(root, identifier) != expected:
                raise ValueError("Reviewed migration source hash changed")
        identity = (entry["fromSha"], entry["toContractSha"], tuple(sorted(migrations)))
        if identity in seen:
            raise ValueError("Duplicate reviewed transition")
        seen.add(identity)
        if entry["toContractSha"] == contract_sha:
            transitions.append({"fromSha": entry["fromSha"], "migrationIds": sorted(migrations), "review": entry["review"]})
    return {"schemaVersion": 1, "candidateSha": source_sha, "targetContractSha": contract_sha, "transitions": transitions}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-sha", required=True)
    parser.add_argument("--contract-sha", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--baseline", type=Path)
    args = parser.parse_args()
    if git(ROOT, "rev-parse", "HEAD") != args.source_sha or git(ROOT, "rev-parse", "HEAD:" + SNAPSHOTS) != args.contract_sha:
        raise ValueError("Overlap attestation must use the authorized source revision and snapshot tree")
    if git(ROOT, "status", "--porcelain", "--untracked-files=normal"):
        raise ValueError("Compatibility attestation requires a clean authorized source checkout")
    policy = json.loads((ROOT / "scripts/deploy/overlap-approvals.json").read_text(encoding="utf-8"))
    result = attest(ROOT, policy, args.source_sha, args.contract_sha)
    baseline = json.loads(args.baseline.read_text(encoding="utf-8")) if args.baseline else None
    if baseline is not None:
        if (not isinstance(baseline, dict) or not isinstance(baseline.get("sha"), str)
                or not SHA.fullmatch(baseline["sha"])
                or git(ROOT, "rev-parse", baseline["sha"] + ":" + SNAPSHOTS) != baseline.get("apiContractSha")):
            raise ValueError("Deployed contract does not match its exact Git source")
        report = subprocess.run([
            "pwsh", "-NoProfile", "-File", str(ROOT / ".llm-wiki/tools/Test-LlmWikiApiCompatibility.ps1"),
            "-BaseRef", baseline["sha"], "-Format", "Json",
        ], cwd=ROOT, capture_output=True, text=True, check=True, timeout=180)
        changed = bool(git(ROOT, "diff", "--name-only", baseline["sha"], args.source_sha, "--", *AUXILIARY_INPUTS))
        result["compatibility"] = compatibility_evidence(baseline, json.loads(report.stdout), changed)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Validated {len(result['transitions'])} exact reviewed overlap transitions.")
    if "compatibility" in result:
        print("Verified deployed API compatibility and auxiliary source inputs.")


if __name__ == "__main__":
    main()
