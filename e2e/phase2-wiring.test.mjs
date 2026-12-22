import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startLocalFixture } from './local-fixture.mjs';
import { areaRoleOf } from '../api/src/utils/areaAccess.js';
import { createAreaRules } from '../api/src/utils/areaRules.js';

// 22 Dec 2026: who gets the QS Head Dashboard, My QS Works and Project Area & SFT menus.
let f; const nav = {};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
before(async () => {
  f = await startLocalFixture();
  for (const key of ['admin', 'td', 'tl', 'spoc', 'engineer', 'qs', 'peer']) {
    const r = await fetch(f.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.cast[key].email, password: f.password }) });
    const boot = await fetch(f.base + '/api/meta/bootstrap', { headers: { Cookie: r.headers.get('set-cookie').split(';')[0] } });
    nav[key] = (await boot.json()).nav.map((n) => n.view);
  }
});
after(async () => f?.stop());

test('the rule files used by the API and the page are identical', () => {
  for (const name of ['areaRules', 'qsWorkRules']) assert.equal(src(`web/src/lib/${name}.js`), src(`api/src/utils/${name}.js`), name);
});

test('menus: only the roles in the client documents get the new pages', () => {
  for (const k of ['admin', 'td', 'tl', 'qs']) assert.ok(nav[k].includes('area-sft'), `${k} sees Project Area & SFT`);
  for (const k of ['spoc', 'engineer', 'peer']) assert.ok(!nav[k].includes('area-sft'), `${k} does not`);
  assert.ok(nav.qs.includes('my-qs-works'));
  for (const k of ['admin', 'td', 'tl', 'spoc', 'engineer', 'peer']) {
    assert.ok(!nav[k].includes('my-qs-works'), k);
    assert.ok(!nav[k].includes('qs-head-dashboard'), k);
  }
});

test('every submission that is due can be entered by someone', () => {
  const services = ['Structural', 'Electrical', 'QS', 'QA/QC'];
  const rules = createAreaRules({ configs: { p: { services, stageReached: 'Construction' } } }, '2026-12-22');
  const who = [['admin', services], ['ptl', ['Structural']], ['ptl', ['Electrical']], ['qs', ['QS']], ['qaqc', ['QA/QC']]].map(([role, s]) => ({ allowed: true, readOnly: false, role, services: s, projectIds: null }));
  for (const x of rules.expected(['p'], services)) assert.ok(who.some((a) => rules.canCreate(a, 'p', x.service, x.stage)), x.key);
});

test('area roles follow section 2 of the area document', () => {
  assert.equal(areaRoleOf({ role: 'admin_billing' }), 'admin');
  assert.equal(areaRoleOf({ role: 'founding_director' }), 'lead');
  assert.equal(areaRoleOf({ role: 'team_lead', dept: 'Electrical' }), 'ptl');
  assert.equal(areaRoleOf({ role: 'team_lead', leads: { qsHead: true, qsMember: true } }), 'qshead');
  assert.equal(areaRoleOf({ role: 'team_lead', leads: { qaqcLead: true } }), 'qaqchead');
  assert.equal(areaRoleOf({ role: 'qaqc' }), 'qaqc');
  for (const role of ['team_lead', 'coordinator', 'engineer_drafter', 'hr', 'finance', 'client', 'superuser']) assert.equal(areaRoleOf({ role }), null, role);
});
