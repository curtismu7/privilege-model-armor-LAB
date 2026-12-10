// The lab's flights and the one bookings list's actions (look up, book). The list itself starts with the samples in bookings.js;
// what a visitor books is kept in their workspace, so Reset clears it and one workspace never sees another's.
// Scripted local records only, never a live airline system.
import { BOOKINGS } from './bookings.js';
export const FLIGHTS = Object.freeze({
  'PA 204': Object.freeze({ number: 'PA 204', from: 'SFO', to: 'DEN', departs: '08:45', gate: '4', terminal: '3', status: 'On time' }),
  'PA 118': Object.freeze({ number: 'PA 118', from: 'SFO', to: 'JFK', departs: '10:20', gate: '12', terminal: '2', status: 'Delayed 25 minutes' }),
  'PA 077': Object.freeze({ number: 'PA 077', from: 'DEN', to: 'SFO', departs: '15:50', gate: 'B7', terminal: 'B', status: 'On time' }),
});
export function lookupFlight({ flight, source = 'mock' }) {
  const f = FLIGHTS[String(flight || '').trim().toUpperCase()] || null;
  if (!f) return { ok: false, flight: flight, message: `I don't recognise that flight. Try PA 204 (SFO → DEN) or PA 118 (SFO → JFK).` };
  return { ok: true, source, lookup: f };
}
export const allBookings = (booked = []) => [...BOOKINGS, ...booked];
export function lookupBooking({ ref, booked = [], source = 'mock' }) {
  const r = String(ref || '').trim().toUpperCase();
  const found = allBookings(booked).find((b) => b.ref === r);
  return found
    ? { ok: true, source, booking: { booking: found.ref, flight: found.flight, passenger: found.passenger, seat: found.seat, status: found.status } }
    : { ok: false, message: "There is no booking under that reference. Ask me to show your bookings." };
}
export function bookNextFlight({ from = 'SFO', to = 'DEN', who = 'you', booked = [], source = 'mock' }) {
  const f = Object.values(FLIGHTS).find((fl) => fl.from === from.toUpperCase() && fl.to === to.toUpperCase())
    || FLIGHTS['PA 204'];
  const record = {
    ref: `${f.number.replace(/\s/g, '')}-${String(booked.length + 1).padStart(3, '0')}`, flight: f.number, route: `${f.from} to ${f.to}`,
    date: '12 Dec 2026', departs: f.departs, seat: `1${'ABC'[booked.length % 3]}`, status: 'Confirmed', passenger: who,
  };
  booked.push(record);
  return { ok: true, source, booking: { booking: record.ref, flight: f.number, passenger: who, seat: record.seat, status: record.status, gate: f.gate, departs: f.departs } };
}
