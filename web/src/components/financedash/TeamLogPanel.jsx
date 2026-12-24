// Finance team log on the Management Dashboard (Finance Head and directors).
// glob keeps the build working while the panel's own file is not there.
import { lazy, Suspense } from 'react';
import ErrorBoundary from '../ErrorBoundary.jsx';

const found = import.meta.glob('../financeteam/FinanceTeamLog.jsx');
const load = Object.values(found)[0];
const FinanceTeamLog = load ? lazy(load) : null;

const failed = ({ retry }) => (
  <p className="fin-warn" role="alert">
    The finance team log could not be shown. <button type="button" className="fin-link" onClick={retry}>Try again</button>
  </p>
);

export default function TeamLogPanel(props) {
  if (!FinanceTeamLog) return null;
  return (
    <ErrorBoundary fallback={failed}>
      <Suspense fallback={<p role="status" className="fin-note">Loading the team log…</p>}>
        <FinanceTeamLog {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
