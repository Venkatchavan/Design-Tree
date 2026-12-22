// 21 Dec 2026: the same 13 designations are offered for every service, once each.
export const DESIGNATIONS = [
  'Trainee Design Engineer', 'Jr. Design Engineer', 'Asst. Design Engineer', 'Design Engineer', 'Sr. Design Engineer',
  'Team Lead', 'Sr. Team Lead', 'Principal Team Lead', 'Associate Technical Director', 'Technical Director',
  'Associate Director', 'Executive Director', 'Founding Director',
];
export const DESIGNATION_SERVICES = ['Structure', 'HVAC', 'Electrical', 'PHE', 'F&LS', 'MEP', 'BIM', 'GBS', 'SHM', 'QMSE', 'QS', 'QA/QC', 'Peer Review', 'Design Management'];

const SERVICE_ALIASES = {
  structures: 'structure', structural: 'structure', str: 'structure', mechanical: 'hvac', eletrical: 'electrical', plumbing: 'phe',
  fire: 'f&ls', 'fire & life safety': 'f&ls', 'fire & ls': 'f&ls', 'fire & safety': 'f&ls', 'bim modeller': 'bim', revit: 'bim', 'design coordination': 'design management',
};
const serviceKey = (value) => {
  const key = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return SERVICE_ALIASES[key] ?? key;
};
// "Asst.Design Engineer – Structures" and "Asst. Design Engineer - Structure" are one designation.
export function designationKey(value) {
  const text = String(value ?? '').replace(/[–—]/g, '-').trim();
  const cut = text.indexOf('-');
  const title = (cut < 0 ? text : text.slice(0, cut)).toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  return `${title}|${cut < 0 ? '' : serviceKey(text.slice(cut + 1))}`;
}

// The picked department's designations come first, then the other services, then the
// company designations outside this list (CAD, QA/QC, admin …). The employee's saved
// value always stays selectable exactly as it is saved.
export function designationOptions({ existing = [], department = '', current = '' } = {}) {
  const own = DESIGNATION_SERVICES.find((s) => serviceKey(s) === serviceKey(department));
  const services = own ? [own, ...DESIGNATION_SERVICES.filter((s) => s !== own)] : DESIGNATION_SERVICES;
  const out = [];
  const seen = new Set();
  const add = (value) => { const key = designationKey(value); if (value && !seen.has(key)) { seen.add(key); out.push(value); } };
  if (current) add(current);
  for (const s of services) for (const d of DESIGNATIONS) add(`${d} - ${s}`);
  for (const d of [...existing].sort()) add(d);
  return out;
}
