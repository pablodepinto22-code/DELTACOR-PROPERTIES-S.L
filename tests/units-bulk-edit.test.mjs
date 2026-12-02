import test from 'node:test';
import assert from 'node:assert/strict';
import { planBulkUnitEdit, buildSequentialRefs } from '../src/units.js';

const unit = (ref, extra = {}) => ({
  ref, promoId: 'cadmia', tipoInmueble: 'piso', active: false, nombre: 'Tipología Brisa · 2D',
  portal: 'Portal A', pl: 2, h: 2, b: 1, m2: 70, r: 900, st: 'D', ori: 'Sur', t: false, g: true, tr: true,
  desc: 'Vivienda de dos dormitorios con terraza.', ...extra
});
const promoIds = new Set(['cadmia', 'serencor']);
const V = () => [unit('REF-01'), unit('REF-02'), unit('REF-03'), unit('REF-04', { needsDetails: true, r: 0, m2: 0 })];

test('buildSequentialRefs genera referencias en serie con el prefijo saneado', () => {
  assert.deepEqual(buildSequentialRefs(3, 'ser', 1), ['SER-01', 'SER-02', 'SER-03']);
  assert.deepEqual(buildSequentialRefs(2, 'B1-', 9), ['B1-09', 'B1-10']);
  assert.deepEqual(buildSequentialRefs(0, 'X'), []);
});

test('edición masiva: cambia varios campos y referencias a la vez, con alias y borrado de la antigua', () => {
  const plan = planBulkUnitEdit({
    units: V(), promoIds,
    edits: [
      { origRef: 'REF-01', fields: { ref: 'ser-01', promoId: 'serencor', r: 1050, portal: 'Portal B', active: true } },
      { origRef: 'REF-02', fields: { ref: 'SER-02', h: 3, b: 2, m2: 88, st: 'R', ori: 'Este', t: true } }
    ]
  });
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([...plan.renames], [['REF-01', 'SER-01'], ['REF-02', 'SER-02']]);
  assert.deepEqual(plan.deleteRefs.sort(), ['REF-01', 'REF-02']);
  const a = plan.updatedUnits.find(u => u.ref === 'SER-01');
  assert.equal(a.promoId, 'serencor');
  assert.equal(a.r, 1050);
  assert.equal(a.active, true);
  assert.deepEqual(a.refAliases, ['REF-01']);
  const b = plan.updatedUnits.find(u => u.ref === 'SER-02');
  assert.deepEqual([b.h, b.b, b.m2, b.st, b.ori, b.t], [3, 2, 88, 'R', 'Este', true]);
});

test('edición masiva: permite intercambiar referencias sin borrar ninguna vivienda', () => {
  const plan = planBulkUnitEdit({
    units: V(), promoIds,
    edits: [
      { origRef: 'REF-01', fields: { ref: 'REF-02' } },
      { origRef: 'REF-02', fields: { ref: 'REF-01' } }
    ]
  });
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.deleteRefs, [], 'Ambas referencias siguen en uso: no se borra ningún documento');
  assert.equal(plan.updatedUnits.length, 2);
});

test('edición masiva: rechaza referencias repetidas, formatos y valores fuera de rango', () => {
  const dup = planBulkUnitEdit({ units: V(), promoIds, edits: [{ origRef: 'REF-01', fields: { ref: 'REF-03' } }] });
  assert.match(dup.errors.join(' '), /REF-03 quedaría repetida/);
  const bad = planBulkUnitEdit({
    units: V(), promoIds,
    edits: [{ origRef: 'REF-01', fields: { ref: 'mal ref!', promoId: 'no-existe', r: 50, m2: 5000, h: 0, pl: 40, st: 'X', nombre: 'ab', portal: '' } }]
  });
  const txt = bad.errors.join(' | ');
  for (const frag of ['no válida', 'promoción no válida', 'renta entre 100', 'superficie entre 15', 'habitaciones entre 1', 'planta entre 0', 'estado no válido', 'al menos 3 caracteres', 'portal']) {
    assert.match(txt, new RegExp(frag), frag);
  }
  // Una referencia liberada en el mismo guardado sí se puede reutilizar
  const reuse = planBulkUnitEdit({
    units: V(), promoIds,
    edits: [{ origRef: 'REF-01', fields: { ref: 'NEW-01' } }, { origRef: 'REF-03', fields: { ref: 'REF-01' } }]
  });
  assert.deepEqual(reuse.errors, []);
  assert.deepEqual(reuse.deleteRefs, ['REF-03'], 'REF-01 la reutiliza otra vivienda: solo se borra el documento REF-03');
});

test('edición masiva: borradores — no se activan incompletos y dejan de ser borrador al completarse', () => {
  const blocked = planBulkUnitEdit({ units: V(), promoIds, edits: [{ origRef: 'REF-04', fields: { active: true } }] });
  assert.match(blocked.errors.join(' '), /REF-04: no se puede activar/);
  const done = planBulkUnitEdit({ units: V(), promoIds, edits: [{ origRef: 'REF-04', fields: { r: 980, m2: 72, active: true } }] });
  assert.deepEqual(done.errors, []);
  assert.equal(done.updatedUnits[0].needsDetails, undefined, 'Completo: deja de ser borrador');
  assert.equal(done.updatedUnits[0].active, true);
  const still = planBulkUnitEdit({ units: V(), promoIds, edits: [{ origRef: 'REF-04', fields: { r: 980 } }] });
  assert.equal(still.updatedUnits[0].needsDetails, true);
  assert.equal(still.updatedUnits[0].active, false, 'Un borrador incompleto sigue oculto');
});

test('edición masiva: permite portal vacío en viviendas independientes (sin promoción)', async () => {
  const { SIN_PROMO_ID } = await import('../src/units.js');
  const standalone = unit('DELTA-02', { promoId: SIN_PROMO_ID, portal: '', ubicacion: 'Calle Mayor 12, Madrid' });
  const plan = planBulkUnitEdit({
    units: [standalone],
    promoIds: new Set(['cadmia', SIN_PROMO_ID]),
    edits: [{ origRef: 'DELTA-02', fields: { r: 950, portal: '', active: true } }]
  });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.updatedUnits[0].r, 950);
  assert.equal(plan.updatedUnits[0].portal, '');
});

