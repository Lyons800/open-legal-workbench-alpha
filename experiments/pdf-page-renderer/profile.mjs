// Candidate proof bounds; not product admission or hard total process-memory limits.
import { PROFILE } from '../../apps/web/src/source-search/pdf-renderer-profile.mjs';
export { PROFILE };

function ownedOrigin(origin) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    url.protocol !== 'http:' ||
    !url.port ||
    !['127.0.0.1', 'localhost'].includes(url.hostname)
  )
    throw new Error('Invalid owned proof origin');
  return origin;
}
export function parentCsp(origin, realmOrigin) {
  const base = ownedOrigin(origin),
    realm = ownedOrigin(realmOrigin);
  if (new URL(base).hostname === new URL(realm).hostname)
    throw new Error('Distinct renderer host required');
  return `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src ${base}/fixtures/; frame-src ${realm}; worker-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`;
}
export function realmCsp(origin, parentOrigin, validateOrigin = ownedOrigin) {
  const base = validateOrigin(origin),
    parent = validateOrigin(parentOrigin);
  return `default-src 'none'; script-src 'self'; style-src 'self'; font-src ${base}/pdfjs/; img-src 'self' data:; connect-src ${base}/pdfjs/; worker-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; frame-ancestors ${parent}; form-action 'none'`;
}
export function workerCsp(origin, blockWasm = false, validateOrigin = ownedOrigin) {
  const base = validateOrigin(origin);
  return `default-src 'none'; script-src 'self'${blockWasm ? '' : " 'wasm-unsafe-eval'"}; connect-src ${base}/pdfjs/; font-src ${base}/pdfjs/; object-src 'none'`;
}
