import type { ReactNode, SVGProps } from 'react';

type IconName =
  | 'copy'
  | 'assistant'
  | 'calendar'
  | 'stop'
  | 'more'
  | 'arrow-up'
  | 'logout'
  | 'plus'
  | 'file'
  | 'chevron'
  | 'arrow'
  | 'check'
  | 'close'
  | 'menu'
  | 'search'
  | 'quote'
  | 'upload'
  | 'retry'
  | 'tasks'
  | 'library'
  | 'info'
  | 'folder';
const paths: Record<IconName, ReactNode> = {
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="9" rx="1.5" />
      <path d="M3 11H2.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1H9a1 1 0 0 1 1 1v.5" />
    </>
  ),
  assistant: (
    <path d="M6.5 3.5Q7 8.5 12 9Q7 9.5 6.5 14.5Q6 9.5 1 9Q6 8.5 6.5 3.5ZM12 1V5M10 3H14" />
  ),
  calendar: (
    <>
      <rect x="2" y="3" width="12" height="11" rx="2" />
      <path d="M2 7h12M5 1.5v3M11 1.5v3" />
    </>
  ),
  stop: <rect x="3.5" y="3.5" width="9" height="9" rx="1" fill="currentColor" />,
  more: (
    <>
      <circle cx="3" cy="8" r=".8" />
      <circle cx="8" cy="8" r=".8" />
      <circle cx="13" cy="8" r=".8" />
    </>
  ),
  'arrow-up': <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />,
  logout: <path d="M6 2H3v12h3M7 8h7m-3-3 3 3-3 3" />,
  info: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7v4M8 4.5v.1" />
    </>
  ),
  library: (
    <path d="M2 3h3v10H2ZM7 3h3v10H7ZM12 3l2-1 3 10-2 1Z" transform="translate(-.5 .5) scale(.9)" />
  ),
  tasks: (
    <>
      <path d="m2 4 1 1 2-2M7 4h7M2 8h3M7 8h7M2 12h3M7 12h7" />
    </>
  ),
  plus: <path d="M8 3v10M3 8h10" />,
  file: (
    <>
      <path d="M9 2H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6Z" />
      <path d="M9 2v4h4M5.5 9h5M5.5 11.5H9" />
    </>
  ),
  chevron: <path d="m6 4 4 4-4 4" />,
  arrow: <path d="M12 8H3m4-4L3 8l4 4" />,
  check: <path d="m3 8 3 3 7-7" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  menu: <path d="M2 4h12M2 8h12M2 12h12" />,
  search: (
    <>
      <circle cx="6.5" cy="6.5" r="4" />
      <path d="m10 10 3.5 3.5" />
    </>
  ),
  quote: (
    <>
      <path d="M3 8h3v4H2V8c0-3 1.5-4 4-4M11 8h3v4h-4V8c0-3 1.5-4 4-4" />
    </>
  ),
  upload: <path d="M8 11V2M4.5 5.5 8 2l3.5 3.5M2 10v3a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3" />,
  retry: (
    <>
      <path d="M13 7a5 5 0 1 0-1 4M13 3v4H9" />
    </>
  ),
  folder: <path d="M2 4a1 1 0 0 1 1-1h3l2 2h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z" />,
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}

export function Mark() {
  return (
    <svg
      className="brand-mark"
      width="26"
      height="28"
      viewBox="0 0 26 28"
      fill="none"
      aria-hidden="true"
    >
      <path d="M3 5h8v18H3V5Zm12 0h8v18h-8V5Z" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M7 10h4M15 10h4M7 14h4M15 14h4M11 23l2 2 2-2"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}
