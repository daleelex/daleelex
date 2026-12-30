import { useState } from 'react';
import { useUser } from '@clerk/react';

/** Says whether the signed-in person is an administrator, and if not, how to become one. */
export function AdminAccess() {
  const { user } = useUser();
  const [copied, setCopied] = useState(false);

  if (!user) return null;

  if (user.publicMetadata.role === 'admin') {
    return (
      <p className="admin-access">
        You are an administrator. You can import, edit and delete services and teams, and set up
        integrations.
      </p>
    );
  }

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      // Blocked by the browser. The ID is on screen to select by hand.
    }
  }

  return (
    <div className="admin-access">
      <h3>Administrator access</h3>
      <p>
        You can browse the catalog, but only administrators can import, edit or delete services and
        teams. Whoever manages Clerk for your company can give you access:
      </p>
      <ol>
        <li>
          In the{' '}
          <a href="https://dashboard.clerk.com" target="_blank" rel="noreferrer">
            Clerk dashboard
          </a>
          , open <strong>Users</strong> and find this user ID:
          <span className="admin-access-id">
            <code>{user.id}</code>
            <button type="button" onClick={() => void copyId(user.id)}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </span>
        </li>
        <li>
          Under <strong>Metadata</strong>, set the public metadata to{' '}
          <code>{'{ "role": "admin" }'}</code>
        </li>
        <li>Reload this page.</li>
      </ol>
    </div>
  );
}
