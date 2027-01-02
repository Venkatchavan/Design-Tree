import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';

// 2 Jan 2027: a person allotted once was listed twice in the Project Directory, and the directory
// stayed unchanged on screen after the Design Management Head recorded an allotment.
let f; let build;
before(async () => {
  f = await startLocalFixture();
  ({ buildDirectory: build } = await import('../api/src/utils/projectDirectory.js'));
});
after(async () => { await f?.stop(); });

const make = async (code, rows, members = [], team) => {
  const { Project, Team } = f.models;
  const p = await Project.create({ name: code, code, services: ['STR'], branch: 'Test HQ', principalTeamLeads: rows, directoryMembers: members });
  if (team) await Team.create({ name: code, service: 'Structural', allocationProject: p._id, allocationService: 'Structural', projects: [p._id], ...team });
  return (await build(p._id)).services.find((s) => s.service === 'Structural').rows;
};
const nameOf = async (key) => { const e = await f.models.Employee.findById(f.cast[key].employee).lean(); return [e.firstName, e.lastName].filter(Boolean).join(' '); };

test('a Team Lead added once by the SPOC is listed once and can still be deleted', async () => {
  const lead = f.cast.tl.employee; const name = await nameOf('tl');
  const rows = await make('DIR-1', [{ service: 'Structural', employee: lead, name, approvalStatus: 'Approved' }], [{ service: 'Structural', employee: lead, name, allocated: true }], { lead, members: [] });
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].name, rows[0].role, rows[0].source, rows[0].employee], [name, 'Team lead', 'spoc', String(lead)]);
});

test('a team member picked by the Team Lead is listed once, as a member', async () => {
  const lead = f.cast.tl.employee; const member = f.cast.engineer.employee;
  const rows = await make('DIR-2', [
    { service: 'Structural', employee: lead, name: await nameOf('tl'), role: 'Team lead', approvalStatus: 'Approved' },
    { service: 'Structural', employee: member, name: await nameOf('engineer'), approvalStatus: 'Approved' },
  ], [], { lead, members: [{ employee: member }] });
  assert.deepEqual(rows.map((r) => r.role), ['Team lead', 'Team member']);
});

test('a director allotted as Team Lead and nominated by themself is listed once', async () => {
  const td = f.cast.td.employee; const name = await nameOf('td');
  const rows = await make('DIR-3', [{ service: 'Structural', employee: td, name, role: 'Team lead', nominatedBy: name, approvalStatus: 'Approved' }], [], { lead: td, members: [] });
  assert.deepEqual(rows.map((r) => [r.name, r.role]), [[name, 'Team lead']]);
});

test('every allotment screen refreshes the Project Directory', () => {
  const src = (p) => readFileSync(new URL(`../web/src/${p}`, import.meta.url), 'utf8');
  assert.equal(src('pages/MyCoordinationPage.jsx').split("'project-directory'").length - 1, 3);
  assert.ok(src('pages/ProjectDetailPage.jsx').includes("queryKey: ['project-directory', id]"));
  assert.ok(src('components/LeadTeamMembersPanel.jsx').includes("'project-directory'"));
});
