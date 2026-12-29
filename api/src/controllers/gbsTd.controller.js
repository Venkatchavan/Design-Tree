// 29 Dec 2026: Green Building, Technical Director pages and the writes both teams share. Access is checked here,
// per route (utils/gbsAccess.js): the TD for everything of the TD; a member only for an own project.
import { allocate, completeStage, goBack, logReport, postUpdate, setDetails, setDone, setHold, setTarget } from '../services/gbs/actions.js';
import { anyContext, handle, tdContext } from '../services/gbs/core.js';
import { detailsModel, peopleModel, tdModel } from '../services/gbs/views.js';

export const tdDashboard = handle(async (req, res) => res.json(await tdModel(await tdContext(req.user))));
export const people = handle(async (req, res) => {
  await tdContext(req.user);
  res.json(await peopleModel());
});
export const details = handle(async (req, res) => res.json(await detailsModel(await anyContext(req.user), req.params.id)));

const tdWrite = (action) => handle(async (req, res) => res.json(await action(await tdContext(req.user), req.params.id, req.body)));
export const putAllocation = tdWrite(allocate);
export const putTarget = tdWrite(setTarget);
export const putDetails = tdWrite(setDetails);
export const postComplete = tdWrite(completeStage);
export const postBack = tdWrite(goBack);
export const postHold = tdWrite(setHold);

// The TD ticks any task of the current stage; a member only their own.
export const putDone = handle(async (req, res) => res.json(await setDone(await anyContext(req.user), req.params.id, req.params.stage, req.params.key, req.body)));
export const postReport = handle(async (req, res) => res.status(201).json(await logReport(await anyContext(req.user), req.params.id, req.body)));
export const postProjectUpdate = handle(async (req, res) => res.status(201).json(await postUpdate(await anyContext(req.user), req.params.id, req.body)));
