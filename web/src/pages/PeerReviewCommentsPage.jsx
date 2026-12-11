import PeerReviewComments from '../components/PeerReviewComments.jsx';

// Left-nav "Peer review": the Peer Review Comments & Follow-up tracker across all
// the projects this login can see. What each login may create or answer is decided
// by the API; this page only renders it.
export default function PeerReviewCommentsPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Peer review</h1>
      </div>
      <PeerReviewComments />
    </>
  );
}
