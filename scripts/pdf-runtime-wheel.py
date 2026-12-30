"""Offline exact wheel inspection only; never imports or executes wheel code."""
import base64
import csv
import hashlib
import io
import json
from pathlib import Path,PurePosixPath
import re
import sys
import zipfile
WHEEL_SHA="50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7"
def main():
    raw=Path(sys.argv[1]).read_bytes()
    if len(raw)!=441183 or hashlib.sha256(raw).hexdigest()!=WHEEL_SHA:
        raise ValueError("wheel")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist()
        rows=list(csv.reader(io.StringIO(z.read("pypdf-7.4.2.dist-info/RECORD").decode())))
        if len(names)!=65 or len(set(names))!=65 or set(names)!={row[0] for row in rows}:
            raise ValueError("members")
        files=[]
        for name in sorted(names):
            p=PurePosixPath(name);info=z.getinfo(name)
            if p.is_absolute() or any(part in ("",".","..") for part in name.split("/")) or "\\" in name or not name.startswith(("pypdf/","pypdf-7.4.2.dist-info/")) or (info.external_attr>>16)&0o170000==0o120000 or info.file_size>2*1024*1024:
                raise ValueError("member")
            data=z.read(name)
            files.append({"path":"package/"+name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest(),"base64":base64.b64encode(data).decode()})
        for name,value,size in rows:
            if value:
                algorithm,expected=value.split("=",1);data=z.read(name)
                if algorithm!="sha256" or len(data)!=int(size) or base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()!=expected:
                    raise ValueError("record")
        archive = z
        metadata = "pypdf-7.4.2.dist-info/"
        notices = [archive.read(metadata + "licenses/LICENSE").decode()]
        for name in sorted(names):
            if not name.endswith(".py"):
                continue
            source = archive.read(name).decode()
            blocks = re.findall(r"(?m)(?:^[ \t]*#[^\n]*\n)+", source)
            if name == "pypdf/pagerange.py":
                blocks.append(source.split('"""')[1])
            for block in blocks:
                if re.search("copyright|licen[cs]e|redistribution|permission notice", block, re.I):
                    notices.append(f"===== {name} =====\n{block}")
        inventory = "\n".join(notices).encode()
        if len(notices)!=41 or len(inventory)!=51607 or hashlib.sha256(inventory).hexdigest()!="6cfe96cafa607bb35f11c878586154f5172e3126a6795a24b2b6436acf75ba55":
            raise ValueError("notices")
        print(json.dumps({"files":files,"noticesBase64":base64.b64encode(inventory).decode()},separators=(",",":")))
if __name__=="__main__":
    try:main()
    except BaseException:
        sys.stderr.write("PDF wheel verification refused.\n")
        raise SystemExit(1)
