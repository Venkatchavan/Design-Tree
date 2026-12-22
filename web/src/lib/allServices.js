import { expandServiceCodes } from './serviceCodes.js';

// 21 Dec 2026: the one common list of services. The project page's stage filter and its
// "Open this project for a team" picker both use it.
export const SMEPF = 'SMEPF';
export const ALL_SERVICES = [
  { value: 'STR', label: 'STR' },
  { value: 'HVAC', label: 'Mechanical (M)' },
  { value: 'ELE', label: 'Electrical (E)' },
  { value: 'PHE', label: 'Plumbing (P)' },
  { value: 'FIRE', label: 'Fire (F)' },
  { value: 'MEP', label: 'MEP' },
  { value: 'MEPF', label: 'MEPF' },
  { value: SMEPF, label: 'SMEPF' },
  { value: 'STR BIM', label: 'STR BIM' },
  { value: 'MEP BIM', label: 'MEP BIM' },
  { value: 'GBS', label: 'GBS' },
  { value: 'SHM', label: 'SHM' },
  { value: 'QMSE', label: 'QMSE' },
  { value: 'Peer Review', label: 'Peer Review' },
  { value: 'STR Peer Review', label: 'STR Peer Review' },
  { value: 'MEP Peer Review', label: 'MEP Peer Review' },
];

// Service names offered when adding directory members and architect revisions.
export const ALL_SERVICE_NAMES = ['Structural', 'Mechanical', 'Electrical', 'Plumbing', 'Fire', 'MEP', 'MEPF', 'SMEPF', 'QS', 'QA/QC', 'BIM', 'GBS', 'SHM', 'QMSE', 'Peer Review'];

// Does a saved stage service belong to the picked one? A bundle (MEPF) covers its parts.
export function coversStageService(picked, saved) {
  if (picked === saved) return true;
  const want = expandServiceCodes([picked]);
  const have = expandServiceCodes([saved]);
  return have.length > 0 && have.every((c) => want.includes(c));
}
