import { useEffect, useState } from 'react';
import { readApiKeyState, type ApiKeyState, type WebKeyState } from '../lib/setup';
import './SetupPage.css';

const WEB_KEY_STATUS: Record<WebKeyState, string> = {
  set: 'Set',
  missing: 'Missing',
  secret: 'This is the secret key. Replace it with the one starting pk_.',
  invalid: 'Not a Clerk publishable key. Copy it again; it starts with pk_.',
};

const API_KEY_STATUS: Record<ApiKeyState, string> = {
  set: 'Set',
  missing: 'Missing',
  unreachable: 'Could not check. The API is not answering.',
};

interface Props {
  webKey: WebKeyState;
  /** The API has a key, but it does not accept sessions from this Clerk application. */
  sessionRejected?: boolean;
}

/**
 * Shown in place of the app while sign-in cannot work. It has to render without
 * Clerk, and names settings only, never their values: anyone can open it.
 */
export function SetupPage({ webKey, sessionRejected = false }: Props) {
  const [apiKey, setApiKey] = useState<ApiKeyState | null>(null);

  useEffect(() => {
    let current = true;
    void readApiKeyState().then((state) => {
      if (current) setApiKey(state);
    });
    return () => {
      current = false;
    };
  }, []);

  return (
    <main className="setup-page">
      <div className="setup-card">
        <h1>{sessionRejected ? 'Sign-in could not be verified' : 'Set up sign-in'}</h1>
        <p>
          {sessionRejected
            ? 'You are signed in, but the API does not accept your session. Usually the secret key is wrong, or the two keys come from different Clerk applications. Copy both again from the same one.'
            : 'DaleelEx uses Clerk to sign people in, and needs two keys from it before anything can load.'}
        </p>

        <dl className="setup-status">
          <div>
            <dt>
              <code>VITE_CLERK_PUBLISHABLE_KEY</code> <span>in apps/web/.env</span>
            </dt>
            <dd className={webKey === 'set' ? 'ok' : 'problem'}>{WEB_KEY_STATUS[webKey]}</dd>
          </div>
          <div>
            <dt>
              <code>CLERK_SECRET_KEY</code> <span>in apps/api/.env</span>
            </dt>
            <dd className={apiKey === 'set' ? 'ok' : apiKey ? 'problem' : undefined} role="status">
              {apiKey ? API_KEY_STATUS[apiKey] : 'Checking…'}
            </dd>
          </div>
        </dl>

        <ol>
          <li>
            Open the{' '}
            <a href="https://dashboard.clerk.com" target="_blank" rel="noreferrer">
              Clerk dashboard
            </a>{' '}
            and create an application, or pick the one you already use.
          </li>
          <li>
            Copy both keys from its <strong>API keys</strong> page into the files above. Keep the
            secret key out of <code>apps/web</code>: everything there is sent to the browser. With
            Docker Compose, put both in <code>.env</code> at the top of the repository instead.
          </li>
          <li>
            Restart <code>pnpm dev</code>, or run <code>docker compose up -d</code> again, then
            reload this page. A built web app has to be rebuilt, because the publishable key is part
            of the build.
          </li>
        </ol>

        <div className="setup-actions">
          <button type="button" onClick={() => window.location.reload()}>
            Check again
          </button>
          <a
            href="https://github.com/daleelex/daleelex#quick-start"
            target="_blank"
            rel="noreferrer"
          >
            Full setup guide
          </a>
        </div>
      </div>
    </main>
  );
}
