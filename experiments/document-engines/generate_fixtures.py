"""Original Apache-2.0 synthetic OOXML fixtures; no client or third-party document content."""
from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import hashlib, json, struct, zlib

ROOT=Path(__file__).resolve().parent
OUT=ROOT/'fixtures'
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
P='http://schemas.openxmlformats.org/package/2006/relationships'
TARGET='The notice period is 30 days.'
DATE='2026-01-01T00:00:00Z'
FEATURES=['plain','styles','split-runs','unicode-composed','unicode-decomposed','emoji-rtl','table','merged-table','nested-table','decimal-numbering','multilevel-numbering','header','footer','footnotes','endnotes','one-comment','reviewer-comments','insertion','deletion','reviewer-revisions','move-pair','simple-field','complex-field','bookmark','external-hyperlink','internal-hyperlink','content-control','tabs-breaks','section-break','landscape','image','math','borders-shading','character-format','numbering-restart','comments-revisions','notes-table','combined','long-document','empty-paragraphs']

def run(text,prop=''):
    return f'<w:r>{"<w:rPr>"+prop+"</w:rPr>" if prop else ""}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>'
def para(text,prop=''):
    return f'<w:p>{"<w:pPr>"+prop+"</w:pPr>" if prop else ""}{run(text)}</w:p>'
def xml(body): return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+body

def png():
    def chunk(k,data): return struct.pack('>I',len(data))+k+data+struct.pack('>I',zlib.crc32(k+data)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\x00\x33\x55\x33'))+chunk(b'IEND',b'')

def make(feature,index):
    parts={}; rels=[]; overrides=[]; features=set([feature])
    if feature=='combined':features.update(['table','decimal-numbering','header','footer','footnotes','endnotes','reviewer-comments','reviewer-revisions','complex-field','bookmark','character-format'])
    if feature=='comments-revisions':features.update(['reviewer-comments','reviewer-revisions'])
    if feature=='notes-table':features.update(['footnotes','endnotes','table'])
    body=para(f'SYNTHETIC ENGINE FIXTURE {index:02}: {feature}. Not a legal agreement.')
    if feature=='split-runs':body+='<w:p>'+run('The notice period is ')+run('30', '<w:b/>')+run(' days.')+'</w:p>'
    else:body+=para(TARGET)
    body+=para('An untouched provision remains unchanged. Its anchor and text must survive.')
    sect='<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>'
    def relation(rid,kind,target,external=False):rels.append(f'<Relationship Id="{rid}" Type="{R}/{kind}" Target="{target}"'+(' TargetMode="External"' if external else '')+'/>')
    def part(path,content,ctype):parts['word/'+path]=xml(content).encode();overrides.append((path,ctype))
    if 'styles' in features:body+=para('A styled heading','<w:pStyle w:val="Heading1"/>')+para('A styled paragraph','<w:pStyle w:val="BodyText"/>')
    if 'unicode-composed' in features:body+=para('Éire — Café; naïve; €100; “quoted” and counsel’s notes.')
    if 'unicode-decomposed' in features:body+=para('\ufeffE\u0301ire; Cafe\u0301; composed é differs from e\u0301.')
    if 'emoji-rtl' in features:body+=para('👩🏽‍⚖️ 😀; العربية; עברית; 中文; Ελληνικά.')
    cell=lambda text:f'<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>{para(text)}</w:tc>'
    table='<w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr>'+cell('Cell A')+cell('Cell B')+'</w:tr><w:tr>'+cell('Cell C')+cell('Cell D')+'</w:tr></w:tbl>'
    if 'table' in features:body+=table
    if 'merged-table' in features:body+='<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>'+para('Merged across two columns')+'</w:tc></w:tr><w:tr>'+cell('Left')+cell('Right')+'</w:tr></w:tbl>'
    if 'nested-table' in features:body+='<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc>'+para('Outer cell')+table+'<w:p/></w:tc></w:tr></w:tbl>'
    if features.intersection({'decimal-numbering','multilevel-numbering','numbering-restart'}):
        for level,text in [(0,'First numbered clause'),(1 if 'multilevel-numbering' in features else 0,'Second numbered clause')]:body+=para(text,f'<w:numPr><w:ilvl w:val="{level}"/><w:numId w:val="1"/></w:numPr>')
        if 'numbering-restart' in features:body+=para('Restarted clause','<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>')
    if 'header' in features:
        relation('rHeader','header','header1.xml');part('header1.xml',f'<w:hdr xmlns:w="{W}">{para("SYNTHETIC HEADER — preserved")}</w:hdr>','header');sect='<w:headerReference w:type="default" r:id="rHeader"/>'+sect
    if 'footer' in features:
        relation('rFooter','footer','footer1.xml');part('footer1.xml',f'<w:ftr xmlns:w="{W}">{para("SYNTHETIC FOOTER — preserved")}</w:ftr>','footer');sect='<w:footerReference w:type="default" r:id="rFooter"/>'+sect
    for note in ['footnotes','endnotes']:
        if note in features:
            singular=note[:-1];relation('r'+note,note,note+'.xml')
            content=f'<w:{note} xmlns:w="{W}"><w:{singular} w:id="-1" w:type="separator"><w:p><w:r><w:separator/></w:r></w:p></w:{singular}><w:{singular} w:id="0" w:type="continuationSeparator"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:{singular}><w:{singular} w:id="1">{para("Original synthetic "+singular+" text.")}</w:{singular}></w:{note}>'
            part(note+'.xml',content,note);body+='<w:p>'+run('A note reference')+f'<w:r><w:{singular}Reference w:id="1"/></w:r></w:p>'
    if features.intersection({'one-comment','reviewer-comments'}):
        relation('rComments','comments','comments.xml');comments=''
        for i,author in ([(10,'Synthetic Reviewer Alice'),(11,'Synthetic Reviewer Bob')] if 'reviewer-comments' in features else [(10,'Synthetic Reviewer Alice')]):
            comments+=f'<w:comment w:id="{i}" w:author="{author}" w:date="{DATE}" w:initials="SR">{para("Original inherited comment "+str(i))}</w:comment>'
            body+=f'<w:p><w:commentRangeStart w:id="{i}"/>{run("Commented passage "+str(i))}<w:commentRangeEnd w:id="{i}"/><w:r><w:commentReference w:id="{i}"/></w:r></w:p>'
        part('comments.xml',f'<w:comments xmlns:w="{W}">{comments}</w:comments>','comments')
    if features.intersection({'insertion','reviewer-revisions'}):body+=f'<w:p><w:ins w:id="1001" w:author="Synthetic Reviewer Alice" w:date="{DATE}">{run("Inherited inserted wording")}</w:ins></w:p>'
    if features.intersection({'deletion','reviewer-revisions'}):body+=f'<w:p><w:del w:id="1002" w:author="Synthetic Reviewer Bob" w:date="{DATE}"><w:r><w:delText>Inherited deleted wording</w:delText></w:r></w:del></w:p>'
    if 'move-pair' in features:body+=f'<w:p><w:moveFromRangeStart w:id="1003" w:name="synthetic_move" w:author="Synthetic Reviewer Alice" w:date="{DATE}"/><w:moveFrom w:id="1004" w:author="Synthetic Reviewer Alice" w:date="{DATE}">{run("Moved wording")}</w:moveFrom><w:moveFromRangeEnd w:id="1003"/></w:p><w:p><w:moveToRangeStart w:id="1005" w:name="synthetic_move" w:author="Synthetic Reviewer Alice" w:date="{DATE}"/><w:moveTo w:id="1006" w:author="Synthetic Reviewer Alice" w:date="{DATE}">{run("Moved wording")}</w:moveTo><w:moveToRangeEnd w:id="1005"/></w:p>'
    if 'simple-field' in features:body+='<w:p><w:fldSimple w:instr=" PAGE ">'+run('1')+'</w:fldSimple></w:p>'
    if 'complex-field' in features:body+='<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> REF synthetic_bookmark </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'+run('Saved field result')+'<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    if features.intersection({'bookmark','complex-field','internal-hyperlink'}):body+='<w:p><w:bookmarkStart w:id="50" w:name="synthetic_bookmark"/>'+run('Bookmarked retained text')+'<w:bookmarkEnd w:id="50"/></w:p>'
    if 'external-hyperlink' in features:relation('rLink','hyperlink','https://example.invalid/synthetic-fixture',True);body+='<w:p><w:hyperlink r:id="rLink">'+run('Synthetic external link')+'</w:hyperlink></w:p>'
    if 'internal-hyperlink' in features:body+='<w:p><w:hyperlink w:anchor="synthetic_bookmark">'+run('Jump to retained bookmark')+'</w:hyperlink></w:p>'
    if 'content-control' in features:body+='<w:sdt><w:sdtPr><w:alias w:val="Synthetic field"/><w:tag w:val="owned_fixture"/><w:id w:val="500"/></w:sdtPr><w:sdtContent>'+para('Content control value')+'</w:sdtContent></w:sdt>'
    if 'tabs-breaks' in features:body+='<w:p>'+run('Before tab')+'<w:r><w:tab/></w:r>'+run('After tab')+'<w:r><w:br/></w:r>'+run('After line break')+'<w:r><w:br w:type="page"/></w:r>'+run('After page break')+'</w:p>'
    if 'section-break' in features:body+=para('Section one end','<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>')+para('Section two begins')
    if 'landscape' in features:sect='<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>'
    if 'image' in features:
        relation('rImage','image','media/pixel.png');parts['word/media/pixel.png']=png()
        body+='<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="Owned synthetic pixel"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="pixel.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImage"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
    if 'math' in features:body+='<w:p><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x + y = z</m:t></m:r></m:oMath></w:p>'
    if 'borders-shading' in features:body+=para('Bordered shaded paragraph','<w:pBdr><w:bottom w:val="single" w:sz="4" w:color="333333"/></w:pBdr><w:shd w:val="clear" w:fill="EEEEEE"/>')
    if 'character-format' in features:body+='<w:p>'+run('Bold italic underlined text','<w:b/><w:i/><w:color w:val="345678"/><w:u w:val="single"/>')+'</w:p>'
    if 'long-document' in features:body+=''.join(para(f'Owned synthetic paragraph {i}. This retained wording is outside the targeted edit.') for i in range(100))
    if 'empty-paragraphs' in features:body+='<w:p/><w:p>'+run('Whitespace  retained  exactly')+'</w:p><w:p/>'
    parts['word/document.xml']=xml(f'<w:document xmlns:w="{W}" xmlns:r="{R}"><w:body>{body}<w:sectPr>{sect}</w:sectPr></w:body></w:document>').encode()
    styles=f'<w:styles xmlns:w="{W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Liberation Serif" w:hAnsi="Liberation Serif"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/><w:basedOn w:val="Normal"/></w:style></w:styles>'
    part('styles.xml',styles,'styles');relation('rStyles','styles','styles.xml')
    part('settings.xml',f'<w:settings xmlns:w="{W}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/></w:settings>','settings');relation('rSettings','settings','settings.xml')
    levels=''.join(f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%{i+1}."/><w:lvlJc w:val="left"/></w:lvl>' for i in range(3))
    part('numbering.xml',f'<w:numbering xmlns:w="{W}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>{levels}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>','numbering');relation('rNumbering','numbering','numbering.xml')
    parts['word/_rels/document.xml.rels']=xml(f'<Relationships xmlns="{P}">{"".join(rels)}</Relationships>').encode()
    parts['_rels/.rels']=xml(f'<Relationships xmlns="{P}"><Relationship Id="rDoc" Type="{R}/officeDocument" Target="word/document.xml"/></Relationships>').encode()
    contenttypes='<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    for path,kind in overrides:contenttypes+=f'<Override PartName="/word/{path}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}+xml"/>'
    parts['[Content_Types].xml']=xml(contenttypes+'</Types>').encode()
    path=OUT/f'{index:02}-{feature}.docx'
    with ZipFile(path,'w',compression=ZIP_DEFLATED) as z:
        for name,data in sorted(parts.items()):
            info=ZipInfo(name,(1980,1,1,0,0,0));info.compress_type=ZIP_DEFLATED;z.writestr(info,data)
    return {'id':path.stem,'file':path.name,'features':sorted(features),'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'byteLength':path.stat().st_size,'target':TARGET,'replacement':TARGET.replace('30 days','60 days')}

def main():
    OUT.mkdir(exist_ok=True)
    fixtures=[make(feature,i+1) for i,feature in enumerate(FEATURES)]
    (ROOT/'fixture-manifest.json').write_text(json.dumps({'schemaVersion':1,'license':'Apache-2.0','provenance':'Original synthetic content generated by generate_fixtures.py; no client or third-party documents. The one-pixel image is generated with Python stdlib; font names reference installed fonts and no font binaries are embedded.','generation':'Deterministic ZIP timestamps and sorted parts. XML well-formedness, relationship closure and content-type declarations are checked separately; ECMA XSD and Microsoft Word validation remain pending.','fixtures':fixtures},indent=2)+'\n')
    print(f'Generated {len(fixtures)} owned synthetic fixtures.')
if __name__=='__main__':main()
