import { request } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A bounded loopback readiness probe, not worker freshness or whole-installation health. */
export async function checkReadiness(port = process.env.LEGAL_PORT ?? '4310') {
  if (!/^[1-9][0-9]{0,4}$/u.test(port) || Number(port) > 65535) return false;
  return new Promise((resolveReady) => {
    const finish = (ready) => {
      clearTimeout(deadline);
      resolveReady(ready);
    };
    const probe = request(
      { hostname: '127.0.0.1', port: Number(port), path: '/readyz', method: 'GET' },
      (response) => {
        let bytes = 0;
        response.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes > 1024) probe.destroy();
        });
        response.on('end', () => finish(response.statusCode === 200 && bytes <= 1024));
        response.on('error', () => finish(false));
      },
    );
    const deadline = setTimeout(() => probe.destroy(), 2000);
    probe.on('error', () => finish(false));
    probe.end();
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = process.argv.length === 2 && (await checkReadiness()) ? 0 : 1;
}
