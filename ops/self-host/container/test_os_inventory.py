"""Owned synthetic inventory refusal checks; excluded from the container build context."""

import json
import importlib.util
from pathlib import Path
import tempfile
import unittest
import subprocess

spec = importlib.util.spec_from_file_location("owned_os_inventory", Path(__file__).with_name("os-inventory.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
collect_inventory = module.collect_inventory


class InventoryTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="legal-os-inventory-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        for path, contents in {
            "usr/share/doc/owned/copyright": "Owned synthetic notice.",
            "usr/share/common-licenses/Owned": "Owned synthetic licence.",
            "usr/local/bin/node": "Owned synthetic binary.",
            "usr/local/share/node/LICENSE": "Owned synthetic Node notice.",
            "opt/container/runtime-lock.json": json.dumps({
                "schemaVersion": 1, "platform": "linux/amd64", "nodeVersion": "24.22.1",
                "packages": {"owned": "1.0"}, "repositories": ["owned-synthetic-snapshot"],
                "images": {"runtime": "owned-base-image"},
                "bootstrapBuild": {"packages": {"owned-compiler": "1.0"},
                                   "neededLibraries": ["libc.so.6"],
                                   "interpreter": "/lib64/ld-linux-x86-64.so.2"},
            }),
            "opt/container/parser-bootstrap.c": "Owned synthetic source.",
            "opt/container/bin/parser-bootstrap": "Owned synthetic compiled binary.",
        }.items():
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(contents)
        self.query = "owned\t1.0\tamd64\towned-source\t1.0\tii \n"
        (self.root / "opt/container/bin/parser-bootstrap").chmod(0o555)
        lock = json.loads((self.root / "opt/container/runtime-lock.json").read_bytes())
        self.provenance = {
            "schemaVersion": 1, "kind": "owned-parser-bootstrap-build",
            "sourceSha256": module.digest(self.root / "opt/container/parser-bootstrap.c"),
            "binarySha256": module.digest(self.root / "opt/container/bin/parser-bootstrap"),
            "runtimeLockSha256": module.digest(self.root / "opt/container/runtime-lock.json"),
            "baseImage": lock["images"]["runtime"], "buildConfiguration": lock["bootstrapBuild"],
            "neededLibraries": ["libc.so.6"], "interpreter": "/lib64/ld-linux-x86-64.so.2",
            "packages": [{"package": "owned-compiler", "version": "1.0"}],
        }
        self.provenance_path = self.root / "opt/container/parser-bootstrap-build.json"
        self.provenance_path.write_text(json.dumps(self.provenance))

    def test_inventory_retains_exact_source_and_notice_identities(self):
        result = collect_inventory(self.root, self.query)
        self.assertEqual(result["packages"][0]["sourcePackage"], "owned-source")
        self.assertEqual(result["packages"][0]["sourceVersion"], "1.0")
        self.assertEqual(len(result["packages"][0]["copyrightSha256"]), 64)
        self.assertFalse(result["claims"]["formalSbom"])
        self.assertFalse(result["claims"]["sourceComplianceAcceptance"])

    def test_missing_and_empty_notices_refuse(self):
        notice = self.root / "usr/share/doc/owned/copyright"
        notice.unlink()
        with self.assertRaises(FileNotFoundError):
            collect_inventory(self.root, self.query)
        notice.write_text("")
        with self.assertRaises(ValueError):
            collect_inventory(self.root, self.query)

    def test_notice_cannot_escape_document_tree(self):
        notice = self.root / "usr/share/doc/owned/copyright"
        notice.unlink()
        notice.symlink_to(self.root / "usr/local/bin/node")
        with self.assertRaises(ValueError):
            collect_inventory(self.root, self.query)

    def test_duplicate_noninstalled_and_unpinned_packages_refuse(self):
        for query in [self.query * 2, self.query.replace("ii ", "rc "),
                      self.query.replace("1.0", "2.0"), self.query.replace("owned-source", "../escape"), ""]:
            with self.subTest(query=query), self.assertRaises(ValueError):
                collect_inventory(self.root, query)

    def test_bootstrap_hashes_and_exact_toolchain_provenance_are_required(self):
        for field in ["binarySha256", "sourceSha256", "runtimeLockSha256", "baseImage"]:
            with self.subTest(field=field):
                self.provenance_path.write_text(json.dumps({**self.provenance, field: "altered"}))
                with self.assertRaises(ValueError):
                    collect_inventory(self.root, self.query)
        self.provenance_path.write_text(json.dumps({**self.provenance, "packages": []}))
        with self.assertRaises(ValueError):
            collect_inventory(self.root, self.query)

    def test_runtime_refuses_compiler_executables_and_writable_bootstrap(self):
        compiler = self.root / "usr/bin/gcc"
        compiler.parent.mkdir(parents=True)
        compiler.write_text("Owned forbidden runtime compiler fixture.")
        with self.assertRaises(ValueError):
            collect_inventory(self.root, self.query)
        compiler.unlink()
        for mode in [0o755, 0o4555, 0o2555, 0o1555]:
            (self.root / "opt/container/bin/parser-bootstrap").chmod(mode)
            with self.subTest(mode=oct(mode)), self.assertRaises(ValueError):
                collect_inventory(self.root, self.query)

    def test_actual_owned_bootstrap_compiles_to_only_the_existing_runtime_library_closure(self):
        source = Path(__file__).with_name("parser-bootstrap.c")
        lock = json.loads(Path(__file__).with_name("runtime-lock.json").read_bytes())
        binary = self.root / "owned-bootstrap"
        subprocess.run(["/usr/bin/gcc", *lock["bootstrapBuild"]["flags"], str(source), "-o", str(binary)],
                       check=True, capture_output=True, timeout=30)
        self.assertEqual(module.inspect_bootstrap_elf(binary), {
            "neededLibraries": ["libc.so.6"], "interpreter": "/lib64/ld-linux-x86-64.so.2",
        })
        with self.assertRaises(ValueError):
            module.inspect_bootstrap_elf(source)


if __name__ == "__main__":
    unittest.main()
