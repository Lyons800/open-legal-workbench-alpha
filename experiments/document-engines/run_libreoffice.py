"""No-edit import/export control; not a native-browser or targeted-edit implementation."""
from pathlib import Path
import subprocess,json,time,shutil
from inspect_packages import inspect
ROOT=Path(__file__).resolve().parent
BINARY=shutil.which("soffice")
if not BINARY:
    raise SystemExit("Install LibreOffice and put soffice on PATH.")
def portable(value):
    value = value.replace(BINARY, "soffice")
    for directory, label in ((ROOT, "<fixture-root>"), (Path.home(), "<home>")):
        value = value.replace(directory.as_uri(), "file://" + label).replace(str(directory), label)
    return value

OUT=ROOT/'results/libreoffice-noop';OUT.mkdir(exist_ok=True)
PROFILE=ROOT/'.cache/libreoffice-profile';PROFILE.mkdir(parents=True,exist_ok=True)
manifest=json.loads((ROOT/'fixture-manifest.json').read_text())
command=[str(BINARY),'-env:UserInstallation='+PROFILE.as_uri(),'--headless','--convert-to','docx:Office Open XML Text','--outdir',str(OUT),*[str(ROOT/'fixtures'/f['file']) for f in manifest['fixtures']]]
start=time.monotonic();version=subprocess.run([str(BINARY),'--version'],capture_output=True,text=True,timeout=10)
result=subprocess.run(command,capture_output=True,text=True,timeout=90)
records=[]
for f in manifest['fixtures']:
    record={'fixture':f['id'],'outputExists':(OUT/f['file']).exists()}
    if record['outputExists']:
        before=inspect(ROOT/'fixtures'/f['file']);after=inspect(OUT/f['file'])
        record.update({'packageClosed':not after['issues'],'allStoryTextPreserved':before['stories']==after['stories'],'inheritedReviewPreserved':set(before['review']).issubset(set(after['review'])),'hasInheritedReview':bool(before['review']),'structuralFactsPreserved':before['facts']==after['facts'],'fieldInstructionsPreserved':before['fields']==after['fields'],'untouchedMainXmlPreserved':before['untouchedTree']==after['untouchedTree'],'nonMainWordXmlPreserved':before['nonMainXmlTrees']==after['nonMainXmlTrees'],'issues':after['issues']})
    records.append(record)
output={'schemaVersion':1,'engine':'LibreOffice','version':version.stdout.strip(),'profile':str(PROFILE.relative_to(ROOT)),'command':[portable(x) for x in command],'exitCode':result.returncode,'durationSeconds':round(time.monotonic()-start,3),'stdout':portable(result.stdout),'stderr':portable(result.stderr),'scope':'No-edit import/export normalization control only. No targeted edit, native browser, tracked-batch decision, Word or visual fidelity test.','records':records}
(ROOT/'results/libreoffice-control.json').write_text(json.dumps(output,indent=2)+'\n')
print(json.dumps({'version':output['version'],'outputCount':sum(r['outputExists'] for r in records),'exitCode':result.returncode,'durationSeconds':output['durationSeconds'],'textPreserved':sum(r.get('allStoryTextPreserved',False) for r in records),'reviewPreserved':sum(r.get('inheritedReviewPreserved',False) for r in records),'selectedStructurePreserved':sum(r.get('structuralFactsPreserved',False) for r in records)}))
