import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import TravelBookingLog from './TravelBookingLog.jsx';
import TravelRequestLog from './TravelRequestLog.jsx';
import TravelImportActivity from './TravelImportActivity.jsx';
import { directorRoles } from './travelBookingUtils.js';
export default function TravelBookingPage({ bootstrap, readOnly = false, embedded = false }) {
  const [tab, setTab] = useState('bookings');
  const location = useLocation();
  const role = bootstrap?.role?.key;
  const access = bootstrap?.capabilities?.travel;
  // Travellers outside HR / Founding Directors / Finance / Receptionist see only their own
  // bookings, read-only, without the company request log.
  const ownOnly = access === 'own';
  const canManage = access === 'manage';
  // The import activity log is the Receptionist's, who is the one who imports.
  const showActivity = canManage && !readOnly;
  if (ownOnly) {
    return (
      <div id={embedded ? undefined : "view-travel-booking"}>
        <TravelBookingLog readOnly ownOnly />
      </div>
    );
  }
  return (
    <div id={embedded ? undefined : "view-travel-booking"}>
      {location.state?.confirmation && (
        <p role="status">{location.state.confirmation}</p>
      )}
      <div className="travel-tabs">
        <button
          onClick={() => setTab('bookings')}
          aria-pressed={tab === 'bookings'}
        >
          Travel & hotel bookings
        </button>
        <button
          onClick={() => setTab('requests')}
          aria-pressed={tab === 'requests'}
        >
          Request log (LA / Cab / Other)
        </button>
        {showActivity && (
          <button
            onClick={() => setTab('activity')}
            aria-pressed={tab === 'activity'}
          >
            Activity log
          </button>
        )}
      </div>
      {tab === 'bookings' ? (
        <TravelBookingLog readOnly={readOnly || !canManage || directorRoles.includes(role)} />
      ) : tab === 'activity' && showActivity ? (
        <TravelImportActivity />
      ) : (
        <TravelRequestLog canWrite={!readOnly && role === 'finance'} />
      )}
    </div>
  );
}
