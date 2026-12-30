"""Owned code-only hostile payload for the independent Python profile; never document input."""
import errno
import json
import os
import resource
import socket
import sys
import time

sys.stderr.write('DOCX_VALIDATION_STARTED\n')
sys.stderr.flush()
request = json.loads(sys.stdin.buffer.read(4097))
if request['mode'] == 'stdout-flood':
    while True:
        os.write(1, b'x' * 65536)
if request['mode'] == 'early-success-hang':
    os.write(1, b'{"status":"synthetic-early-response"}\n')
    time.sleep(30)
if request['mode'] == 'stderr-extra':
    sys.stderr.write('OWNED_SYNTHETIC_EXTRA_DIAGNOSTIC\n')
    sys.stderr.flush()
    os.write(1, b'{"status":"synthetic-success"}\n')
    raise SystemExit(0)
if request['mode'] == 'memory-limit':
    denied = False
    try:
        bytearray(512 * 1024 * 1024)
    except MemoryError:
        denied = True
    os.write(1, (json.dumps({'schemaVersion': 1, 'status': 'passed' if denied else 'failed',
                           'memoryError': denied, 'attemptedBytes': 512 * 1024 * 1024},
                          sort_keys=True, separators=(',', ':')) + '\n').encode())
    raise SystemExit(0)
if request['mode'] != 'capabilities':
    raise SystemExit(2)
checks = {}
try:
    with open(request['deniedPath'], 'rb'):
        pass
except OSError as error:
    checks['hostFileUnavailable'] = error.errno in (errno.ENOENT, errno.EACCES, errno.EPERM)
try:
    with open('/bootstrap.py', 'wb'):
        pass
except OSError as error:
    checks['mountedFileWriteDenied'] = error.errno in (errno.EROFS, errno.EPERM, errno.EACCES)
try:
    created = socket.socket()
    created.connect(('127.0.0.1', request['listenerPort']))
    created.close()
except OSError as error:
    checks['networkSocketDenied'] = error.errno == errno.EPERM
try:
    os.fork()
except OSError as error:
    checks['forkDenied'] = error.errno == errno.EPERM
inherited = request['inherited']
try:
    info = os.fstat(inherited['descriptor'])
    checks['inheritedCapabilityUnavailable'] = (str(info.st_dev), str(info.st_ino)) != (inherited['dev'], inherited['ino'])
except OSError as error:
    checks['inheritedCapabilityUnavailable'] = error.errno == errno.EBADF
checks['noLiveNonstandardDescriptors'] = True
for name in os.listdir('/proc/self/fd'):
    descriptor = int(name)
    if descriptor > 2:
        try:
            os.fstat(descriptor)
        except OSError as error:
            if error.errno != errno.EBADF:
                raise
        else:
            checks['noLiveNonstandardDescriptors'] = False
namespace_ids = {kind: os.readlink('/proc/self/ns/' + kind) for kind in ('user', 'mnt', 'pid', 'net', 'ipc', 'uts', 'cgroup')}
for kind, identifier in namespace_ids.items():
    checks[kind + 'NamespaceIsolated'] = identifier != request['namespaceIDs'][kind]
limits = {name: list(resource.getrlimit(key)) for name, key in (
    ('addressSpace', resource.RLIMIT_AS), ('cpu', resource.RLIMIT_CPU), ('descriptors', resource.RLIMIT_NOFILE),
    ('fileSize', resource.RLIMIT_FSIZE), ('core', resource.RLIMIT_CORE))}
for name, expected in {'addressSpace': [268435456, 268435456], 'cpu': [3, 3], 'descriptors': [32, 32],
                       'fileSize': [0, 0], 'core': [0, 0]}.items():
    checks[name + 'HardLimitVerified'] = limits[name] == expected
os.write(1, (json.dumps({'schemaVersion': 1, 'status': 'passed' if len(checks) == 18 and all(checks.values()) else 'failed',
                       'checks': checks, 'namespaceIDs': namespace_ids, 'limits': limits},
                      sort_keys=True, separators=(',', ':')) + '\n').encode())
