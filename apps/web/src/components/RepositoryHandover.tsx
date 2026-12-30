import { useState } from 'react';
import type { Service } from '@daleelex/shared';
import { catalogFile, newCatalogFileLink } from '../lib/catalogFile';

/** Offered on imported services, the only ones ingestion will hand to a repository. */
export function RepositoryHandover({ service }: { service: Service }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

  if (service.managementSource !== 'portal' || !service.importedAt || !service.repository) {
    return null;
  }

  const content = catalogFile(service);
  const { url, prefilled } = newCatalogFileLink(service.repository, content);

  async function copyFile() {
    try {
      await navigator.clipboard.writeText(content);
      setCopy('copied');
    } catch {
      // Browsers only allow this on secure pages; the text below can be selected.
      setCopy('failed');
    }
  }

  return (
    <>
      <h4 className="section-title">Manage from GitHub</h4>
      <div className="handover">
        <p>
          Add a <code>catalog-info.yaml</code> to this repository and its team can keep these
          details up to date there. After the next scan the file replaces what is here, and the
          service can no longer be edited in DaleelEx. Keep the ID as it is.
        </p>
        {!prefilled && (
          <p>This file is too long to fill in for you. Copy it, then paste it on GitHub.</p>
        )}
        <div className="handover-actions">
          <a className="ghost-btn" href={url} target="_blank" rel="noreferrer">
            {prefilled ? 'Create file on GitHub' : 'Open GitHub'}
          </a>
          <button type="button" className="ghost-btn" onClick={copyFile}>
            Copy file
          </button>
          <span role="status">
            {copy === 'copied' && 'Copied'}
            {copy === 'failed' && 'Could not copy. Select the text under Preview instead.'}
          </span>
        </div>
        <details>
          <summary>Preview</summary>
          <pre>{content}</pre>
        </details>
      </div>
    </>
  );
}
