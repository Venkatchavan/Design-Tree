import Modal from '../Modal.jsx';
import ErrorLine from '../qs/ErrorLine.jsx';
import { fmtSft, pct } from '../../lib/areaRules.js';
import { Foot, Sub } from './areaUi.jsx';
import { changeText, fdt } from './areaFormat.js';

// 22 Dec 2026: variation history — every add and edit with old → new values.
export default function AreaVariationHistoryDialog({ ctx, dialog, onClose }) {
  const v = ctx.state.variations.find((x) => x.variationId === dialog.id);

  return (
    <Modal title={`Variation history · ${dialog.id}`} onClose={onClose} wide>
      <div className="pas-form">
        {!v ? <ErrorLine error="This variation is not available." /> : (
          <>
            <div className="pas-muted pas-para">{ctx.projectLabel(v.project)} · {v.stage} · {v.structure} {v.level} · {v.subcategory}</div>
            <div className="pas-calc">
              Current: {fmtSft(v.previousArea)} → {fmtSft(v.revisedArea)} SFT · {changeText(ctx.rules.variationDelta(v), pct(v.revisedArea, v.previousArea))}<br />
              Intimated by {v.intimatedRole} — {v.intimatedBy}{v.reference ? ` · ${v.reference}` : ''}
            </div>
            <div className="pas-scroll">
              <table className="data fu-stack pas-tight">
                <thead><tr><th>Date / time</th><th>Employee</th><th>Action</th><th>Details</th></tr></thead>
                <tbody>
                  {[...(v.history ?? [])].reverse().map((h, i) => (
                    <tr key={`${h.at}-${i}`}>
                      <td data-label="Date / time" className="pas-code">{fdt(h.at)}</td>
                      <td data-label="Employee">{h.byName}<Sub>{h.role}</Sub></td>
                      <td data-label="Action">{h.action}</td>
                      <td data-label="Details" className="pas-wrap">
                        {(h.changes ?? []).map((c, j) => <div key={j}>{c.field}: <span className="pas-faint">{c.from}</span> → <b>{c.to}</b></div>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <Foot><button type="button" className="btn-primary" onClick={onClose}>Close</button></Foot>
      </div>
    </Modal>
  );
}
