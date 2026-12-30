import { request } from 'node:http';
import { OPENAI_PREVIEW, QWEN_PREVIEW } from '@open-legal-workbench/contracts';
import type { LocalInference, LocalInput } from '../application/local-question.js';

// The preview connects only to a private socket. No provider credentials or model URL in the API.
export function previewProcessor(provider: string | undefined) {
  if (provider === undefined || provider === 'ollama') return QWEN_PREVIEW;
  if (provider === 'openai') return OPENAI_PREVIEW;
  throw new Error('Unsupported preview provider.');
}

export function localInference(
  socketPath: string,
  processor: LocalInput['processor'],
): LocalInference {
  return (question, passages, signal) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          path: processor === QWEN_PREVIEW ? '/answer' : '/answer/' + processor,
          method: 'POST',
          agent: false,
          signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
          headers: { 'Content-Type': 'application/json' },
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('error', reject);
          res.on('data', (part: string) => {
            body += part;
            if (body.length > 16384) res.destroy(new Error('Invalid local response'));
          });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) throw new Error('Local inference failed');
              resolve(JSON.parse(body));
            } catch (error) {
              reject(error instanceof Error ? error : new Error('Invalid local response'));
            }
          });
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ question, passages }));
    });
}
