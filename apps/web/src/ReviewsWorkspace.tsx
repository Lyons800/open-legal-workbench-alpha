import { Activity, useLayoutEffect, useState } from 'react';
import type { Matter } from './api.js';
import { ReviewWorkspace } from './ReviewWorkspace.js';
import { ReviewTablesWorkspace } from './ReviewTablesWorkspace.js';
import type { NavigateWorkspace } from './WorkspaceLink.js';
import { matterLocation } from './workspace-location.js';
import './tables/tables.css';

type Props = {
  identityKey: string;
  principalId: string;
  matter: Matter;
  requestedReviewId: string | null;
  requestedTableId: string | null;
  selectReview: (id: string | null) => void;
  navigate: NavigateWorkspace;
  onBlockingChange: (blocked: boolean) => void;
};
export function ReviewsWorkspace(props: Props) {
  const [mode, setMode] = useState<'cases' | 'tables' | 'criteria'>(
    props.requestedTableId ? 'tables' : 'cases',
  );
  const [blocked, setBlocked] = useState(false);
  useLayoutEffect(() => {
    if (props.requestedTableId) setMode('tables');
    else if (props.requestedReviewId) setMode('cases');
  }, [props.requestedTableId, props.requestedReviewId]);
  return (
    <>
      <nav className="review-modes" aria-label="Review workspaces">
        {(['cases', 'tables', 'criteria'] as const).map((value) => (
          <button
            type="button"
            key={value}
            className={mode === value ? 'is-current' : ''}
            aria-current={mode === value ? 'page' : undefined}
            disabled={blocked}
            onClick={() => {
              if (blocked) return;
              setMode(value);
              props.navigate(matterLocation(props.matter.id, 'reviews'));
            }}
          >
            {value === 'cases'
              ? 'Review cases'
              : value === 'tables'
                ? 'Review tables'
                : 'Criteria library'}
          </button>
        ))}
      </nav>
      <Activity mode={mode === 'cases' ? 'visible' : 'hidden'}>
        <ReviewWorkspace {...props} />
      </Activity>
      <Activity mode={mode !== 'cases' ? 'visible' : 'hidden'}>
        <ReviewTablesWorkspace
          {...props}
          mode={mode === 'criteria' ? 'criteria' : 'tables'}
          onBlockingChange={(value) => {
            setBlocked(value);
            props.onBlockingChange(value);
          }}
          showCriteria={() => {
            if (!blocked) setMode('criteria');
          }}
          showTables={() => {
            if (!blocked) setMode('tables');
          }}
        />
      </Activity>
    </>
  );
}
