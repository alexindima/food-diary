import copy
import json
from pathlib import Path
import tempfile
import unittest

import release_compatibility as compatibility


class CompatibilityTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="fd-overlap-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.directory = self.root / "FoodDiary.Infrastructure/Migrations"
        self.directory.mkdir(parents=True)
        self.identifier = "20261207195622_StyleDiaryFeedbackEmail"
        for suffix in (".cs", ".Designer.cs"):
            (self.directory / (self.identifier + suffix)).write_text("reviewed migration\n")
        self.entry = {"fromSha": "b" * 40, "toContractSha": "c" * 40,
                      "migrations": {self.identifier: compatibility.migration_hash(self.root, self.identifier)},
                      "review": "Reviewed old/new API, frontend, workers, partial failure and rollback.",
                      "bidirectionalCompatibility": True}

    def attest(self, entries=None, contract="c" * 40):
        return compatibility.attest(self.root, {"schemaVersion": 1, "transitions": entries if entries is not None else [self.entry]},
                                    "a" * 40, contract)

    def test_backward_compatibility_requires_exact_complete_report(self):
        baseline = {"sha": "b" * 40, "apiContractSha": "c" * 40}
        report = {"baseRef": baseline["sha"], "snapshotPath": compatibility.SNAPSHOTS + "/openapi-full-contract.json",
                  "payloadSnapshotPath": compatibility.SNAPSHOTS + "/payload-contract-snapshots.json",
                  "breakingCount": 0, "behavioralRestrictionCount": 0, "behavioralCompatibility": {"status": "compatible"}}
        evidence = compatibility.compatibility_evidence(baseline, report, False)
        self.assertTrue(evidence["backwardCompatible"])
        self.assertTrue(evidence["auxiliaryUnchanged"])
        for field in ("breakingCount", "behavioralRestrictionCount"):
            restricted = {**report, field: 1}
            self.assertFalse(compatibility.compatibility_evidence(baseline, restricted, True)["backwardCompatible"])
        with self.assertRaisesRegex(ValueError, "baseline"):
            compatibility.compatibility_evidence(baseline, {**report, "baseRef": "e" * 40}, False)
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            compatibility.compatibility_evidence(baseline, {**report, "breakingCount": None}, False)

    def test_no_approvals_grants_no_exception(self):
        self.assertEqual([], self.attest([])["transitions"])

    def test_exact_review_is_attested_for_candidate_and_sorted_migrations(self):
        result = self.attest()
        self.assertEqual("a" * 40, result["candidateSha"])
        self.assertEqual("c" * 40, result["targetContractSha"])
        self.assertEqual([self.identifier], result["transitions"][0]["migrationIds"])

    def test_other_contract_is_not_approved(self):
        self.assertEqual([], self.attest(contract="d" * 40)["transitions"])

    def test_modified_implementation_or_designer_invalidates_review(self):
        for suffix in (".cs", ".Designer.cs"):
            with self.subTest(suffix=suffix):
                path = self.directory / (self.identifier + suffix)
                path.write_text("unreviewed migration\n")
                with self.assertRaisesRegex(ValueError, "hash changed"):
                    self.attest()
                path.write_text("reviewed migration\n")

    def test_missing_or_partial_review_is_rejected(self):
        for key, value in (("bidirectionalCompatibility", False), ("review", ""), ("fromSha", "master")):
            with self.subTest(key=key):
                entry = copy.deepcopy(self.entry)
                entry[key] = value
                with self.assertRaises(ValueError):
                    self.attest([entry])

    def test_traversal_and_missing_source_are_rejected(self):
        for identifier in ("../secret", "20261207195622_Unknown"):
            with self.assertRaises(ValueError):
                compatibility.migration_hash(self.root, identifier)

    def test_duplicate_transition_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            self.attest([self.entry, self.entry])

    def test_line_endings_do_not_change_review_hash(self):
        expected = compatibility.migration_hash(self.root, self.identifier)
        for path in self.directory.iterdir():
            path.write_bytes(b"reviewed migration\r\n")
        self.assertEqual(expected, compatibility.migration_hash(self.root, self.identifier))

    def test_checked_in_policy_is_conservative_by_default(self):
        policy = json.loads((compatibility.ROOT / "scripts/deploy/overlap-approvals.json").read_text())
        self.assertEqual([], compatibility.attest(compatibility.ROOT, policy, "a" * 40, "c" * 40)["transitions"])


if __name__ == "__main__":
    unittest.main()
