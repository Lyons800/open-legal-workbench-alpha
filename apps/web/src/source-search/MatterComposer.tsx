import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons.js';
import { Button } from '../ui/Button.js';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.js';

const prompts = [
  [
    'calendar',
    'Key dates',
    'Which dates and deadlines are specified, and what is due on each date?',
  ],
  ['tasks', 'Obligations', 'What is each party required to do under the agreement?'],
  ['file', 'Notice periods', 'What notice periods apply, and does any amendment change them?'],
  ['quote', 'Costs and limits', 'What fees, budgets and spending limits are specified?'],
  ['search', 'Changes', 'What changes to the original agreement are stated in the amendments?'],
] as const;

export function MatterComposer({
  question,
  change,
  submit,
  cloud,
  scope,
  stop,
  busy,
  answered,
  upload,
  count,
  sources,
  more,
  disabled,
}: {
  question: string;
  change: (value: string) => void;
  submit: (confirmed: boolean) => void;
  cloud: boolean;
  scope: string;
  stop: (() => void) | undefined;
  busy: boolean;
  answered: boolean;
  upload: ReactNode;
  count: number;
  sources: ReactNode;
  more: ReactNode;
  disabled: boolean;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const consent = useRef<HTMLDialogElement>(null);
  const [menu, setMenu] = useState(false);
  function insert(value: string) {
    setMenu(false);
    change(value);
    requestAnimationFrame(() => input.current?.focus());
  }
  return (
    <div className="matter-prompt">
      {!answered && <h2>{count ? 'Ask about this matter' : 'Add files to get started'}</h2>}
      <form
        className="question-box"
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || busy || !question.trim()) return;
          if (cloud) consent.current?.showModal();
          else submit(false);
        }}
      >
        <textarea
          ref={input}
          aria-label="Question"
          rows={answered ? 2 : 3}
          maxLength={800}
          placeholder={
            count
              ? answered
                ? 'Ask a follow-up about these files…'
                : 'Ask a question about your files…'
              : 'Upload a PDF, DOCX or TXT file below.'
          }
          value={question}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !e.repeat) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="question-tools">
          {upload}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost">
                <Icon name="folder" />
                {count} {count === 1 ? 'file' : 'files'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="prompt-sources" aria-label="Matter sources">
              {sources}
            </PopoverContent>
          </Popover>
          <Popover open={menu} onOpenChange={setMenu}>
            <PopoverTrigger asChild>
              <Button variant="ghost" disabled={busy}>
                <Icon name="library" />
                Prompts
              </Button>
            </PopoverTrigger>
            <PopoverContent className="prompt-menu" aria-label="Insert a prompt">
              {prompts.map(([icon, title, value]) => (
                <button key={title} type="button" onClick={() => insert(value)}>
                  <Icon name={icon} />
                  <span>
                    <strong>{title}</strong>
                    {value}
                  </span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
          {stop ? (
            <Button
              className="question-send"
              variant="primary"
              aria-label="Stop answering"
              title="Stop answering"
              onClick={stop}
            >
              <Icon name="stop" />
            </Button>
          ) : (
            <Button
              type="submit"
              className="question-send"
              aria-label="Ask assistant"
              title="Ask assistant"
              variant="primary"
              disabled={disabled || busy || !question.trim()}
            >
              <Icon name="arrow-up" />
            </Button>
          )}
        </div>
      </form>
      {cloud && (
        <dialog key={scope} ref={consent} className="matter-dialog" aria-label="Send to OpenAI?">
          <strong>Send to OpenAI?</strong>
          <p className="dialog-intro">
            GPT-5.4 mini will receive your question{answered ? ', the previous question' : ''} and
            up to 32 matching excerpts with file names and page numbers from{' '}
            {count === 1 ? 'this file' : 'these ' + count + ' files'}. Only use fictional data. API
            charges and OpenAI’s retention policies apply.
          </p>
          <div className="dialog-actions">
            <Button onClick={() => consent.current?.close()}>Cancel</Button>
            <Button
              variant="primary"
              disabled={disabled || busy || !question.trim()}
              onClick={() => {
                consent.current?.close();
                submit(true);
              }}
            >
              Send to OpenAI
            </Button>
          </div>
        </dialog>
      )}
      {!answered && !!count && (
        <div
          className="prompt-starters"
          style={{ visibility: question || busy ? 'hidden' : undefined }}
        >
          {prompts.slice(0, 3).map(([icon, title, value]) => (
            <button type="button" key={title} onClick={() => insert(value)}>
              <Icon name={icon} />
              {title}
            </button>
          ))}
        </div>
      )}
      <div className="prompt-note">
        <Popover>
          <PopoverTrigger asChild>
            <button type="button">
              Saved in this workspace · {cloud ? 'OpenAI · GPT-5.4 mini' : 'Local Qwen'} · Fictional
              files only <Icon name="info" />
            </button>
          </PopoverTrigger>
          <PopoverContent aria-label="About this assistant">
            Questions and evidence are saved to this development database.{' '}
            {cloud ? 'OpenAI receives' : 'The Qwen worker receives'}
            your question, the preceding question in this conversation, file labels and up to 32
            excerpts. It selects quotes. Check context, exceptions and amendments in the originals.
          </PopoverContent>
        </Popover>
        {more}
      </div>
    </div>
  );
}

export function CopyAnswer({ text }: { text: string }) {
  const [status, setStatus] = useState('Copy answer');
  return (
    <Button
      variant="ghost"
      size="compact"
      aria-live="polite"
      onClick={() => {
        void (async () => {
          try {
            await navigator.clipboard.writeText(text);
            setStatus('Copied');
          } catch {
            setStatus('Copy failed');
          }
        })();
      }}
      onBlur={() => setStatus('Copy answer')}
    >
      <Icon name={status === 'Copied' ? 'check' : 'copy'} />
      {status}
    </Button>
  );
}
