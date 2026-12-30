import { useEffect, useState } from 'react';
import { api, errorMessage } from './api.js';
import { AccountForm } from './Accounts.js';
import { Mark } from './icons.js';

export function SignIn({
  signingOut = false,
  signOutError,
  retrySignOut,
}: {
  signingOut?: boolean;
  signOutError?: string | null;
  retrySignOut?: () => void;
}) {
  const [accounts, setAccounts] = useState<'login' | 'setup'>();
  const [mode, setMode] = useState<'oidc' | 'local-development' | null>(null);
  const [error, setError] = useState<string | null>(() =>
    new URL(window.location.href).searchParams.has('signIn')
      ? 'Sign-in could not be completed. Start again, or ask your workspace administrator to check your access.'
      : null,
  );
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void api
      .authConfig(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setAccounts(result.accounts);
          setMode(result.mode);
        }
      })
      .catch((problem: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(problem));
      });
    return () => controller.abort();
  }, [retry]);
  async function signIn() {
    if (busy || signingOut) return;
    if (!mode) {
      setError(null);
      setRetry((value) => value + 1);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.login();
      const destination = new URL(result.redirectTo, window.location.origin);
      if (
        (destination.origin !== window.location.origin && destination.protocol !== 'https:') ||
        destination.username ||
        destination.password
      )
        throw new Error(
          'The sign-in destination is unavailable. Contact your workspace administrator.',
        );
      window.location.assign(destination.href);
    } catch (problem) {
      setError(errorMessage(problem));
      setBusy(false);
    }
  }
  return (
    <main className="sign-in-page">
      <a className="brand" href="/" aria-label="Open Legal Workbench home">
        <Mark />
        <span>
          Open Legal
          <br />
          <strong>Workbench</strong>
        </span>
      </a>
      {accounts && !signingOut && !signOutError ? (
        <AccountForm initial={accounts} />
      ) : (
        <section className="sign-in-content" aria-labelledby="sign-in-heading">
          <h1 id="sign-in-heading">Your work starts here.</h1>
          <p>
            Open your matters, read your sources, and keep the evidence behind your work together.
          </p>
          {signOutError && (
            <div className="error-notice" role="alert">
              <p>{signOutError}</p>
              <button className="button secondary" disabled={signingOut} onClick={retrySignOut}>
                Retry sign out
              </button>
            </div>
          )}
          {error && (
            <p className="error-notice" role="alert">
              {error}
            </p>
          )}
          <button
            className="button primary"
            disabled={busy || signingOut || Boolean(signOutError) || (!mode && !error)}
            onClick={() => {
              void signIn();
            }}
          >
            {signingOut
              ? 'Signing out…'
              : busy
                ? 'Opening sign-in…'
                : !mode
                  ? error
                    ? 'Try connecting again'
                    : 'Connecting…'
                  : mode === 'local-development'
                    ? 'Open local workspace'
                    : 'Sign in with your firm'}
          </button>
          <p className="sign-in-note">
            {mode === 'local-development'
              ? 'Local development workspace. Use synthetic documents.'
              : 'Access is managed by your workspace administrator.'}
          </p>
        </section>
      )}
    </main>
  );
}
