"""Independent package checks; does not import any candidate engine."""
from pathlib import Path
from zipfile import ZipFile
from collections import Counter
from xml.etree import ElementTree as ET
import hashlib,json,posixpath,statistics,copy,re,sys
ROOT=Path(__file__).resolve().parent
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
M='{http://schemas.openxmlformats.org/officeDocument/2006/math}'
P='{http://schemas.openxmlformats.org/package/2006/relationships}'
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
FEATURES=['tbl','tr','tc','gridSpan','vMerge','numPr','numId','abstractNum','sectPr','headerReference','footerReference','footnoteReference','endnoteReference','bookmarkStart','bookmarkEnd','hyperlink','sdt','fldSimple','fldChar','drawing','tab','br','pStyle']

def visible(node):
    if node.tag in [W+'del',W+'moveFrom']:return ''
    if node.tag in [W+'t',M+'t']:return node.text or ''
    if node.tag==W+'tab':return '\t'
    if node.tag==W+'br':return '\n'
    return ''.join(visible(c) for c in node)+('\n' if node.tag==W+'p' else '')

def tree(node):
    attrs=tuple(sorted((k,v) for k,v in node.attrib.items() if k!='{http://powertools.codeplex.com/2011}Unid'))
    text=node.text if node.tag in [W+'t',W+'delText',W+'instrText',M+'t'] else ((node.text or '').strip() or None)
    return (node.tag,attrs,text,tuple(tree(child) for child in node))

def untouched_tree(root):
    root=copy.deepcopy(root)
    for parent in root.iter():
        for child in list(parent):
            if child.tag==W+'p' and 'The notice period is ' in visible(child):parent.remove(child)
    return tree(root)

def inspect(path):
    with ZipFile(path) as z:
        data={n:z.read(n) for n in z.namelist()}
    roots={n:ET.fromstring(b) for n,b in data.items() if n.endswith('.xml') or n.endswith('.rels')}
    issues=[]; relationships=[]
    types=roots.get('[Content_Types].xml')
    defaults={e.get('Extension') for e in types if e.tag.endswith('Default')}
    overrides={e.get('PartName').lstrip('/') for e in types if e.tag.endswith('Override')}
    for n in data:
        if n=='[Content_Types].xml':continue
        if n not in overrides and n.rsplit('.',1)[-1] not in defaults:issues.append('missing-content-type:'+n)
    for n,root in roots.items():
        if not n.endswith('.rels'):continue
        owner=posixpath.dirname(posixpath.dirname(n))+'/'+posixpath.basename(n)[:-5] if n!='_rels/.rels' else ''
        basedir=posixpath.dirname(owner)
        ids=set()
        for rel in root:
            rid=rel.get('Id'); target=rel.get('Target'); external=rel.get('TargetMode')=='External'
            if rid in ids:issues.append('duplicate-relationship:'+n+':'+rid)
            ids.add(rid)
            resolved=posixpath.normpath(posixpath.join(basedir,target)).lstrip('/')
            if not external and resolved not in data:issues.append('dangling-relationship:'+n+':'+target)
            relationships.append((n,rid,rel.get('Type'),target,external))
    review=[]; facts=Counter(); fields=[]; stories={}
    for n,root in roots.items():
        if not n.startswith('word/') or not n.endswith('.xml'):continue
        if re.fullmatch(r'word/(document|header[0-9]+|footer[0-9]+|footnotes|endnotes|comments)\.xml',n):stories[n]=visible(root)
        for e in root.iter():
            if e.tag.startswith(W) and e.tag[len(W):] in FEATURES:
                tag=e.tag[len(W):]; facts[tag]+=1
                for attr in ['val','id','name','type','orient']:
                    if e.get(W+attr) is not None:facts[tag+'@'+attr+'='+e.get(W+attr)]+=1
            if e.tag in [W+x for x in ['comment','ins','del','moveFrom','moveTo']]:
                review.append((n,e.tag,tuple(sorted((k,v) for k,v in e.attrib.items() if k.startswith(W))),''.join(x.text or '' for x in e.iter() if x.tag in [W+'t',W+'delText'])))
            if e.tag in [W+'instrText',W+'fldSimple']:fields.append((n,e.tag,e.get(W+'instr'),e.text if e.tag==W+'instrText' else None))
    return {'untouchedTree':untouched_tree(roots['word/document.xml']),'nonMainXmlTrees':{n:tree(r) for n,r in roots.items() if n.startswith('word/') and n.endswith('.xml') and n!='word/document.xml'},'issues':issues,'parts':sorted(data),'relationships':sorted(relationships),'stories':stories,'facts':dict(facts),'fields':sorted(fields),'review':sorted(review),'hashes':{n:hashlib.sha256(b).hexdigest() for n,b in data.items()}}

def main():
    label='docxodus-without-persistent-anchors' if '--without-persistent-anchors' in sys.argv else 'docxodus'
    run=json.loads((ROOT/('results/'+label+'-run.json')).read_text());manifest=json.loads((ROOT/'fixture-manifest.json').read_text())
    fixtures={f['id']:f for f in manifest['fixtures']};records=[]
    original={k:inspect(ROOT/'fixtures'/f['file']) for k,f in fixtures.items()}
    for r in run['records']:
        record={'fixture':r['fixture'],'mode':r['mode'],'engineOperationSuccess':r['success']}
        if 'outputFile' not in r:records.append(record);continue
        base=original[r['fixture']];out=inspect(ROOT/r['outputFile']);f=fixtures[r['fixture']]
        expected=dict(base['stories'])
        if r['mode'] not in ['noop','reject-new']:expected['word/document.xml']=expected['word/document.xml'].replace('30 days','60 days',1)
        lost=Counter(base['review'])-Counter(out['review'])
        record.update({'inheritedReviewRecordCount':len(base['review']),'untouchedMainXmlPreserved':base['untouchedTree']==out['untouchedTree'],'nonMainWordXmlPreserved':base['nonMainXmlTrees']==out['nonMainXmlTrees'],'nonMainXmlChangedParts':[n for n,t in base['nonMainXmlTrees'].items() if out['nonMainXmlTrees'].get(n)!=t],'packageClosed':not out['issues'],'issues':out['issues'],'allStoryTextExpected':expected==out['stories'],'structuralFactsPreserved':base['facts']==out['facts'],'fieldInstructionsPreserved':base['fields']==out['fields'],'inheritedReviewPreserved':not lost,'inheritedReviewLost':list(lost.elements()),'relationshipsPreserved':set(base['relationships']).issubset(set(out['relationships'])),'originalPartNamesPreserved':set(base['parts']).issubset(set(out['parts'])),'changedOriginalParts':[n for n in base['parts'] if base['hashes'][n]!=out['hashes'].get(n)],'addedParts':sorted(set(out['parts'])-set(base['parts'])),'staleGuard':r.get('staleRejected'),'untouchedAnchorStable':r.get('untouchedAnchorStable'),'targetAnchorStable':r.get('targetAnchorStable')})
        record['coreInvariantsPass']=all(record[k] for k in ['untouchedMainXmlPreserved','packageClosed','allStoryTextExpected','structuralFactsPreserved','fieldInstructionsPreserved','inheritedReviewPreserved','relationshipsPreserved','originalPartNamesPreserved'])
        record['packageChecksPass']=all(record[k] for k in ['untouchedMainXmlPreserved','nonMainWordXmlPreserved','packageClosed','allStoryTextExpected','structuralFactsPreserved','fieldInstructionsPreserved','inheritedReviewPreserved','relationshipsPreserved','originalPartNamesPreserved'])
        records.append(record)
    summary={}
    for mode in ['noop','direct','tracked','accept-new','reject-new']:
        group=[r for r in records if r['mode']==mode];dur=[r['durationMs'] for r in run['records'] if r['mode']==mode]
        summary[mode]={'fixturesWithInheritedReview':sum(bool(r.get('inheritedReviewRecordCount')) for r in group),'attempted':len(group),'engineOperationSuccess':sum(r['engineOperationSuccess'] for r in group),'coreInvariantsPass':sum(r.get('coreInvariantsPass',False) for r in group),'strictNonTargetXmlPass':sum(r.get('packageChecksPass',False) for r in group),'inheritedReviewPreserved':sum(r.get('inheritedReviewPreserved',False) for r in group),'untouchedAnchorStable':sum(r.get('untouchedAnchorStable',False) for r in group),'targetAnchorStable':sum(r.get('targetAnchorStable',False) for r in group),'medianMs':round(statistics.median(dur),3),'maxMs':round(max(dur),3)}
    result={'schemaVersion':1,'limitations':['Not a Word fidelity test.','No visual/pagination/font fidelity measured.','Checks cover the deliberately narrow generated feature inventory, not all ECMA-376 constructs.','XML schema validation is a separate candidate-validator report, not this independent checker.'],'originalFixturePackageIssues':{k:v['issues'] for k,v in original.items() if v['issues']},'summary':summary,'records':records}
    (ROOT/('results/'+('package-checks' if label=='docxodus' else 'without-persistent-anchors-package-checks')+'.json')).write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(summary,indent=2))
if __name__=='__main__':main()
