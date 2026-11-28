import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNaveUnit,
  getUnitMissingDetails,
  canActivateUnit,
  sanitizeRefPrefix,
  computeNextStartNumber,
  generateBulkDraftUnits,
  planPromoDeletion
} from '../src/units.js';

test('generateBulkDraftUnits creates inactive draft units with collision-free refs assigned to target promotion', () => {
  const existing = ['REF-01', 'REF-45', 'REF-47'];
  const batch = generateBulkDraftUnits({
    promoId: 'mirador-sur',
    count: 4,
    prefix: 'ref',
    existingRefs: existing,
    tipoInmueble: 'piso',
    portal: 'Portal B',
    st: 'D'
  });

  assert.equal(batch.length, 4);
  // Auto startNum sees max=47 -> generates REF-48..REF-51
  assert.deepEqual(batch.map(u => u.ref), ['REF-48', 'REF-49', 'REF-50', 'REF-51']);

  // Explicit startNum=46 skips existing REF-47 -> generates REF-46, REF-48, REF-49, REF-50
  const explicitSkip = generateBulkDraftUnits({
    promoId: 'mirador-sur',
    count: 4,
    prefix: 'REF-',
    startNum: 46,
    existingRefs: existing
  });
  assert.deepEqual(explicitSkip.map(u => u.ref), ['REF-46', 'REF-48', 'REF-49', 'REF-50']);

  for (const u of batch) {
    assert.equal(u.promoId, 'mirador-sur');
    assert.equal(u.active, false, 'Bulk-created unit MUST start inactive');
    assert.equal(u.needsDetails, true, 'Bulk-created unit MUST require details before activation');
    assert.equal(u.portal, 'Portal B');
    assert.equal(u.pl, null);
    assert.equal(canActivateUnit(u).ok, false, 'Incomplete bulk draft MUST NOT be activatable');
    const missing = getUnitMissingDetails(u);
    assert.ok(missing.includes('Nombre / tipología'));
    assert.ok(missing.includes('Renta mensual (€/mes)'));
    assert.ok(missing.includes('Superficie (m²)'));
    assert.ok(missing.includes('Planta'));
    assert.ok(missing.includes('Descripción (mín. 10 car.)'));
  }
});

test('generateBulkDraftUnits supports naves and rejects invalid counts', () => {
  const naves = generateBulkDraftUnits({
    promoId: 'poligono-sur',
    count: 2,
    prefix: 'NAVE-',
    existingRefs: ['REF-45'],
    tipoInmueble: 'nave',
    pl: 0
  });
  assert.equal(naves.length, 2);
  assert.deepEqual(naves.map(u => u.ref), ['NAVE-01', 'NAVE-02']);
  assert.equal(isNaveUnit(naves[0]), true);
  assert.equal(naves[0].active, false);
  assert.equal(naves[0].needsDetails, true);
  assert.equal(naves[0].pl, 0);
  assert.equal(canActivateUnit(naves[0]).ok, false);

  assert.throws(() => generateBulkDraftUnits({ promoId: 'p1', count: 0 }), /entre 1 y 100/);
  assert.throws(() => generateBulkDraftUnits({ promoId: 'p1', count: 101 }), /entre 1 y 100/);
  assert.throws(() => generateBulkDraftUnits({ promoId: '', count: 3 }), /promoción válida/);
});

test('canActivateUnit blocks drafts until ALL details are completed and needsDetails is cleared', () => {
  const draft = generateBulkDraftUnits({ promoId: 'cadmia', count: 1, existingRefs: [] })[0];
  assert.equal(canActivateUnit(draft).ok, false);

  // Even filling partial details keeps it blocked
  const partial = { ...draft, nombre: 'Piso Piloto', portal: 'Portal A', r: 1200, m2: 85 };
  assert.equal(canActivateUnit(partial).ok, false);

  // Even if all fields look filled while needsDetails is still true, still requires editor confirmation
  const unconfirmed = {
    ...partial,
    h: 3,
    b: 2,
    pl: 2,
    desc: 'Vivienda luminosa con terraza y plaza de garaje.'
  };
  assert.equal(canActivateUnit(unconfirmed).ok, false);

  // Once editor saves validated details and clears needsDetails -> activation allowed!
  const completed = { ...unconfirmed };
  delete completed.needsDetails;
  assert.equal(canActivateUnit(completed).ok, true);
  assert.deepEqual(getUnitMissingDetails(completed), []);

  // Legacy minimal non-draft unit (no needsDetails flag) stays compatible if rent & m2 are valid
  const legacyUnit = { ref: 'REF-45', promoId: 'cadmia', h: 2, b: 1, m2: 75, r: 990, st: 'D', active: true };
  assert.equal(canActivateUnit(legacyUnit).ok, true);
});

test('planPromoDeletion supports BOTH deleting all promotion units AND moving them to a chosen promotion', () => {
  const units = [
    { ref: 'REF-01', promoId: 'promo-a', nombre: 'A1' },
    { ref: 'REF-02', promoId: 'promo-a', nombre: 'A2' },
    { ref: 'REF-10', promoId: 'promo-b', nombre: 'B1' },
    { ref: 'REF-20', promoId: 'promo-c', nombre: 'C1' },
  ];

  // Option 1: Delete all units belonging to promo-a
  const delPlan = planPromoDeletion({ promoId: 'promo-a', units, action: 'delete' });
  assert.equal(delPlan.mode, 'delete');
  assert.deepEqual(delPlan.deletedUnits.map(u => u.ref), ['REF-01', 'REF-02']);
  assert.deepEqual([...delPlan.deletedRefs], ['REF-01', 'REF-02']);
  assert.deepEqual(delPlan.nextUnits.map(u => u.ref), ['REF-10', 'REF-20']);

  // Option 2: Move all units belonging to promo-a into chosen promo-c
  const movePlan = planPromoDeletion({ promoId: 'promo-a', units, action: 'move', targetPromoId: 'promo-c' });
  assert.equal(movePlan.mode, 'move');
  assert.equal(movePlan.deletedUnits.length, 0);
  assert.deepEqual(movePlan.reassignedUnits.map(u => `${u.ref}->${u.promoId}`), ['REF-01->promo-c', 'REF-02->promo-c']);
  assert.equal(movePlan.nextUnits.length, 4);
  assert.equal(movePlan.nextUnits.filter(u => u.promoId === 'promo-c').length, 3);

  // Moving to same promo or empty target throws
  assert.throws(() => planPromoDeletion({ promoId: 'promo-a', units, action: 'move', targetPromoId: 'promo-a' }));
  assert.throws(() => planPromoDeletion({ promoId: 'promo-a', units, action: 'move', targetPromoId: '' }));
});

test('sanitizeRefPrefix and computeNextStartNumber handle custom prefixes cleanly', () => {
  assert.equal(sanitizeRefPrefix('cadmia'), 'CADMIA-');
  assert.equal(sanitizeRefPrefix('  torre 2 '), 'TORRE2-');
  assert.equal(computeNextStartNumber(['REF-01', 'REF-45'], 'REF-'), 46);
  assert.equal(computeNextStartNumber(['REF-45', 'TORRE-03'], 'TORRE-'), 4);
  assert.equal(computeNextStartNumber(['REF-45'], 'MIR-'), 1);
});
