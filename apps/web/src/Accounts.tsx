import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from './api.js';
import './accounts.css';

export function sessionChannel() {
  try {
    return new BroadcastChannel('workbench-session');
  } catch {
    return undefined;
  }
}
export function notifySessionChanged() {
  const channel = sessionChannel();
  channel?.postMessage('changed');
  channel?.close();
}
const flows = {
  setup: [
    'Set up your firm',
    'Create the administrator account for this installation. You’ll keep any existing local matters.',
    'Create firm',
  ],
  login: [
    'Sign in to your firm',
    'Use the email address you registered on this installation.',
    'Sign in',
  ],
  join: [
    'Join your firm',
    'Use the email address and one-time code from your administrator.',
    'Accept invitation',
  ],
  reset: [
    'Reset your password',
    'Ask the person managing this installation for a recovery code. It expires in 15 minutes.',
    'Reset password',
  ],
};

export function AccountForm({ initial }: { initial: 'login' | 'setup' }) {
  const [action, setAction] = useState<keyof typeof flows>(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [title, description, submit] = flows[action];
  const registering = action === 'setup' || action === 'join';
  function switchTo(next: keyof typeof flows) {
    setError('');
    setAction(next);
  }
  async function send(form: HTMLFormElement) {
    if (busy) return;
    const fields = Object.fromEntries(new FormData(form));
    if (action !== 'login' && fields.password !== fields.confirm) {
      setError('The passwords don’t match.');
      return;
    }
    delete fields.confirm;
    setBusy(true);
    setError('');
    try {
      await api.authenticate(action, fields);
      notifySessionChanged();
      window.location.replace('/');
    } catch (problem) {
      setError(errorMessage(problem));
      setBusy(false);
    }
  }
  return (
    <section className="sign-in-content account-access" aria-labelledby="account-title">
      <h1 id="account-title">{title}</h1>
      <p>{description}</p>
      {action === 'setup' && (
        <div className="account-help">
          Run this in your project folder for a 15-minute setup code.
          <code>docker compose run --rm setup code</code>
        </div>
      )}
      <form
        className="account-form"
        method="post"
        key={action}
        onSubmit={(event) => {
          event.preventDefault();
          void send(event.currentTarget);
        }}
      >
        {action === 'setup' && (
          <label>
            Firm name
            <input name="firm" required maxLength={120} autoComplete="organization" />
          </label>
        )}
        {registering && (
          <label>
            Your name
            <input name="name" required maxLength={120} autoComplete="name" />
          </label>
        )}
        <label>
          Email address
          <input name="email" type="email" autoComplete="username" required maxLength={254} />
        </label>
        {action !== 'login' && (
          <label>
            {action === 'join' ? 'Invitation' : action === 'setup' ? 'Setup' : 'Recovery'} code
            <input
              name="code"
              autoComplete="one-time-code"
              spellCheck={false}
              required
              maxLength={64}
            />
          </label>
        )}
        <label>
          {action === 'reset' ? 'New password' : 'Password'}
          <input
            name="password"
            type="password"
            minLength={15}
            maxLength={128}
            required
            autoComplete={action === 'login' ? 'current-password' : 'new-password'}
          />
          {action !== 'login' && (
            <small>Use at least 15 characters. A passphrase works well.</small>
          )}
        </label>
        {action !== 'login' && (
          <label>
            Confirm password
            <input
              name="confirm"
              type="password"
              required
              autoComplete="new-password"
              maxLength={128}
            />
          </label>
        )}
        {error && (
          <div role="alert" className="error-notice">
            {error}
          </div>
        )}
        <button className="button primary" disabled={busy}>
          {busy ? 'Please wait…' : submit}
        </button>
      </form>
      {action !== 'setup' && (
        <div className="account-switch">
          {action === 'login' ? (
            <>
              <button disabled={busy} onClick={() => switchTo('join')}>
                Use an invitation
              </button>
              <button disabled={busy} onClick={() => switchTo('reset')}>
                Forgot password?
              </button>
            </>
          ) : (
            <button disabled={busy} onClick={() => switchTo('login')}>
              Back to sign in
            </button>
          )}
        </div>
      )}
      <p className="sign-in-note">Local alpha · Use fictional documents only</p>
    </section>
  );
}

type Team = Awaited<ReturnType<typeof api.team>>;
type Invitation = Extract<Awaited<ReturnType<typeof api.invite>>, { code: string }>;

export function TeamSettings({ firm }: { firm: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="account-manage" onClick={() => setOpen(true)}>
        Manage team
      </button>
      {open && <TeamDialog firm={firm} close={() => setOpen(false)} />}
    </>
  );
}

function TeamDialog({ firm, close }: { firm: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [team, setTeam] = useState<Team>();
  const [invitation, setInvitation] = useState<Invitation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const modal = dialog.current!;
    modal.showModal();
    void api
      .team(controller.signal)
      .then(setTeam)
      .catch((problem: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(problem));
      });
    return () => {
      controller.abort();
      modal.close();
    };
  }, []);
  async function update(email: string, revoke = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const result = await api.invite(email, revoke);
      setInvitation('code' in result ? result : undefined);
      setTeam(await api.team());
      dialog.current?.querySelector('form')?.reset();
    } catch (problem) {
      setError(errorMessage(problem));
    } finally {
      setBusy(false);
    }
  }
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setError('Select the code and copy it manually.');
    }
  }
  return (
    <dialog className="team-dialog" ref={dialog} aria-labelledby="team-title" onCancel={close}>
      <header>
        <div>
          <span>{firm}</span>
          <h2 id="team-title">Manage team</h2>
        </div>
        <button className="button secondary" onClick={close}>
          Done
        </button>
      </header>
      <p>
        Members can create matters and use the configured assistant, which may incur charges.
        Existing matters stay restricted. Only pending invitations can be revoked here.
      </p>
      <form
        className="account-form"
        method="post"
        onSubmit={(event) => {
          event.preventDefault();
          const email = new FormData(event.currentTarget).get('email');
          if (typeof email === 'string') void update(email);
        }}
      >
        <label>
          Email address
          <input type="email" name="email" maxLength={254} required autoComplete="off" />
        </label>
        <button className="button primary" disabled={busy || !team}>
          Create invitation
        </button>
      </form>
      {error && (
        <div role="alert" className="error-notice">
          {error}
        </div>
      )}
      {invitation && (
        <div className="account-help" role="status">
          Share this code privately with <strong>{invitation.email}</strong>. No email was sent. The
          code works once for 48 hours and won’t be shown again.
          <code>{invitation.code}</code>
          <button
            className="button secondary"
            onClick={() => {
              void copy(invitation.code);
            }}
          >
            {copied ? 'Copied' : 'Copy code'}
          </button>
        </div>
      )}
      {!team && !error && <p>Loading team…</p>}
      {team && team.invitations.length > 0 && (
        <>
          <h3>Pending invitations</h3>
          {team.invitations.map((item) => (
            <div key={item.email} className="team-row">
              <div>
                {item.email}
                <small>Expires {new Date(item.expiresAt).toLocaleString()}</small>
              </div>
              <button
                disabled={busy}
                className="button secondary"
                onClick={() => {
                  void update(item.email);
                }}
              >
                Replace code
              </button>
              <button
                disabled={busy}
                className="button secondary"
                onClick={() => {
                  void update(item.email, true);
                }}
              >
                Revoke
              </button>
            </div>
          ))}
        </>
      )}
      {team && (
        <>
          <h3>Members</h3>
          {team.members.map((item) => (
            <div key={item.email} className="team-row">
              <div>
                <strong>{item.name}</strong>
                <small>{item.email}</small>
              </div>
              <span>{item.admin ? 'Administrator' : 'Member'}</span>
            </div>
          ))}
        </>
      )}
    </dialog>
  );
}
