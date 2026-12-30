import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  CandidateValidationError,
  probeCandidateValidation,
  validateCandidate,
} from './validation.mjs';

const source = fileURLToPath(new URL('./', import.meta.url));
const host = `
import json,os,socket,stat,subprocess,sys,tempfile
kind,target,node,source=sys.argv[1],int(sys.argv[2]),sys.argv[3],sys.argv[4]
with tempfile.TemporaryDirectory(prefix='legal-owned-validator-') as directory:
    denied=directory+'/synthetic';open(denied,'wb').write(b'OWNED_SYNTHETIC_ONLY')
    listener=socket.socket();listener.bind(('127.0.0.1',0));listener.listen()
    keep=[]
    if kind=='file': descriptor=os.open(denied,os.O_RDONLY)
    elif kind=='directory': descriptor=os.open(directory,os.O_RDONLY|os.O_DIRECTORY)
    elif kind=='pipe': descriptor,other=os.pipe();keep.append(other)
    else:
        left,right=socket.socketpair();keep.extend([left,right]);descriptor=left.fileno()
    os.dup2(descriptor,target,inheritable=True)
    info=os.fstat(target)
    expected={'file':stat.S_ISREG,'directory':stat.S_ISDIR,'pipe':stat.S_ISFIFO,'socket':stat.S_ISSOCK}[kind]
    assert expected(info.st_mode) and os.get_inheritable(target)
    namespace_ids={kind:os.readlink('/proc/self/ns/'+kind) for kind in ('user','mnt','pid','net','ipc','uts','cgroup')}
    request={'mode':'capabilities','deniedPath':denied,'listenerPort':listener.getsockname()[1],'namespaceIDs':namespace_ids,
             'inherited':[{'fd':target,'descriptor':target,'dev':str(info.st_dev),'ino':str(info.st_ino)}]}
    js="""import {fstatSync} from 'node:fs';import {pathToFileURL} from 'node:url';const chunks=[];for await(const c of process.stdin)chunks.push(c);const request=JSON.parse(Buffer.concat(chunks));const row=request.inherited[0];const info=fstatSync(row.fd,{bigint:true});if(String(info.dev)!==row.dev||String(info.ino)!==row.ino)throw new Error('identity');const {probeCandidateValidation}=await import(pathToFileURL(process.argv[1]+'/validation.mjs'));const result=await probeCandidateValidation(request);console.log(JSON.stringify({parentVerified:true,confinement:result.confinement,payload:JSON.parse(Buffer.from(result.bytes).toString('utf8'))}));"""
    result=subprocess.run([node,'--input-type=module','-e',js,source],input=json.dumps(request).encode(),stdout=subprocess.PIPE,stderr=subprocess.PIPE,pass_fds=(target,),timeout=10)
    if result.returncode!=0:raise SystemExit('owned_validation_capability_control_failed')
    sys.stdout.buffer.write(result.stdout)
`;

for (const kind of ['file', 'directory', 'pipe', 'socket'])
  for (const descriptor of [31, 511])
    test(`independent Python profile denies ${kind} capability ${descriptor} with namespace/write/process/network checks`, () => {
      const result = spawnSync(
        '/usr/bin/python3',
        ['-B', '-c', host, kind, String(descriptor), process.execPath, source],
        { encoding: 'utf8', maxBuffer: 16384, timeout: 12000 },
      );
      assert.equal(result.status, 0, 'owned_validation_capability_control_failed');
      const value = JSON.parse(result.stdout);
      assert.equal(value.parentVerified, true);
      assert.equal(value.confinement.started, true);
      assert.equal(value.confinement.completed, true);
      assert.equal(value.confinement.reaped, true);
      assert.equal(value.payload.status, 'passed');
      assert.equal(Object.keys(value.payload.checks).length, 18);
      assert.equal(Object.keys(value.payload.namespaceIDs).length, 7);
      assert.deepEqual(value.payload.limits, {
        addressSpace: [268435456, 268435456],
        cpu: [3, 3],
        descriptors: [32, 32],
        fileSize: [0, 0],
        core: [0, 0],
      });
      assert.equal(value.confinement.diagnosticClean, true);
      assert.ok(Object.values(value.payload.checks).every((check) => check === true));
    });

test('independent Python profile kills started stdout flood and does not trust success before exit', async () => {
  for (const mode of ['stdout-flood', 'early-success-hang'])
    await assert.rejects(
      () => probeCandidateValidation({ mode }),
      (error) => {
        assert.ok(error instanceof CandidateValidationError);
        assert.equal(error.confinement.started, true);
        assert.equal(error.confinement.reaped, true);
        assert.equal(error.confinement.completed, false);
        assert.equal(error.confinement[mode === 'stdout-flood' ? 'outputLimit' : 'timedOut'], true);
        return true;
      },
    );
});

test('actual isolated independent validator refuses malformed and substantive candidate bytes', async () => {
  const fixture = spawnSync(
    '/usr/bin/python3',
    [
      '-B',
      '-c',
      `import sys,json;sys.path.insert(0,sys.argv[1]);from test_validation_worker import *;original=fixtures.fixture_bytes('unicode-split-runs');raw=lower_labels(original);values=[request(original,b'not a zip'),request(original,change(raw,'word/document.xml','<w:body>','<w:body><unclosed>')),request(original,change(raw,'word/settings.xml','<w:zoom','<w:trackRevisions/><w:zoom')),request(original,change(raw,'word/document.xml','<w:b/>','<w:i/>'))];print(json.dumps(values))`,
      source,
    ],
    { encoding: 'utf8', maxBuffer: 1048576, timeout: 5000 },
  );
  assert.equal(fixture.status, 0);
  for (const value of JSON.parse(fixture.stdout))
    await assert.rejects(
      () =>
        validateCandidate({
          originalBytes: Buffer.from(value.originalBase64, 'base64'),
          rawCandidateBytes: Buffer.from(value.rawCandidateBase64, 'base64'),
          originalProjection: value.originalProjection,
          originalVersionId: value.originalVersionId,
          operation: value.operation,
        }),
      (error) => {
        assert.ok(error instanceof CandidateValidationError);
        assert.ok(
          ['invalid_archive', 'invalid_xml', 'package_content_changed'].includes(error.reason),
        );
        assert.equal(error.confinement.started, true);
        assert.equal(error.confinement.completed, true);
        assert.equal(error.confinement.reaped, true);
        return true;
      },
    );
});

test('independent Python address-space hard limit refuses a started 512 MiB allocation', async () => {
  const result = await probeCandidateValidation({ mode: 'memory-limit' });
  assert.equal(result.confinement.started, true);
  assert.equal(result.confinement.completed, true);
  assert.equal(result.confinement.reaped, true);
  assert.equal(result.confinement.diagnosticClean, true);
  assert.deepEqual(JSON.parse(Buffer.from(result.bytes).toString('utf8')), {
    schemaVersion: 1,
    status: 'passed',
    memoryError: true,
    attemptedBytes: 536870912,
  });
});

test('independent Python profile refuses any diagnostic beyond the exact entry marker', async () => {
  await assert.rejects(
    () => probeCandidateValidation({ mode: 'stderr-extra' }),
    (error) => {
      assert.ok(error instanceof CandidateValidationError);
      assert.equal(error.reason, 'unavailable');
      assert.equal(error.confinement.started, true);
      assert.equal(error.confinement.diagnosticClean, false);
      assert.equal(error.confinement.completed, false);
      assert.equal(error.confinement.reaped, true);
      assert.equal(error.confinement.exitCode, 0);
      return true;
    },
  );
});

test('actual isolated literal validator refuses outside-target deltas and stale source authority', async () => {
  const fixture = spawnSync(
    '/usr/bin/python3',
    [
      '-B',
      '-c',
      `
import base64,copy,json,sys
sys.path.insert(0,sys.argv[1])
from test_validation_worker import *
original=fixtures.fixture_bytes('unicode-split-runs')
# An explicitly owned opaque part proves binary-byte preservation, not only parsed XML.
values=parts(original)
values['word/header1.xml']=parts(fixtures.fixture_bytes('repeated-stories'))['word/header1.xml']
values['[Content_Types].xml']=values['[Content_Types].xml'].replace(b'</Types>',b'<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>')
values['word/_rels/document.xml.rels']=values['word/_rels/document.xml.rels'].replace(b'</Relationships>', ('<Relationship Id="rOwnedHeader" Type="'+worker.opc.R+'/header" Target="header1.xml"/></Relationships>').encode())
values['customXml/opaque.bin']=b'OWNED_OPAQUE_BYTES'
values['[Content_Types].xml']=values['[Content_Types].xml'].replace(b'</Types>',b'<Default Extension="bin" ContentType="application/octet-stream"/></Types>')
original=fixtures.package_bytes(values)
projection=worker.opc.inspect(original,VERSION)
anchor=next(a for a in projection['anchors'] if '30 days' in a['text'])
start=anchor['text'].encode().index(b'30 days')
operation={'operation':'literal-edit-space-preserve','projection':projection,'anchor':anchor,'start':start,'end':start+7,'replacement':'60 days'}
raw=change(lower_labels(original),'word/document.xml','<w:t>30 days</w:t>','<w:t xml:space="preserve">60 days</w:t>')
base=request(original,raw,operation)
controls=[]
def add(identifier,value,reason):controls.append({'id':identifier,'request':value,'reason':reason})
for identifier,part,old,new,reason in [
    ('relationship','word/_rels/document.xml.rels','styles.xml','./styles.xml','outside_target_changed'),
    ('header','word/header1.xml','Repeated identical clause','Changed header clause','outside_target_changed'),
    ('binary','customXml/opaque.bin','OWNED_OPAQUE_BYTES','TAMPERED_OPAQUE_BYTES','outside_target_changed'),
    ('format','word/document.xml','<w:b/>','<w:i/>','intra_target_changed'),
    ('settings','word/settings.xml','<w:zoom','<w:trackRevisions/><w:zoom','outside_target_changed')]:
    assert old.encode() in parts(raw)[part],identifier
    tampered=change(raw,part,old,new)
    add(identifier,request(original,tampered,operation),reason)
value=copy.deepcopy(base);value['originalProjection']['anchors'].pop();add('complete-projection',value,'stale_projection')
value=copy.deepcopy(base);value['operation']['anchor']={**value['operation']['anchor'],'nodeSha256':'0'*64};add('node-hash',value,'target_mismatch')
value=copy.deepcopy(base);value['operation']['anchor']={**value['operation']['anchor'],'textSha256':'0'*64};add('text-hash',value,'target_mismatch')
value=copy.deepcopy(base);value['operation']['start']+=1;add('range',value,'candidate_text_mismatch')
value=copy.deepcopy(base);value['operation']['start']=True;add('range-integer-alias',value,'invalid_range')
changed=change(original,'word/settings.xml','<w:zoom','<w:trackRevisions/><w:zoom')
value=copy.deepcopy(base);value['originalBase64']=base64.b64encode(changed).decode();add('changed-original-binary',value,'stale_projection')
print(json.dumps({'positive':base,'controls':controls}))
`,
      source,
    ],
    { encoding: 'utf8', maxBuffer: 1048576, timeout: 5000 },
  );
  assert.equal(fixture.status, 0, 'owned_literal_adversarial_fixture_failed');
  const values = JSON.parse(fixture.stdout);
  const options = (value) => ({
    originalBytes: Buffer.from(value.originalBase64, 'base64'),
    rawCandidateBytes: Buffer.from(value.rawCandidateBase64, 'base64'),
    originalProjection: value.originalProjection,
    originalVersionId: value.originalVersionId,
    operation: value.operation,
  });
  const positive = await validateCandidate(options(values.positive));
  assert.equal(positive.finalValidation.status, 'passed');
  assert.equal(positive.finalValidation.validator, 'literal-touched-leaf-space-preserve-v2');
  assert.equal(positive.confinement.started, true);
  assert.equal(positive.confinement.diagnosticClean, true);
  assert.equal(values.controls.length, 11);
  for (const control of values.controls) {
    await assert.rejects(
      () => validateCandidate(options(control.request)),
      (error) => {
        assert.ok(error instanceof CandidateValidationError, control.id);
        assert.equal(error.reason, control.reason, control.id);
        assert.equal(error.confinement.started, true, control.id);
        assert.equal(error.confinement.completed, true, control.id);
        assert.equal(error.confinement.diagnosticClean, true, control.id);
        assert.equal(error.confinement.reaped, true, control.id);
        return true;
      },
    );
  }
});
