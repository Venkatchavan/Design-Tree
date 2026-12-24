// Fields of a Sales Distribution line, shared by the invoice table, its edit box and the manual line.
import { FEE_KEYS, FEE_SERVICE } from '../../lib/financeCalc.js';
import { unique } from './finFormat.js';

export const PACKAGES = ['SMEP', 'STR', 'MEP', 'PHE', 'FIRE', 'ELE', 'HVAC', 'IGBC', 'BIM STR', 'BIM MEP', 'Peer Review'];
export const STAGES = ['Concept', 'Schematic', 'Design Development', 'Tender', 'GFC', 'Construction Support'];
export const PROJECT_TYPES = ['Residential', 'Commercial'];
export const TEAM_LABEL = { STR: 'Structure', PHE: 'PHE', FIRE: 'Fire', ELE: 'Electrical', HVAC: 'HVAC / MVAC', IGBC: 'IGBC', BIMSTR: 'BIM STR', BIMMEP: 'BIM MEP' };
export const FEE_LABEL = { STR: 'Structure Fee', PHE: 'PHE Fee', FIRE: 'Fire Fee', ELE: 'ELE Fee', HVAC: 'HVAC / MVAC Fee', IGBC: 'IGBC Fee', BIMSTR: 'BIM STR Fee', BIMMEP: 'BIM MEP Fee' };
export { FEE_KEYS, FEE_SERVICE };

const options = (list) => unique(list).map((v) => ({ value: v, label: v }));

export function invoiceFields(invoice, data) {
  return [
    { key: 'date', label: 'Invoice date', type: 'date', value: invoice.date, required: true },
    { key: 'stage', label: 'Stage', type: 'select', value: invoice.stage, options: options([...STAGES, invoice.stage]) },
    { key: 'projectType', label: 'Project type', type: 'select', value: invoice.projectType, options: options([...PROJECT_TYPES, invoice.projectType]) },
    { key: 'service', label: 'Service', type: 'select', value: invoice.service, options: options([...PACKAGES, ...(data.masters?.services ?? []), invoice.service]) },
    { key: 'salesAmount', label: 'Sales amount (₹)', type: 'number', value: invoice.salesAmount, required: true },
    ...FEE_KEYS.map((k) => ({ key: `teams.${k}`, label: `${TEAM_LABEL[k]} team`, value: invoice.teams?.[k] })),
    ...FEE_KEYS.map((k) => ({ key: `feeOverride.${k}`, label: `${FEE_LABEL[k]} (blank = formula)`, type: 'number', value: invoice.feeOverride?.[k] })),
    { key: 'excluded', label: 'Exclude this line', type: 'checkbox', value: invoice.excluded },
  ];
}
