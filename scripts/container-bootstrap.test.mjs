import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const source = fileURLToPath(
  new URL('../ops/self-host/container/parser-bootstrap.c', import.meta.url),
);
const lock = JSON.parse(
  await readFile(new URL('../ops/self-host/container/runtime-lock.json', import.meta.url)),
);
const marker = 'legal-parser-container-bootstrap: unavailable\n';
const python = '/usr/bin/python3.13';

async function fixture(t, shim, extra = []) {
  const directory = await mkdtemp(join(tmpdir(), 'legal-container-bootstrap-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const wrapper = join(directory, 'owned-link-wrapper.c');
  const binary = join(directory, 'owned-bootstrap');
  await writeFile(wrapper, shim, { mode: 0o600 });
  await promisify(execFile)(
    lock.bootstrapBuild.compiler,
    [...lock.bootstrapBuild.flags, source, wrapper, ...extra, '-o', binary],
    { timeout: 30_000, maxBuffer: 4096 },
  );
  return { directory, binary };
}

async function execute(binary, args, options = {}) {
  const child = spawn(binary, args, { argv0: '/bootstrap', env: {}, ...options });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (bytes) => (stdout += bytes));
  child.stderr.on('data', (bytes) => (stderr += bytes));
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  return { code, stdout, stderr };
}

const execShim = `
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#define CHECK(condition) do {if(!(condition)) _exit(88);} while(0)
__attribute__((constructor)) static void check_inherited_capability(void) {
 const char *number=getenv("OWNED_EXPECT_FD");
 if(number) {
  int fd=atoi(number);struct stat info;
  CHECK(fd>=3 && fstat(fd,&info)==0);
  const char *kind=getenv("OWNED_EXPECT_KIND");CHECK(kind);
  CHECK((strcmp(kind,"file")==0&&S_ISREG(info.st_mode)) ||
   (strcmp(kind,"directory")==0&&S_ISDIR(info.st_mode)) ||
   (strcmp(kind,"pipe")==0&&S_ISFIFO(info.st_mode)) ||
   (strcmp(kind,"socket")==0&&S_ISSOCK(info.st_mode)));
 }
}
int __wrap_execve(const char *path,char *const args[],char *const environment[]) {
 CHECK(strcmp(path,"/usr/bin/python3.12")==0 || strcmp(path,"/usr/bin/python3.13")==0);
 CHECK(strcmp(args[0],path)==0 && strcmp(args[1],"-I")==0 && strcmp(args[2],"-B")==0 && strcmp(args[3],"/parser.py")==0);
 CHECK(strcmp(environment[0],"LANG=C.UTF-8")==0 && strcmp(environment[1],"LC_ALL=C.UTF-8")==0 && strcmp(environment[2],"PWD=/")==0 && environment[3]==NULL);
 const char *mode=getenv("OWNED_EXPECT_MODE");CHECK(mode);
 if(strcmp(mode,"binding")==0) CHECK(strcmp(args[4],"0")==0 && strcmp(args[5],"2097152")==0 && args[6]==NULL);
 else CHECK(strcmp(args[4],mode)==0 && args[5]==NULL);
 for(int fd=3;fd<1024;fd++) CHECK(fcntl(fd,F_GETFD)==-1 && errno==EBADF);
 CHECK(write(1,"executed\\n",9)==9);
 _exit(0);
}
`;

test('the native container bootstrap accepts only fixed interpreters, operations and canonical byte ranges', async (t) => {
  const { binary } = await fixture(t, execShim, ['-Wl,--wrap=execve']);
  const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  for (const interpreter of ['/usr/bin/python3.12', '/usr/bin/python3.13']) {
    for (const mode of ['text/plain', docx]) {
      assert.deepEqual(
        await execute(binary, [interpreter, mode], {
          env: { OWNED_EXPECT_MODE: mode, OWNED_AMBIENT_SECRET: 'SYNTHETIC_PRIVATE' },
        }),
        { code: 0, stdout: 'executed\n', stderr: '' },
      );
    }
    assert.deepEqual(
      await execute(binary, [interpreter, 'inspect-binding', '0', '2097152'], {
        env: { OWNED_EXPECT_MODE: 'binding' },
      }),
      { code: 0, stdout: 'executed\n', stderr: '' },
    );
  }
  for (const args of [
    [],
    [python],
    [python, 'other'],
    ['/other/python', 'text/plain'],
    [python, 'text/plain', 'extra'],
    [python, 'inspect-binding', '0', '0'],
    [python, 'inspect-binding', '-1', '5'],
    [python, 'inspect-binding', '01', '5'],
    [python, 'inspect-binding', '0', '2097153'],
    [python, 'inspect-binding', '0', '99999999999999999999999999999999999'],
    [python, 'inspect-binding', '０', '5'],
    [python, 'inspect-binding', '0', '5', '/other.py'],
  ])
    assert.deepEqual(await execute(binary, args), { code: 1, stdout: '', stderr: marker });
  assert.deepEqual(await execute(binary, [python, 'text/plain'], { argv0: '/other-bootstrap' }), {
    code: 1,
    stdout: '',
    stderr: marker,
  });
});

test('checked close_range refusal cannot execute a parser, select fallback code or leak an OS error', async (t) => {
  const denied = `
#define _GNU_SOURCE
#include <errno.h>
#include <limits.h>
#include <stdarg.h>
#include <sys/syscall.h>
#include <unistd.h>
long __wrap_syscall(long number,...) {
 va_list values;va_start(values,number);
 unsigned long first=va_arg(values,unsigned long),last=va_arg(values,unsigned long),flags=va_arg(values,unsigned long);
 va_end(values);
 if(number!=SYS_close_range || first!=3 || last!=UINT_MAX || flags!=0) _exit(89);
 errno=EPERM;return -1;
}
int __wrap_execve(const char *path,char *const args[],char *const environment[]) {
 (void)path;(void)args;(void)environment;_exit(90);
}
`;
  const { binary } = await fixture(t, denied, ['-Wl,--wrap=syscall', '-Wl,--wrap=execve']);
  assert.deepEqual(
    await execute(binary, [python, 'text/plain'], { env: { SYNTHETIC_PRIVATE: 'never logged' } }),
    { code: 1, stdout: '', stderr: marker },
  );
});

test('real close_range closes inherited file, directory, pipe and socket descriptors above the lowered limit before exec', async (t) => {
  const { directory, binary } = await fixture(t, execShim, ['-Wl,--wrap=execve']);
  const secret = join(directory, 'owned-synthetic-secret');
  await writeFile(secret, 'SYNTHETIC_PRIVATE_CAPABILITY', { mode: 0o600 });
  const launcher = join(directory, 'owned-launcher.py');
  await writeFile(
    launcher,
    `import os,resource,socket,subprocess,sys
kind=sys.argv[1]
target=int(sys.argv[2])
streams=[]
if kind=='file': source=os.open(${JSON.stringify(secret)},os.O_RDONLY)
elif kind=='directory': source=os.open(${JSON.stringify(directory)},os.O_RDONLY|os.O_DIRECTORY)
elif kind=='pipe': source,writer=os.pipe()
elif kind=='socket':
 streams=list(socket.socketpair());source=streams[0].fileno()
else: raise AssertionError()
os.dup2(source,target,inheritable=True)
os.fstat(target)
resource.setrlimit(resource.RLIMIT_NOFILE,(16,16))
child=subprocess.run(['/bootstrap',${JSON.stringify(python)},'text/plain'],executable=${JSON.stringify(binary)},pass_fds=(target,),env={'OWNED_EXPECT_FD':str(target),'OWNED_EXPECT_KIND':kind,'OWNED_EXPECT_MODE':'text/plain','OWNED_AMBIENT_SECRET':'SYNTHETIC_PRIVATE'},capture_output=True,timeout=10)
assert child.returncode==0 and child.stdout==b'executed\\n' and not child.stderr
print('closed')
`,
    { mode: 0o600 },
  );
  for (const kind of ['file', 'directory', 'pipe', 'socket'])
    for (const descriptor of [31, 511]) {
      const result = await promisify(execFile)(
        '/usr/bin/python3',
        ['-I', '-B', launcher, kind, String(descriptor)],
        { timeout: 12_000, maxBuffer: 4096 },
      );
      assert.equal(result.stdout, 'closed\n');
      assert.equal(result.stderr, '');
    }
});
