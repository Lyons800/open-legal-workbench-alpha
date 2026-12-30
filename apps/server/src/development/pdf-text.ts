import { request } from 'node:http';
import { ApplicationError } from '../application/workbench.js';

const unavailable = () =>
  new ApplicationError('CONVERTER_UNAVAILABLE', 503, 'PDF conversion is unavailable.');

// This preview utility returns text only. It has no authority over a matter or its documents.
export function previewPdfText(socketPath: string) {
  return (pdf: Buffer) =>
    new Promise<string>((resolve, reject) => {
      const req = request(
        {
          socketPath,
          path: '/convert',
          method: 'POST',
          agent: false,
          signal: AbortSignal.timeout(8_000),
          headers: { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length },
        },
        (res) => {
          if (
            res.statusCode !== 200 ||
            res.headers['content-type'] !== 'text/plain; charset=utf-8'
          ) {
            res.destroy();
            reject(
              res.statusCode === 422
                ? new ApplicationError(
                    'CONVERSION_REFUSED',
                    422,
                    'This PDF could not be converted.',
                  )
                : unavailable(),
            );
            return;
          }
          let length = 0;
          const chunks: Buffer[] = [];
          res.on('error', () => reject(unavailable()));
          res.on('data', (part: Buffer) => {
            length += part.length;
            if (length > 2_097_152) res.destroy(unavailable());
            else chunks.push(part);
          });
          res.on('end', () => {
            try {
              const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
              if (!text.trim() || /[\u0000-\u0008\u000B\u000E-\u001F\u007F-\u009F]/u.test(text))
                throw unavailable();
              resolve(text);
            } catch {
              reject(unavailable());
            }
          });
        },
      );
      req.on('error', () => reject(unavailable()));
      req.end(pdf);
    });
}
