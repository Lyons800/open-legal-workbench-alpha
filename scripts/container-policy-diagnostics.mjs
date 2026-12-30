/** Fixed kernel-policy categories only: never retain paths, commands or raw journal messages. */
export function policyDiagnostic(line) {
  if (!/\bapparmor="DENIED"/u.test(line) || !/\bprofile="legal-workbench-container-v1"/u.test(line))
    return undefined;
  const field = (key) => new RegExp(`\\b${key}="([^"]{0,200})"`, 'u').exec(line)?.[1];
  const operation = field('operation');
  if (
    ![
      'mount',
      'remount',
      'umount',
      'pivotroot',
      'capable',
      'ptrace',
      'signal',
      'open',
      'mknod',
      'file_perm',
      'userns_create',
      'exec',
    ].includes(operation)
  )
    return { operation: 'other-policy-denial' };
  const record = { operation };
  const filesystem = field('fstype');
  if (filesystem)
    record.filesystem = ['proc', 'tmpfs', 'devpts'].includes(filesystem) ? filesystem : 'other';
  const flags = field('flags');
  if (flags) {
    const known = new Set([
      'rw',
      'ro',
      'nosuid',
      'nodev',
      'noexec',
      'silent',
      'bind',
      'rbind',
      'remount',
      'move',
      'private',
      'rprivate',
      'slave',
      'rslave',
      'shared',
      'rshared',
      'rec',
      'noatime',
      'nodiratime',
      'relatime',
      'strictatime',
      'mand',
      'sync',
      'dirsync',
      'unbindable',
      'runbindable',
      'atime',
      'iversion',
      'lazytime',
    ]);
    record.flags = flags.split(',').every((flag) => known.has(flag.trim())) ? flags : 'other-flags';
  }
  const capability = field('capname');
  if (capability)
    record.capability = [
      'sys_admin',
      'setuid',
      'setgid',
      'mknod',
      'sys_chroot',
      'setpcap',
      'net_admin',
      'net_raw',
      'chown',
      'dac_override',
      'dac_read_search',
      'fowner',
      'kill',
      'sys_ptrace',
    ].includes(capability)
      ? capability
      : 'other-capability';
  for (const key of ['requested_mask', 'denied_mask']) {
    const value = field(key);
    if (value)
      record[key] = /^(?:[rwxklmacd]{1,12}|mount|remount|umount|pivotroot)$/u.test(value)
        ? value
        : 'other-mask';
  }
  return record;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const events = [];
  let pending = '',
    bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 1_048_576) break;
    pending += chunk.toString('utf8');
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) {
      const event = policyDiagnostic(line);
      if (event && events.length < 32) events.push(event);
    }
  }
  const last = policyDiagnostic(pending);
  if (last && events.length < 32) events.push(last);
  console.log(JSON.stringify({ kind: 'bounded-container-policy-diagnostics', events }));
}
