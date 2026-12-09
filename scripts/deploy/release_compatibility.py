"""Attest reviewed overlap exceptions from the exact authorized source checkout.

No automatic inference of SQL or wire compatibility. Reviews must cover old/new
clients, rollback, old workers and API during migration, including partial failure.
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
    args = parser.parse_args()
    def git(ref):
        return subprocess.check_output(["git", "rev-parse", ref], cwd=ROOT, text=True).strip()
    if git("HEAD") != args.source_sha or git("HEAD:Hosts/tests/FoodDiary.Web.Api.IntegrationTests/Snapshots") != args.contract_sha:
        raise ValueError("Overlap attestation must use the authorized source revision and snapshot tree")
    policy = json.loads((ROOT / "scripts/deploy/overlap-approvals.json").read_text(encoding="utf-8"))
    result = attest(ROOT, policy, args.source_sha, args.contract_sha)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Validated {len(result['transitions'])} exact reviewed overlap transitions.")


if __name__ == "__main__":
    main()
