import { useId } from 'react';
import type { SourceSpan } from '@open-legal-workbench/contracts';
import { Button } from '../../ui/Button.js';
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/Popover.js';
import { Icon } from '../../icons.js';
export function ConversationCitation({
  span,
  filename,
  show,
}: {
  span: SourceSpan;
  filename: string;
  show: (trigger: HTMLButtonElement) => void;
}) {
  const filenameId = useId();
  return (
    <div className="conversation-citation">
      <Button
        variant="ghost"
        size="compact"
        className="conversation-source-link"
        aria-label="Show in source"
        aria-describedby={filenameId}
        title={filename}
        onClick={(event) => show(event.currentTarget)}
      >
        <Icon name="file" />
        <span id={filenameId}>{filename}</span>
      </Button>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="compact" aria-label="View quotation" title="View quotation">
            <Icon name="quote" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="conversation-quotation" aria-label="Source quotation">
          <strong>{filename}</strong>
          <blockquote>{span.quote}</blockquote>
          <p>Exact extraction quotation. Inspect the source to check its context.</p>
        </PopoverContent>
      </Popover>
    </div>
  );
}
