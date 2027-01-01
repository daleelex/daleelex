import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { overall } from '../lib/syncStatus';
import { useWithToken } from '../lib/useWithToken';

/** Tells an administrator the catalogue may be out of date. Render it for administrators only. */
export function SyncNotice() {
  const withToken = useWithToken();
  const { data } = useQuery({
    queryKey: ['sync', 'status'],
    queryFn: () => withToken(api.syncStatus),
  });
  // Problems with single repositories belong on their own pages, not above everyone's catalog.
  if (!data || overall(data).tone !== 'bad') return null;

  const what = {
    overdue: 'GitHub sync has stopped running',
    stalled: 'The last GitHub sync did not finish',
    current: 'The last GitHub sync failed',
    never: '',
  }[data.health];

  return (
    <div className="catalog-notice error" role="status">
      <span>
        {what}, so the catalog may be out of date.{' '}
        <Link to="/settings?section=sync">See what to do</Link>
      </span>
    </div>
  );
}
