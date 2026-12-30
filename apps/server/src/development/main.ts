import { PreviewAccounts } from './accounts.js';
import { LocalThreads } from '../application/local-threads.js';
import { LocalThreadRepository } from '../infrastructure/postgres/local-thread-repository.js';
import { LocalQuestion } from '../application/local-question.js';
import { localInference, previewProcessor } from './local-inference.js';
import { previewPdfText } from './pdf-text.js';
import { startServer } from '../start-server.js';

// Only this entry point links the optional local sockets into the HTTP service.
startServer((reader, env, pool) => {
  const accounts =
    env.LEGAL_PREVIEW_CONTAINER === '1' ? { accounts: new PreviewAccounts(pool) } : {};
  const converter = env.LEGAL_PREVIEW_PDF_TEXT_SOCKET;
  const pdf =
    env.LEGAL_PREVIEW_CONTAINER === '1' && converter === '/run/pdf-text/convert.sock'
      ? { previewPdfText: previewPdfText(converter) }
      : {};
  const socket = env.LEGAL_SYNTHETIC_ANSWER_SOCKET;
  if (!socket?.startsWith('/')) return { ...accounts, ...pdf };
  const processor = previewProcessor(env.LEGAL_PREVIEW_PROVIDER);
  const localQuestion = new LocalQuestion(reader, localInference(socket, processor), processor);
  return {
    ...accounts,
    ...pdf,
    localQuestion,
    localThreads: new LocalThreads(new LocalThreadRepository(reader), localQuestion),
  };
});
