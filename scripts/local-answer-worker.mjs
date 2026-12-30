// One synthetic development workspace only. No passthrough to the provider API.
import { createServer } from 'node:http';
import { lstat, unlink } from 'node:fs/promises';
import { connect } from 'node:net';
import { isAbsolute } from 'node:path';
import { answerProvider } from './local-answer-worker-providers.mjs';

const socket = process.argv[2];
if (!socket || !isAbsolute(socket)) throw new Error('Pass a private socket path');
process.umask(0o077);
const provider = await answerProvider(process.env);
let busy = false;
const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== provider.path || busy) {
    res.writeHead(503).end();
    return;
  }
  busy = true;
  const lifetime = new globalThis.AbortController();
  res.on('close', () => lifetime.abort());
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) {
      body += part;
      if (body.length > 48000) throw new Error();
    }
    const { question, passages } = JSON.parse(body);
    if (
      typeof question !== 'string' ||
      question.length > 12000 ||
      !Array.isArray(passages) ||
      !passages.length ||
      passages.length > 32 ||
      !passages.every((p) => typeof p === 'string')
    )
      throw new Error();
    const prompt = JSON.stringify({
      question,
      evidence: passages.map((text, i) => ({ id: i + 1, text })),
    });
    const signal = globalThis.AbortSignal.any([
      lifetime.signal,
      globalThis.AbortSignal.timeout(85000),
    ]);
    const selected = await provider.select(prompt, passages.length, signal);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(selected));
  } catch {
    res.writeHead(503).end();
  } finally {
    busy = false;
  }
});

// Recover our abandoned socket after a container restart. Never replace a live listener or file.
const previous = await lstat(socket).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});
if (previous) {
  if (!previous.isSocket() || previous.uid !== process.getuid())
    throw new Error('Unexpected socket owner or type');
  await new Promise((resolve, reject) => {
    const probe = connect(socket, () => {
      probe.destroy();
      reject(new Error('Answer worker is already running'));
    });
    probe.once('error', (error) => (error.code === 'ECONNREFUSED' ? resolve() : reject(error)));
  });
  await unlink(socket);
}
server.listen(socket);
