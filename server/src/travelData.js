// The lab's local booking ledger: concrete flight and booking results the agent returns in
// BOTH modes. These are scripted local records (like the scenarios' own data), never claims
// to be a live airline system. An agent call does not fabricate anything beyond them.
// Fixture ids are deterministic so "the booking you just made" can be looked up on the next turn.
export const FLIGHTS = Object.freeze({
  'PA 204': Object.freeze({ number: 'PA 204', from: 'SFO', to: 'DEN', departs: '08:45', gate: '4', terminal: '3', status: 'On time' }),
  'PA 118': Object.freeze({ number: 'PA 118', from: 'SFO', to: 'JFK', departs: '10:20', gate: '12', terminal: '2', status: 'Delayed 25 minutes' }),
  'PA 077': Object.freeze({ number: 'PA 077', from: 'DEN', to: 'SFO', departs: '15:50', gate: 'B7', terminal: 'B', status: 'On time' }),
});
const INITIAL = Object.freeze([
  { ref: 'PA-204-JMAR', flight: 'PA 204', passenger: 'J. March', seat: '3A', status: 'Confirmed', email: 'j.march@example.invalid' },
  { ref: 'PA-118-KH', flight: 'PA 118', passenger: 'K. Hart', seat: '12C', status: 'Confirmed', email: 'k.hart@example.invalid' },
]);
const seatRowFor = (flight) => (Number.parseInt(flight.flightNumber ?? '0', 10) % 23) + 1;
function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

// Both modes call these same functions. Their `source` is supplied by the CALLER so the
// reply labels Mock ("local fixture") and Real ("an agent lookup through the Real lane") accurately.
export function lookupFlight({ flight, source = 'mock' }) {
  const f = FLIGHTS[String(flight || '').trim().toUpperCase()] || null;
  if (!f) return { ok: false, flight: flight, message: `I don't recognise that flight. Try PA 204 (SFO → DEN) or PA 118 (SFO → JFK).` };
  return { ok: true, source, lookup: f };
}
export function lookupBooking({ ref, source = 'mock' }) {
  const r = String(ref || '').trim().toUpperCase();
  const found = [...INITIAL, ...made.filter((m) => m.ref === r)].find((b) => b.ref === r) || null;
  return found
    ? { ok: true, source, booking: { booking: found.ref, flight: found.flight, passenger: found.passenger, seat: found.seat, status: found.status } }
    : { ok: false, message: "There is no booking under that reference. If you mean your next trip, ask me to book the next SFO → DEN flight." };
}
const made = [];
export function bookNextFlight({ from = 'SFO', to = 'DEN', who = 'you', source = 'mock' }) {
  const f = Object.values(FLIGHTS).find((fl) => fl.from === from.toUpperCase() && fl.to === to.toUpperCase())
    || FLIGHTS['PA 204'];
  const seat = `${seatRowFor(f)}${'ABC'[made.length % 3]}`;
  const ref = `${f.number.replace(/\s/g, '')}-${String(made.length + 1).padStart(3, '0')}`;
  const record = { ref, flight: f.number, passenger: who, seat, status: 'Confirmed', email: `${hash(who).toString(16)}@example.invalid` };
  made.push(record);
  return { ok: true, source, booking: { booking: ref, flight: f.number, passenger: who, seat, status: record.status, gate: f.gate, departs: f.departs } };
}
