"""Owned candidate-free capsule transport controls; no parser imports or Docker."""
import hashlib
import io
import gzip
import importlib.util
from unittest.mock import patch
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
SCRIPT=Path(__file__).with_name("context-archive.py")
def call(*args):
    return subprocess.run([sys.executable,"-I","-S","-B",str(SCRIPT),*map(str,args)],
                          capture_output=True,text=True)
class CapsuleTests(unittest.TestCase):
    def test_exact_modes_bytes_and_contained_symlink_survive_round_trip(self):
        with tempfile.TemporaryDirectory(prefix="owned-pdf-capsule-") as directory:
            root=Path(directory);source=root/"source";source.mkdir();nested=source/"nested";nested.mkdir()
            (nested/"owned.js").write_bytes(b"owned source")
            (nested/"owned.js").chmod(0o444)
            (source/"alias").symlink_to("nested")
            nested.chmod(0o555);source.chmod(0o555)
            archive=root/"context.tar.gz"
            created=call("create",source,archive,"-")
            self.assertEqual(created.returncode,0,created.stderr)
            digest=hashlib.sha256(archive.read_bytes()).hexdigest()
            self.assertEqual(created.stdout.strip(),digest)
            output=root/"unpacked"
            extracted=call("extract",archive,output,digest)
            self.assertEqual(extracted.returncode,0,extracted.stderr)
            self.assertEqual((output/"alias/owned.js").read_bytes(),b"owned source")
            self.assertTrue((output/"alias").is_symlink())
            self.assertEqual((output/"nested").stat().st_mode&0o777,0o555)
            self.assertEqual((output/"nested/owned.js").stat().st_mode&0o777,0o444)
            for path in [source,nested,output,output/"nested"]:path.chmod(0o755)
    def test_digest_mismatch_creates_no_output(self):
        with tempfile.TemporaryDirectory(prefix="owned-pdf-capsule-hash-") as directory:
            root=Path(directory);archive=root/"owned.tar.gz";archive.write_bytes(b"owned invalid archive")
            output=root/"no-output"
            result=call("extract",archive,output,"0"*64)
            self.assertNotEqual(result.returncode,0);self.assertFalse(output.exists())
    def test_traversal_external_links_hardlinks_and_alias_ancestors_create_no_output(self):
        for kind in ("traversal","external-link","hardlink","alias-ancestor"):
            with self.subTest(kind=kind),tempfile.TemporaryDirectory(prefix="owned-pdf-capsule-refuse-") as directory:
                root=Path(directory);archive=root/"owned.tar.gz"
                with tarfile.open(archive,"w:gz",format=tarfile.USTAR_FORMAT) as target:
                    row=tarfile.TarInfo("../escape" if kind=="traversal" else "owned")
                    row.mode=0o444
                    if kind in ("external-link","alias-ancestor"):
                        row.type=tarfile.SYMTYPE;row.linkname="/etc" if kind=="external-link" else "inside"
                    elif kind=="hardlink":
                        row.type=tarfile.LNKTYPE;row.linkname="inside"
                    else:row.size=1
                    target.addfile(row,io.BytesIO(b"x") if row.isfile() else None)
                    if kind=="alias-ancestor":
                        child=tarfile.TarInfo("owned/child");child.mode=0o444;child.size=1
                        target.addfile(child,io.BytesIO(b"x"))
                output=root/"no-output"
                result=call("extract",archive,output,hashlib.sha256(archive.read_bytes()).hexdigest())
                self.assertNotEqual(result.returncode,0);self.assertFalse(output.exists())


class ClosedGraphAndBounds(unittest.TestCase):
    def module(self):
        spec=importlib.util.spec_from_file_location("owned_context_archive",SCRIPT)
        module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        return module
    def test_chained_relative_sibling_escape_and_cycles_refuse_before_output(self):
        for kind in ("sibling-chain","cycle"):
            with self.subTest(kind=kind),tempfile.TemporaryDirectory(prefix="owned-capsule-chain-") as directory:
                root=Path(directory);(root/"outside").mkdir()
                archive=root/"owned.tar.gz"
                with tarfile.open(archive,"w:gz",format=tarfile.USTAR_FORMAT) as target:
                    if kind=="sibling-chain":
                        outside=tarfile.TarInfo("outside");outside.type=tarfile.DIRTYPE;outside.mode=0o555
                        target.addfile(outside)
                    for name,link in ([("b","."),("a","b/../outside")] if kind=="sibling-chain" else [("a","b"),("b","a")]):
                        row=tarfile.TarInfo(name);row.type=tarfile.SYMTYPE;row.linkname=link;row.mode=0o777
                        target.addfile(row)
                output=root/"no-output"
                result=call("extract",archive,output,hashlib.sha256(archive.read_bytes()).hexdigest())
                self.assertNotEqual(result.returncode,0);self.assertFalse(output.exists())
    def test_valid_chained_inside_directory_aliases_remain_supported(self):
        with tempfile.TemporaryDirectory(prefix="owned-capsule-contained-") as directory:
            root=Path(directory);source=root/"source";source.mkdir();inside=source/"inside";inside.mkdir()
            (inside/"owned.js").write_bytes(b"owned")
            (inside/"owned.js").chmod(0o444)
            (source/"b").symlink_to("inside");(source/"a").symlink_to("b")
            inside.chmod(0o555);source.chmod(0o555)
            archive=root/"owned.tar.gz";result=call("create",source,archive,"-")
            self.assertEqual(result.returncode,0,result.stderr)
            output=root/"unpacked"
            result=call("extract",archive,output,result.stdout.strip())
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertEqual((output/"a/owned.js").read_bytes(),b"owned")
            for path in [source,inside,output,output/"inside"]:path.chmod(0o755)
    def test_oversized_declared_member_and_extensions_refuse_without_consuming_body(self):
        module=self.module()
        for kind in ("oversized","pax"):
            with self.subTest(kind=kind),tempfile.TemporaryDirectory(prefix="owned-capsule-header-") as directory:
                archive=Path(directory)/"owned.tar.gz"
                row=tarfile.TarInfo("owned");row.mode=0o444
                row.size=module.MAX_FILE+1 if kind=="oversized" else 1024*1024
                if kind=="pax":row.type=tarfile.XHDTYPE
                with gzip.open(archive,"wb") as target:
                    target.write(row.tobuf(format=tarfile.USTAR_FORMAT))
                    target.write(b"x"*(1024*1024))
                original=module.gzip.GzipFile
                observation={"returned":0,"requested":[]}
                class Observed:
                    def __init__(self,*args,**kwargs):self.stream=original(*args,**kwargs)
                    def __enter__(self):return self
                    def __exit__(self,*args):return self.stream.__exit__(*args)
                    def read(self,size):
                        observation["requested"].append(size)
                        data=self.stream.read(size);observation["returned"]+=len(data);return data
                with patch.object(module.gzip,"GzipFile",Observed):
                    with self.assertRaisesRegex(ValueError,"header-policy" if kind=="oversized" else "unsupported-extension"):
                        module.read_capsule(archive)
                self.assertEqual(observation["returned"],512)
                self.assertLessEqual(max(observation["requested"]),512)
                output=Path(directory)/"no-output"
                result=call("extract",archive,output,hashlib.sha256(archive.read_bytes()).hexdigest())
                self.assertNotEqual(result.returncode,0);self.assertFalse(output.exists())
    def test_actual_member_bound_refuses_next_header_without_creating_output(self):
        module=self.module()
        with tempfile.TemporaryDirectory(prefix="owned-capsule-members-") as directory:
            root=Path(directory);archive=root/"owned.tar.gz"
            with gzip.open(archive,"wb") as target:
                for i in range(module.MAX_MEMBERS+1):
                    row=tarfile.TarInfo("owned-"+str(i));row.mode=0o444;row.size=0
                    target.write(row.tobuf(format=tarfile.USTAR_FORMAT))
                target.write(bytes(1024))
            self.assertLess(archive.stat().st_size,512*1024)
            with self.assertRaisesRegex(ValueError,"members"):module.read_capsule(archive)
            output=root/"no-output"
            result=call("extract",archive,output,hashlib.sha256(archive.read_bytes()).hexdigest())
            self.assertNotEqual(result.returncode,0);self.assertFalse(output.exists())
    def test_aggregate_declared_size_is_bounded_without_allocating_payloads(self):
        module=self.module()
        rows=[{"name":"owned-"+str(i),"kind":"file","mode":0o444,"size":module.MAX_FILE} for i in range(9)]
        with self.assertRaisesRegex(ValueError,"file"):module.validate(rows)

if __name__=="__main__":unittest.main()
