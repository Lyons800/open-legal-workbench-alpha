"""Bounded USTAR/gzip transport; closed link graph is checked before output."""
import gzip
import hashlib
import os
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import tarfile

MAX_COMPRESSED=256*1024*1024
MAX_FILE=64*1024*1024
MAX_TOTAL=512*1024*1024
MAX_MEMBERS=16384
MAX_EXPANDED=MAX_TOTAL+MAX_MEMBERS*1024+10240
MAX_LINK_HOPS=64

def safe(name):
    return isinstance(name,str) and len(name)<=512 and re.fullmatch(r"[A-Za-z0-9_.@/+:-]+",name) is not None and all(part not in ("",".","..") for part in name.split("/"))
def validate(rows):
    if len(rows)>MAX_MEMBERS or len({r["name"] for r in rows})!=len(rows):
        raise ValueError("members")
    table={r["name"]:r for r in rows}
    total=0
    for row in rows:
        name=row["name"]
        if not safe(name):
            raise ValueError("path")
        for parent in PurePosixPath(name).parents:
            if str(parent)!="." and (str(parent) not in table or table[str(parent)]["kind"]!="directory"):
                raise ValueError("parent")
        if row["kind"]=="file":
            total+=row["size"]
            if row["mode"]!=0o444 or row["size"]>MAX_FILE or total>MAX_TOTAL:
                raise ValueError("file")
        elif row["kind"]=="directory":
            if row["mode"]!=0o555 or row["size"]!=0:raise ValueError("directory")
        elif row["kind"]=="symlink":
            if row["mode"]!=0o777 or row["size"]!=0:raise ValueError("symlink")
        else:raise ValueError("type")
    # Resolve components in POSIX order: expand a symlink BEFORE processing a following '..'.
    for row in rows:
        if row["kind"]!="symlink":continue
        pending=list(PurePosixPath(row["name"]).parent.parts)
        if pending==["."]:pending=[]
        target=row["target"]
        if not target or target.startswith("/"):raise ValueError("link")
        pending+=target.split("/")
        resolved=[];hops=0
        while pending:
            part=pending.pop(0)
            if part in ("","."):continue
            if part=="..":
                if not resolved:raise ValueError("escape")
                resolved.pop();continue
            resolved.append(part)
            item=table.get("/".join(resolved))
            if item is None:raise ValueError("missing-link-target")
            if item["kind"]=="symlink":
                hops+=1
                if hops>MAX_LINK_HOPS:raise ValueError("cycle")
                nested=item["target"]
                if not nested or nested.startswith("/"):raise ValueError("external-link")
                resolved.pop()
                pending=nested.split("/")+pending
            elif item["kind"]!="directory":
                raise ValueError("non-directory-link")
    return rows

def octal(field):
    value=field.strip(b"\0 ")
    if not value:return 0
    if any(c not in b"01234567" for c in value):raise ValueError("numeric-extension")
    return int(value,8)
def text(field):
    value,separator,padding=field.partition(b"\0")
    if separator and any(padding):raise ValueError("string-padding")
    return value.decode("ascii","strict")
def read_capsule(source):
    if source.stat().st_size>MAX_COMPRESSED:raise ValueError("compressed")
    rows=[];expanded=0;declared=0
    with source.open("rb") as compressed,gzip.GzipFile(fileobj=compressed,mode="rb") as stream:
        def read(size):
            nonlocal expanded
            if size<0 or expanded+size>MAX_EXPANDED:raise ValueError("expanded")
            chunks=[];left=size
            while left:
                data=stream.read(min(left,65536))
                if not data:break
                expanded+=len(data);left-=len(data);chunks.append(data)
            return b"".join(chunks)
        while True:
            header=read(512)
            if len(header)!=512:raise ValueError("truncated-header")
            if not any(header):
                trailer=read(10240)
                if len(trailer)<512 or any(trailer):raise ValueError("trailer")
                if read(1):raise ValueError("trailing-data")
                break
            if len(rows)>=MAX_MEMBERS:raise ValueError("members")
            if header[257:265]!=b"ustar\x0000":raise ValueError("unsupported-format")
            if octal(header[148:156])!=sum(header[:148])+8*32+sum(header[156:]):
                raise ValueError("checksum")
            kind={b"0":"file",b"\0":"file",b"5":"directory",b"2":"symlink"}.get(header[156:157])
            if kind is None:raise ValueError("unsupported-extension")
            name=text(header[:100]);prefix=text(header[345:500])
            name=(prefix+"/"+name) if prefix else name
            if kind=="directory" and name.endswith("/"):name=name[:-1]
            size=octal(header[124:136]);mode=octal(header[100:108])
            if not safe(name) or (kind=="file" and (size>MAX_FILE or mode!=0o444)) or (kind!="file" and size!=0):
                raise ValueError("header-policy")
            declared+=size
            if declared>MAX_TOTAL:raise ValueError("total")
            if kind=="directory" and mode!=0o555:raise ValueError("mode")
            if kind=="symlink" and mode!=0o777:raise ValueError("mode")
            row={"name":name,"kind":kind,"size":size,"mode":mode}
            if kind=="symlink":row["target"]=text(header[157:257])
            padded=((size+511)//512)*512
            body=read(padded)
            if len(body)!=padded or any(body[size:]):raise ValueError("body")
            if kind=="file":row["data"]=body[:size]
            rows.append(row)
    return validate(rows)

def create(source,output):
    if not source.is_absolute() or source.resolve()!=source or not source.is_dir() or output.exists():
        raise ValueError("source")
    paths=[]
    for path in source.rglob("*"):
        if len(paths)>=MAX_MEMBERS:raise ValueError("members")
        paths.append(path)
    paths.sort()
    rows=[]
    for path in paths:
        info=path.lstat();kind="symlink" if stat.S_ISLNK(info.st_mode) else "directory" if stat.S_ISDIR(info.st_mode) else "file" if stat.S_ISREG(info.st_mode) else "unsupported"
        row={"name":str(path.relative_to(source)),"kind":kind,"mode":stat.S_IMODE(info.st_mode),"size":info.st_size if kind=="file" else 0}
        if kind=="symlink":row["target"]=os.readlink(path)
        rows.append(row)
    validate(rows)
    def frozen(info):
        info.uid=info.gid=0;info.uname=info.gname="";info.mtime=0;info.pax_headers={}
        return info
    with output.open("xb") as target,gzip.GzipFile(filename="",fileobj=target,mode="wb",mtime=0) as compressed:
        with tarfile.open(fileobj=compressed,mode="w|",format=tarfile.USTAR_FORMAT) as archive:
            for path in paths:
                archive.add(path,arcname=str(path.relative_to(source)),recursive=False,filter=frozen)
    read_capsule(output)
    return hashlib.sha256(output.read_bytes()).hexdigest()
def extract(source,destination,expected):
    if destination.exists() or not destination.is_absolute() or source.stat().st_size>MAX_COMPRESSED:
        raise ValueError("destination")
    if not re.fullmatch("[a-f0-9]{64}",expected) or hashlib.sha256(source.read_bytes()).hexdigest()!=expected:
        raise ValueError("digest")
    rows=read_capsule(source)
    destination.mkdir(mode=0o700)
    for row in rows:
        path=destination/row["name"]
        path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        if row["kind"]=="directory":path.mkdir(exist_ok=True,mode=0o700)
        elif row["kind"]=="file":
            with path.open("xb") as target:target.write(row["data"])
            path.chmod(0o444)
        else:path.symlink_to(row["target"])
    for row in sorted((r for r in rows if r["kind"]=="directory"),key=lambda r:len(r["name"]),reverse=True):
        (destination/row["name"]).chmod(0o555)
    destination.chmod(0o555)
def main():
    if len(sys.argv)!=5 or sys.argv[1] not in ("create","extract"):raise ValueError("arguments")
    operation,first,second,expected=sys.argv[1:]
    if operation=="create":
        if expected!="-":raise ValueError("create-digest")
        print(create(Path(first),Path(second)))
    else:extract(Path(first),Path(second),expected)
if __name__=="__main__":
    try:main()
    except Exception:
        print("PDF context capsule refused.",file=sys.stderr)
        sys.exit(1)
