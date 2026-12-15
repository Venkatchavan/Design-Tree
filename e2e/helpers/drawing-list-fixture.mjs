// October 2026 Transmittal Log rows reproducing the figures of the Drawing List
// report specification (section 10). Shared by the pure engine test and the
// API test. Every row has sets = 1, so drawings counted = qty.
const DATE = new Date('2026-10-15T00:00:00.000Z');

function r(branch, dept, team, rev, qty, extra = {}) {
  return { date: DATE, branch, dept, service: 'STR', team, rev, qty, sets: 1, total: qty, docType: 'GFC', status: 'Issued', projectName: 'Fixture project', ...extra };
}

export const KA = 'DT-Karnataka';
export const TG = 'DT-Telangana';
export const TN = 'DT-Tamil Nadu';
export const MH = 'DT-Maharashtra';
export const WB = 'DT-West Bengal';

export function octoberRows() {
  return [
    // Bangalore STR 2074 / 1689 (Karthik 383 / 335, rest to Meena)
    r(KA, 'STR', 'Karthik', 'R0', 335), r(KA, 'STR', 'Karthik', 'R1', 25), r(KA, 'STR', 'Karthik', 'R2', 10),
    r(KA, 'STR', 'Karthik', 'R3', 6), r(KA, 'STR', 'Karthik', 'AMD', 7),
    r(KA, 'STR', 'Meena', 'R0', 1354), r(KA, 'STR', 'Meena', 'R1', 337),
    // Bangalore ELE 385 / 189, FIRE 555 / 308, PHE 921 / 792, HVAC 396 / 324
    r(KA, 'ELE', 'Anitha', 'R0', 189), r(KA, 'ELE', 'Anitha', 'R1', 100), r(KA, 'ELE', 'Ravi', 'R1', 96),
    r(KA, 'FIRE', 'Farhan', 'R0', 308), r(KA, 'FIRE', 'Farhan', 'R2', 247),
    r(KA, 'PHE', 'Priya', 'R0', 792), r(KA, 'PHE', 'Priya', 'R1', 129),
    r(KA, 'HVAC', 'Hari', 'R0', 324), r(KA, 'HVAC', 'Hari', 'R1', 72),
    // Bangalore MEP (Service MEP): 67 / 64 - written with Dept STR on purpose
    r(KA, 'STR', 'Mohan', 'R0', 64, { service: 'MEP' }), r(KA, 'STR', 'Mohan', 'R1', 3, { service: 'MEP' }),
    // Hyderabad STR 1000 / 950, ELE 393 / 356
    r(TG, 'STR', 'Lakshmi', 'R0', 950), r(TG, 'STR', 'Lakshmi', 'R1', 50),
    r(TG, 'ELE', 'Naveen', 'R0', 356), r(TG, 'ELE', 'Naveen', 'R1', 37),
    // Chennai Magesh 235 / 208, Pune SAGAR 15 / 14
    r(TN, 'STR', 'Magesh', 'R0', 208), r(TN, 'STR', 'Magesh', 'R1', 27),
    r(MH, 'STR', 'SAGAR', 'R0', 14), r(MH, 'STR', 'SAGAR', 'R1', 1),
    // Kolkata STR 35 / 35, MEP 23 / 20
    r(WB, 'STR', 'Debu', 'R0', 35),
    r(WB, 'STR', 'Joy', 'R0', 20, { service: 'MEPF' }), r(WB, 'STR', 'Joy', 'R1', 3, { service: 'MEPF' }),
  ];
}

// Spec section 10 expected totals as [qty, r0, others].
export const EXPECTED = {
  bangalore: [4331, 3302, 1029],
  bangaloreInclMep: [4398, 3366, 1032],
  hyderabad: [1393, 1306, 87],
  chennai: [235, 208, 27],
  pune: [15, 14, 1],
  kolkataInclMep: [58, 55, 3],
  grand: [6009, 4865, 1144],
  mep: [90, 84, 6],
  grandInclMep: [6099, 4949, 1150],
  consolidated: { STR: [3359, 2896, 463], ELEC: [778, 545, 233], FLS: [555, 308, 247], PHE: [921, 792, 129], HVAC: [396, 324, 72] },
};
