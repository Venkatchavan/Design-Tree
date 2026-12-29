import { useQuery } from '@tanstack/react-query';
import { bookingsApi } from '../lib/phase3Api.js';
import './travelBooking.css';

// 29 Dec 2026: every Excel import of travel bookings - when (IST), who, which file and which trips.
const when = (value) =>
  new Date(value).toLocaleString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
export default function TravelImportActivity() {
  const q = useQuery({
    queryKey: ['travel-import-log'],
    queryFn: bookingsApi.importLog,
  });
  const items = q.data?.items ?? [];
  return (
    <section className="travel-bookings" aria-label="Travel import activity log">
      <header className="travel-head">
        <div>
          <h1>Activity log</h1>
          <p>Every Excel import of travel bookings, newest first.</p>
        </div>
      </header>
      {q.isLoading ? (
        <p role="status">Loading the activity log…</p>
      ) : q.isError ? (
        <div role="alert">
          {q.error.message} <button onClick={() => q.refetch()}>Retry</button>
        </div>
      ) : !items.length ? (
        <p>No travel details have been imported yet.</p>
      ) : (
        items.map((entry) => (
          <article key={entry._id} className="travel-row" style={{ padding: '12px 16px' }}>
            <strong>{when(entry.at)} IST</strong>
            <p>
              {entry.byName || 'Unknown user'} · {entry.fileName} · {entry.count}{' '}
              booking{entry.count === 1 ? '' : 's'} imported
            </p>
            {entry.lines?.length > 0 && (
              <details>
                <summary>Show the trips</summary>
                <ol style={{ margin: '6px 0 0', paddingLeft: 24 }}>
                  {entry.lines.map((line) => (
                    <li key={`${line.booking}-${line.row}`}>
                      Row {line.row}: {line.text}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </article>
        ))
      )}
    </section>
  );
}
