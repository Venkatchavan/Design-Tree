// 29 Dec 2026 (client PDF p6): when the Design Management Head opens a single-service MEPF project for a TD / ATD /
// TL, that person also acts as its SPOC, so the project shows on their SPOC dashboard. The Team Lead assignment
// stays as it is; a SPOC allocation marked `fromTeamLead` is kept in step with it. An allocation made any other
// way is never changed or removed here.
import { SpocAllocation } from '../models/SpocAllocation.js';
import { expandServices } from '../config/services.js';
import { eligibleSpocs } from './spocOptions.js';

const MEPF = ['Mechanical', 'Electrical', 'Plumbing', 'Fire'];
export const isMepfService = (service) => {
  const parts = expandServices([service]);
  return parts.length > 0 && parts.every((s) => MEPF.includes(s));
};

// The people of this project's Team Lead assignment who act as its SPOC.
export async function leadSpocIds(project) {
  const a = project.activation ?? {};
  if (a.status !== 'Activated' || a.spoc || !isMepfService(a.service)) return [];
  const leads = [...new Set((a.teamLeads?.length ? a.teamLeads : a.teamLead ? [a.teamLead] : []).map(String))];
  if (!leads.length) return [];
  const acting = new Set((await eligibleSpocs()).items.filter((i) => i.actingRole).map((i) => i._id));
  return leads.filter((lead) => acting.has(lead));
}

export async function syncLeadSpocs(project, userId) {
  const ids = await leadSpocIds(project);
  const removed = await SpocAllocation.deleteMany({ project: project._id, fromTeamLead: true, coordinator: { $nin: ids } });
  let added = 0;
  for (const coordinator of ids) {
    const done = await SpocAllocation.updateOne(
      { project: project._id, coordinator },
      { $setOnInsert: { services: [project.activation.service], status: 'Approved', active: true, fromTeamLead: true, ...(userId && { createdBy: userId }) } },
      { upsert: true, runValidators: true },
    );
    added += done.upsertedCount;
    // The service of the assignment may have changed while the person stayed.
    if (!done.upsertedCount) await SpocAllocation.updateOne({ project: project._id, coordinator, fromTeamLead: true }, { $set: { services: [project.activation.service] } });
  }
  return { added, removed: removed.deletedCount };
}
