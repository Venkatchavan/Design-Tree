// 22 Dec 2026: Coordination & Documents tab (spec 5.9).
import Panel from '../Panel.jsx';
import QsDocuments, { DocumentAddForm } from './QsDocuments.jsx';
import QsQueries, { QueryAddForm } from './QsQueries.jsx';
import { HowItWorks, Loading } from './QsWorksCommon.jsx';
import { HOW, useQsList } from './qsWorksUtil.js';

export default function QsCoordinationTab({ params, meta, onOpen }) {
  const q = useQsList('coordination', params);
  const all = useQsList('overview', params);
  const d = q.data;
  const isHead = meta.level === 'head';
  const requests = all.data?.items ?? [];
  return (
    <>
      <HowItWorks text={HOW.coordination} />
      <Loading query={q} />
      {d && (
        <>
          <Panel title="Coordination with Structural Design Team" sub="Missing drawings, design clarifications, revised drawings, quantity discrepancies and scope changes. Structural Design TLs reply here.">
            {isHead && <QueryAddForm projects={requests.filter((r) => r.status !== 'Completed')} />}
            <QsQueries rows={d.queries} showProject canRespond={meta.level === 'tl'} canClose={isHead} onOpen={onOpen} />
          </Panel>
          <Panel title="Project documents" sub="Structural drawings, BOQ Excel files, quantity calculation sheets, revision documents, review comments and approved final BOQs (stored as links).">
            {(isHead || meta.level === 'tl') && <DocumentAddForm projects={requests} />}
            <QsDocuments rows={d.documents} showProject canDelete={(doc) => isHead || doc.by === meta._id} onOpen={onOpen} />
          </Panel>
        </>
      )}
    </>
  );
}
