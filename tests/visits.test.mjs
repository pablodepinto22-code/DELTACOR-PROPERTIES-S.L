import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDaySlots, slotIdFor, inviteIdFor, localDateTimeToMs, canChangeBooking, availableSlotsForInvite,
  groupSlotsByDate, formatVisitDate, formatSlotLabel, inviteDisplayStatus, isInviteOpen, VISIT_CHANGE_LIMIT_MS
} from '../src/visits.js';

const NOW = localDateTimeToMs('2026-12-01', '09:00');

test('buildDaySlots genera huecos sin pasarse de la hora final ni duplicar', () => {
  const r = buildDaySlots({ promoId: 'serencor', date: '2026-12-10', start: '10:00', end: '12:00', step: 30, duration: 30, nowMs: NOW });
  assert.equal(r.error, '');
  assert.deepEqual(r.slots.map(s => s.time), ['10:00', '10:30', '11:00', '11:30']);
  assert.equal(r.slots[0].id, 'serencor_2026-12-10_1000');
  assert.equal(r.slots[0].startsAtMs, localDateTimeToMs('2026-12-10', '10:00'));
  // Visitas de 45 min cada hora entre 10 y 12 → 10:00 y 11:00 (11:00 + 45 ≤ 12:00)
  assert.deepEqual(buildDaySlots({ promoId: 'x', date: '2026-12-10', start: '10:00', end: '12:00', step: 60, duration: 45, nowMs: NOW }).slots.map(s => s.time), ['10:00', '11:00']);
  // Los que ya existen se omiten
  const again = buildDaySlots({ promoId: 'serencor', date: '2026-12-10', start: '10:00', end: '12:00', nowMs: NOW, existingIds: new Set(r.slots.map(s => s.id)) });
  assert.equal(again.slots.length, 0);
  assert.equal(again.skipped, 4);
});

test('buildDaySlots valida datos y no crea huecos en el pasado', () => {
  assert.match(buildDaySlots({ promoId: '', date: '2026-12-10', start: '10:00', end: '11:00' }).error, /promoción/);
  assert.match(buildDaySlots({ promoId: 'x', date: '10/12/2026', start: '10:00', end: '11:00' }).error, /Fecha/);
  assert.match(buildDaySlots({ promoId: 'x', date: '2026-12-10', start: '25:00', end: '11:00' }).error, /Horas/);
  assert.match(buildDaySlots({ promoId: 'x', date: '2026-12-10', start: '11:00', end: '10:00' }).error, /posterior/);
  assert.match(buildDaySlots({ promoId: 'x', date: '2026-12-10', start: '10:00', end: '11:00', step: 5 }).error, /intervalo/);
  const past = buildDaySlots({ promoId: 'x', date: '2026-12-01', start: '08:00', end: '10:00', nowMs: NOW });
  assert.deepEqual(past.slots.map(s => s.time), ['09:30'], 'Los huecos ya pasados se omiten');
});

test('identificadores estables y seguros para Firestore', () => {
  assert.equal(slotIdFor('residencial-cadmia', '2026-12-10', '09:30'), 'residencial-cadmia_2026-12-10_0930');
  assert.equal(inviteIdFor('SOL-ABC123', 'ser-01'), 'SOL-ABC123_SER-01');
  assert.equal(inviteIdFor('SOL-1', 'a/b'), 'SOL-1_A-B', 'Nunca contiene «/»');
});

test('regla de 24 h para cambiar o cancelar', () => {
  assert.equal(canChangeBooking(NOW + VISIT_CHANGE_LIMIT_MS + 60_000, NOW), true);
  assert.equal(canChangeBooking(NOW + VISIT_CHANGE_LIMIT_MS - 60_000, NOW), false);
  assert.equal(canChangeBooking({ toMillis: () => NOW + 3 * VISIT_CHANGE_LIMIT_MS }, NOW), true, 'Acepta Timestamp de Firestore');
  assert.equal(canChangeBooking(null, NOW), false);
});

test('disponibilidad: misma promoción, libre y con 2 h de antelación, ordenada', () => {
  const slots = [
    { id: 'b', promoId: 'p1', date: '2026-12-03', time: '10:00', startsAtMs: NOW + 49 * 3600e3, booked: false },
    { id: 'a', promoId: 'p1', date: '2026-12-02', time: '10:00', startsAtMs: NOW + 25 * 3600e3, booked: false },
    { id: 'ocupado', promoId: 'p1', startsAtMs: NOW + 30 * 3600e3, booked: true },
    { id: 'otra', promoId: 'p2', startsAtMs: NOW + 30 * 3600e3, booked: false },
    { id: 'pronto', promoId: 'p1', startsAtMs: NOW + 3600e3, booked: false }
  ];
  assert.deepEqual(availableSlotsForInvite(slots, { promoId: 'p1' }, NOW).map(s => s.id), ['a', 'b']);
  const grouped = groupSlotsByDate(availableSlotsForInvite(slots, { promoId: 'p1' }, NOW));
  assert.deepEqual([...grouped.keys()], ['2026-12-02', '2026-12-03']);
});

test('textos de fecha en español y estados visibles', () => {
  assert.equal(formatVisitDate('2026-12-10'), 'Jueves, 10 de diciembre');
  assert.equal(formatSlotLabel({ date: '2026-12-10', time: '10:30' }), 'Jueves, 10 de diciembre · 10:30');
  assert.equal(inviteDisplayStatus({ status: 'pending' }).label, 'Elige día y hora');
  assert.equal(inviteDisplayStatus({ status: 'booked', slotStartsAt: NOW + 3600e3 }, NOW).label, 'Visita programada');
  assert.equal(inviteDisplayStatus({ status: 'booked', slotStartsAt: NOW - 3600e3 }, NOW).key, 'past');
  assert.equal(inviteDisplayStatus({ status: 'done' }).label, 'Visita realizada');
  assert.equal(isInviteOpen({ status: 'booked' }), true);
  assert.equal(isInviteOpen({ status: 'done' }), false);
});

test('estados de candidatura: nuevos estados de visita, etiquetas y compatibilidad con los antiguos', async () => {
  const { normSolStatus, solStatusLabel, getSolOverallStatus, isVisitStatus, getSolLifecycle } = await import('../src/solicitations.js');
  assert.equal(normSolStatus('Programar visita'), 'Programar visita');
  assert.equal(normSolStatus('Visita programada'), 'Visita programada');
  assert.equal(normSolStatus('Alquilada'), 'Vendido');
  assert.equal(normSolStatus('Preaprobado'), 'Aprobado');
  assert.equal(normSolStatus('Pre-aprobada'), 'Aprobado', 'Valor antiguo');
  assert.equal(solStatusLabel('Aprobado'), 'Preaprobado');
  assert.equal(solStatusLabel('Vendido'), 'Alquilada');
  assert.equal(solStatusLabel('cualquier cosa'), 'En revisión');
  assert.equal(isVisitStatus('Programar visita'), true);
  assert.equal(isVisitStatus('Aprobado'), false);
  const sol = sel => ({ selecciones: sel.map(estado => ({ ref: 'X', estado })) });
  assert.equal(getSolOverallStatus(sol(['En revisión', 'Programar visita'])), 'Programar visita');
  assert.equal(getSolOverallStatus(sol(['Programar visita', 'Visita programada'])), 'Visita programada');
  assert.equal(getSolOverallStatus(sol(['Visita programada', 'Vendido'])), 'Vendido');
  assert.equal(getSolOverallStatus(sol(['Aprobado', 'Aprobado'])), 'Aprobado', 'Comportamiento anterior intacto');
  // Una candidatura en fase de visita sigue activa (no pasa al historial)
  assert.equal(getSolLifecycle(sol(['Visita programada'])).isPast, false);
});
