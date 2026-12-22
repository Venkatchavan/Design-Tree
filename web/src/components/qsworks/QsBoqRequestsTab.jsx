// 22 Dec 2026: BOQ Requests tab (specs 5.2 and 5.3).
import { useState } from 'react';
import Panel from '../Panel.jsx';
import Modal from '../Modal.jsx';
import QsAllocateForm from './QsAllocateForm.jsx';
import { HowItWorks, Loading, RequestTable } from './QsWorksCommon.jsx';
import { HOW, useQsList } from './qsWorksUtil.js';

export default function QsBoqRequestsTab({ params, meta, onOpen, onAction }) {
  const q = useQsList('overview', params);
  const [allocating, setAllocating] = useState(false);
  const canAllocate = !!meta.canAllocate && meta.level !== 'management';
  return (
    <>
      <HowItWorks text={HOW.requests} />
      <Panel title="BOQ requests from Structural Design" sub="Projects allocated for BOQ by Structural Design team leads. Project details come from DT-MIS."
        actions={canAllocate ? <button type="button" className="btn-primary" onClick={() => setAllocating(true)}>+ Allocate a DT-MIS project for BOQ</button> : null}>
        <Loading query={q} />
        {q.data && <RequestTable rows={q.data.items} onOpen={onOpen} onAction={onAction} empty="No BOQ requests match the current filter." />}
      </Panel>
      {allocating && (
        <Modal title="Allocate a DT-MIS project for BOQ" onClose={() => setAllocating(false)}>
          <QsAllocateForm stages={meta.designStages} onSent={() => setAllocating(false)} onCancel={() => setAllocating(false)} />
        </Modal>
      )}
    </>
  );
}
