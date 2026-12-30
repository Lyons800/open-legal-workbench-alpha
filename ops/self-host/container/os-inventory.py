"""Record exact installed Debian/Node components and retained notices, not a formal SBOM."""

import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def package_coordinates():
    query = subprocess.check_output(
        ["/usr/bin/dpkg-query", "--show",
         "--showformat=${binary:Package}\t${Version}\t${Architecture}\t${source:Package}\t${source:Version}\t${db:Status-Abbrev}\\n"],
        text=True, env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
    )
    result = []
    for line in query.splitlines():
        fields = line.split("\t")
        if len(fields) != 6 or fields[5] != "ii " or not all(fields[:5]):
            raise ValueError("Bootstrap build inventory refused.")
        result.append(dict(zip(
            ["package", "version", "architecture", "sourcePackage", "sourceVersion"], fields[:5]
        )))
    return sorted(result, key=lambda item: item["package"])


def inspect_bootstrap_elf(binary):
    header = Path(binary).read_bytes()[:20]
    if (len(header) != 20 or header[:6] != b"\x7fELF\x02\x01"
            or int.from_bytes(header[16:18], "little") != 3
            or int.from_bytes(header[18:20], "little") != 62):
        raise ValueError("Bootstrap executable refused.")
    dynamic = subprocess.check_output(
        ["/usr/bin/readelf", "--dynamic", str(binary)], text=True,
        env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
    )
    program = subprocess.check_output(
        ["/usr/bin/readelf", "--program-headers", "--wide", str(binary)], text=True,
        env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
    )
    needed = re.findall(r"\(NEEDED\).*\[([^\]]+)\]", dynamic)
    interpreter = re.findall(r"Requesting program interpreter: ([^\]]+)\]", program)
    stack = [line for line in program.splitlines() if "GNU_STACK" in line]
    if (needed != ["libc.so.6"] or interpreter != ["/lib64/ld-linux-x86-64.so.2"]
            or len(stack) != 1 or "E" in stack[0].split()[-2]
            or "GNU_RELRO" not in program or "BIND_NOW" not in dynamic):
        raise ValueError("Bootstrap executable refused.")
    return {"neededLibraries": needed, "interpreter": interpreter[0]}


def build_bootstrap():
    root = Path("/build")
    lock_path = root / "runtime-lock.json"
    lock = json.loads(lock_path.read_bytes())
    configuration = lock["bootstrapBuild"]
    packages = package_coordinates()
    versions = {item["package"].split(":")[0]: item["version"] for item in packages}
    if any(versions.get(name) != version for name, version in configuration["packages"].items()):
        raise ValueError("Bootstrap build inventory refused.")
    output = root / "output"
    output.mkdir(mode=0o755)
    binary = output / "parser-bootstrap"
    source = root / "parser-bootstrap.c"
    subprocess.run(
        [configuration["compiler"], *configuration["flags"], str(source), "-o", str(binary)],
        check=True, capture_output=True, timeout=30,
        env={"PATH": "/usr/bin:/bin", "LC_ALL": "C", "SOURCE_DATE_EPOCH": "0"},
    )
    details = inspect_bootstrap_elf(binary)
    if (details["neededLibraries"] != configuration["neededLibraries"]
            or details["interpreter"] != configuration["interpreter"]):
        raise ValueError("Bootstrap executable refused.")
    binary.chmod(0o555)
    report = {
        "schemaVersion": 1, "kind": "owned-parser-bootstrap-build",
        "sourceSha256": digest(source), "binarySha256": digest(binary),
        "runtimeLockSha256": digest(lock_path), "baseImage": lock["images"]["runtime"],
        "buildConfiguration": configuration, "packages": packages,
        "compilerSha256": digest(configuration["compiler"]),
        "linkerSha256": digest("/usr/bin/ld"),
        "compilerVersion": subprocess.check_output(
            [configuration["compiler"], "-dumpfullversion"], text=True,
            env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
        ).strip(), **details,
    }
    target = output / "parser-bootstrap-build.json"
    with target.open("x", encoding="utf-8") as stream:
        json.dump(report, stream, sort_keys=True, indent=2)
        stream.write("\n")
    target.chmod(0o444)


def bootstrap_inventory(root, lock):
    binary = root / "opt/container/bin/parser-bootstrap"
    source = root / "opt/container/parser-bootstrap.c"
    provenance_path = root / "opt/container/parser-bootstrap-build.json"
    provenance = json.loads(provenance_path.read_bytes())
    if (not binary.is_file() or binary.is_symlink() or binary.stat().st_mode & 0o7777 != 0o555
            or provenance["schemaVersion"] != 1 or provenance["kind"] != "owned-parser-bootstrap-build"
            or provenance["sourceSha256"] != digest(source)
            or provenance["binarySha256"] != digest(binary)
            or provenance["runtimeLockSha256"] != digest(root / "opt/container/runtime-lock.json")
            or provenance["baseImage"] != lock["images"]["runtime"]
            or provenance["buildConfiguration"] != lock["bootstrapBuild"]
            or provenance["neededLibraries"] != lock["bootstrapBuild"]["neededLibraries"]
            or provenance["interpreter"] != lock["bootstrapBuild"]["interpreter"]):
        raise ValueError("Bootstrap inventory refused.")
    packages = provenance["packages"]
    if not isinstance(packages, list) or not packages:
        raise ValueError("Bootstrap inventory refused.")
    versions = {item["package"].split(":")[0]: item["version"] for item in packages}
    if any(versions.get(name) != version for name, version in lock["bootstrapBuild"]["packages"].items()):
        raise ValueError("Bootstrap inventory refused.")
    return {
        "binarySha256": digest(binary), "sourceSha256": digest(source),
        "buildProvenanceSha256": digest(provenance_path),
    }


def collect_inventory(root=Path("/"), query=None):
    root = root.resolve()
    if query is None:
        query = subprocess.check_output(
            [
                "/usr/bin/dpkg-query",
                "--show",
                "--showformat=${binary:Package}\t${Version}\t${Architecture}\t${source:Package}\t${source:Version}\t${db:Status-Abbrev}\\n",
            ],
            text=True,
            env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
        )
    packages = []
    seen = set()
    for line in query.splitlines():
        fields = line.split("\t")
        if len(fields) != 6 or fields[5] != "ii ":
            raise ValueError("Operating-system inventory refused.")
        name, version, architecture, source, source_version, _ = fields
        if (
            not all((name, version, architecture, source, source_version))
            or name in seen
            or any("/" in field or "\\" in field for field in fields[:5])
        ):
            raise ValueError("Operating-system inventory refused.")
        seen.add(name)
        notice = root / "usr/share/doc" / name.split(":")[0] / "copyright"
        real_notice = notice.resolve(strict=True)
        if not real_notice.is_relative_to(root / "usr/share/doc"):
            raise ValueError("Operating-system inventory refused.")
        if not real_notice.is_file() or not real_notice.stat().st_size:
            raise ValueError("Operating-system inventory refused.")
        packages.append(
            {
                "package": name,
                "version": version,
                "architecture": architecture,
                "sourcePackage": source,
                "sourceVersion": source_version,
                "copyrightPath": "/" + str(real_notice.relative_to(root)),
                "copyrightSha256": digest(real_notice),
            }
        )
    if not packages:
        raise ValueError("Operating-system inventory refused.")
    lock_path = root / "opt/container/runtime-lock.json"
    lock = json.loads(lock_path.read_bytes())
    if lock["schemaVersion"] != 1 or lock["platform"] != "linux/amd64":
        raise ValueError("Operating-system inventory refused.")
    installed = {item["package"].split(":")[0]: item["version"] for item in packages}
    if any(installed.get(name) != version for name, version in lock["packages"].items()):
        raise ValueError("Operating-system inventory refused.")
    if any(name in installed for name in lock["bootstrapBuild"]["packages"]):
        raise ValueError("Runtime contains build-only packages.")
    if any((root / path).exists() for path in ["usr/bin/gcc", "usr/bin/cc", "usr/bin/ld", "usr/bin/as"]):
        raise ValueError("Runtime contains build tools.")
    common = root / "usr/share/common-licenses"
    notices = []
    for notice in sorted(common.iterdir()):
        real_notice = notice.resolve(strict=True)
        if not real_notice.is_relative_to(common) or not real_notice.is_file():
            raise ValueError("Operating-system inventory refused.")
        notices.append({"path": "/" + str(notice.relative_to(root)), "sha256": digest(notice)})
    if not notices:
        raise ValueError("Operating-system inventory refused.")
    return {
        "schemaVersion": 1,
        "kind": "installed-components-and-notices",
        "runtimeLockSha256": digest(lock_path),
        "packages": sorted(packages, key=lambda item: item["package"]),
        "commonLicenses": notices,
        "node": {
            "version": lock["nodeVersion"],
            "binarySha256": digest(root / "usr/local/bin/node"),
            "licenseSha256": digest(root / "usr/local/share/node/LICENSE"),
            "source": "https://nodejs.org/dist/v" + lock["nodeVersion"] + "/node-v" + lock["nodeVersion"] + ".tar.xz",
        },
        "repositories": lock["repositories"],
        "parserBootstrap": bootstrap_inventory(root, lock),
        "claims": {"formalSbom": False, "sourceComplianceAcceptance": False},
    }


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--bootstrap-build"] and Path(__file__) == Path("/build/os-inventory.py"):
            build_bootstrap()
            sys.exit(0)
        if len(sys.argv) != 2 or sys.argv[1] != "/opt/container/os-inventory.json":
            raise ValueError("Operating-system inventory refused.")
        with open(sys.argv[1], "x", encoding="utf-8") as output:
            json.dump(collect_inventory(), output, sort_keys=True, indent=2)
            output.write("\n")
    except Exception:
        print("Operating-system inventory refused.", file=sys.stderr)
        sys.exit(1)
