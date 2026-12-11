// Invented sample bookings for "Show me my bookings" (no customer data). Read-only, the same in Mock and Real: no booking system is behind them.
export const BOOKINGS = Object.freeze([
  { ref: 'PA7K2Q', flight: 'PA 214', route: 'Austin to Denver', date: '14 Dec 2026', departs: '08:35', seat: '12C', passenger: 'you', status: 'Confirmed' },
  { ref: 'PA9M4T', flight: 'PA 521', route: 'Denver to Austin', date: '18 Dec 2026', departs: '17:10', seat: '9A', passenger: 'you', status: 'Confirmed' },
  { ref: 'PA3H8W', flight: 'PA 88', route: 'Austin to Boston', date: '9 Jan 2027', departs: '11:05', seat: 'Not chosen', passenger: 'you', status: 'Waiting for seat' },
]);
export const bookingLine = (b) => `${b.ref}: ${b.flight}, ${b.route}, ${b.date} at ${b.departs}, seat ${b.seat}, ${b.status.toLowerCase()}`;
