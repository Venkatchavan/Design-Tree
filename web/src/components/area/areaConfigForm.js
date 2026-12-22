// 22 Dec 2026: the configuration form keeps what is typed as text; this turns it into the PUT body.
export const COUNT_FIELDS = [
  ['basements', 'Basements', 10], ['podiums', 'Podium levels', 10], ['stilts', 'Stilt floors', 5], ['clubhouses', 'Clubhouses', 20],
  ['clubFloors', 'Floors per clubhouse', 20], ['parkingLevels', 'Parking levels', 30], ['units', 'Residential units', 100000],
];
export const MANDATORY_FIELDS = [['drawingNo', 'Drawing number'], ['drawingRev', 'Drawing revision'], ['measRef', 'Measurement reference (QS, QA/QC)']];
export const DEADLINE_STAGES = ['CD', 'TD', 'GFC'];

export const blankTower = (n) => ({ name: `Tower ${n}`, floors: '10', refuge: '', service: '' });

export function configDraft(config) {
  const c = config ?? {};
  return {
    towers: c.towers?.length
      ? c.towers.map((t) => ({ name: t.name, floors: String(t.floors), refuge: (t.refuge ?? []).join(', '), service: (t.service ?? []).join(', ') }))
      : [blankTower(1)],
    ...Object.fromEntries(COUNT_FIELDS.map(([k]) => [k, String(c[k] ?? (k === 'clubFloors' ? 1 : 0))])),
    ancillary: (c.ancillary ?? []).join(', '),
    stageReached: c.stageReached ?? 'CD',
    qaqcLead: c.qaqcLead ?? '',
    services: c.services?.length ? c.services : ['Structural'],
    deadlines: Object.fromEntries(DEADLINE_STAGES.map((st) => [st, { ...c.deadlines?.[st] }])),
    constructionDueDay: String(c.constructionDueDay ?? 7),
    mandatory: { drawingNo: true, drawingRev: true, measRef: true, ...c.mandatory },
  };
}

const floorList = (text) => text.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);

export function configBody(draft) {
  const deadlineServices = draft.services.filter((s) => s !== 'QA/QC');
  return {
    towers: draft.towers.map((t) => ({ name: t.name.trim(), floors: Number(t.floors), refuge: floorList(t.refuge), service: floorList(t.service) })),
    ...Object.fromEntries(COUNT_FIELDS.map(([k]) => [k, Number(draft[k]) || 0])),
    ancillary: draft.ancillary.split(',').map((s) => s.trim()).filter(Boolean),
    stageReached: draft.stageReached,
    qaqcLead: draft.qaqcLead || null,
    services: draft.services,
    deadlines: Object.fromEntries(DEADLINE_STAGES.map((st) => [st, Object.fromEntries(
      deadlineServices.filter((s) => draft.deadlines[st][s]).map((s) => [s, draft.deadlines[st][s]]),
    )])),
    constructionDueDay: Number(draft.constructionDueDay),
    mandatory: draft.mandatory,
  };
}

export const towersValid = (draft) => draft.towers.every((t) => t.name.trim() && Number.isInteger(Number(t.floors)) && Number(t.floors) > 0);
