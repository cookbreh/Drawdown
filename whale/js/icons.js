// Small two-colour pictures for the tricks. `a` is the main colour, `b` the second one.
const a = 'fill="var(--ink)"'; const b = 'fill="var(--pic)"'; const line = 'fill="none" stroke="var(--ink)" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"';
const ART = {
  pizza: `<path ${b} d="M5 11C16 4 32 4 43 11L24 45Z"/><path ${line} d="M5 11C16 4 32 4 43 11L24 45Z"/><circle ${a} cx="19" cy="17" r="3.4"/><circle ${a} cx="30" cy="19" r="3.4"/><circle ${a} cx="24" cy="30" r="3"/>`,
  star: `<rect ${b} x="13" y="4" width="22" height="40" rx="5"/><rect ${line} x="13" y="4" width="22" height="40" rx="5"/><path ${a} d="m24 14 2.8 6 6.4.8-4.7 4.4 1.2 6.4L24 28.500l-5.700 3.100 1.200-6.400-4.700-4.400 6.400-.8Z"/>`,
  loan: `<rect ${b} x="4" y="12" width="40" height="24" rx="4"/><rect ${line} x="4" y="12" width="40" height="24" rx="4"/><circle ${a} cx="24" cy="24" r="6.500"/><path ${line} d="M10 18v0M38 30v0"/>`,
  news: `<path ${b} d="M5 8h30v32H9a4 4 0 0 1-4-4Z"/><path ${line} d="M35 16h8v19a5 5 0 0 1-8 4V8H5v27a5 5 0 0 0 5 5h28"/><rect ${a} x="11" y="14" width="18" height="8" rx="1.500"/><path ${line} d="M12 28h16M12 34h10"/>`,
  chat: `<path ${b} d="M6 8h28a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H18l-8 8v-8H6a3 3 0 0 1-3-3V12a4 4 0 0 1 3-4Z"/><path ${line} d="M7 8h26a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H18l-8 8v-8H7a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4Z"/><path ${line} d="M11 16h18M11 23h11M43 18v16l3 6-9-2H26"/>`,
  thread: `<path ${line} d="M24 46V8"/><path ${b} d="M24 2 36 18H12Z"/><path ${line} d="M24 3 35 18H13ZM15 28h18M15 38h18"/>`,
  stare: `<path ${b} d="M2 24C12 9 36 9 46 24 36 39 12 39 2 24Z"/><path ${line} d="M3 24C13 10 35 10 45 24 35 38 13 38 3 24Z"/><circle ${a} cx="24" cy="24" r="8"/><circle fill="#fff" cx="27" cy="21" r="2.500"/>`,
  gold: `<path ${b} d="M12 32V10h24v22Z"/><path ${line} d="M4 34h40M12 34V9h24v25"/><path ${a} d="M12 24h24v6H12z"/>`,
  bounce: `<ellipse ${b} cx="24" cy="36" rx="20" ry="6"/><ellipse ${line} cx="24" cy="36" rx="20" ry="6"/><path ${line} d="M24 28V6M16 13l8-8 8 8"/>`,
  glue: `<path ${b} d="M12 18h24v22a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4Z"/><path ${line} d="M12 18h24v22a4 4 0 0 1-4 4H16a4 4 0 0 1-4-4ZM18 18V8l6-5 6 5v10"/><path ${line} d="M19 30h10"/>`,
  shades: `<path ${b} d="M3 16h18v7a9 9 0 0 1-18 0ZM27 16h18v7a9 9 0 0 1-18 0Z"/><path ${line} d="M2 16h44M4 17v6a8 8 0 0 0 16 0v-6M28 17v6a8 8 0 0 0 16 0v-6"/>`,
  music: `<path ${b} d="M17 10 41 5v9L17 19Z"/><path ${line} d="M17 37V10l24-5v27M17 19l24-5"/><ellipse ${a} cx="12" cy="37" rx="6" ry="5"/><ellipse ${a} cx="36" cy="32" rx="6" ry="5"/>`,
  pills: `<g transform="rotate(-38 24 24)"><rect ${b} x="4" y="15" width="40" height="18" rx="9"/><path ${a} d="M24 15h11a9 9 0 0 1 0 18H24Z"/><rect ${line} x="4" y="15" width="40" height="18" rx="9"/></g>`,
  sleep: `<path ${b} d="M36 30A17 17 0 1 1 20 8a14 14 0 0 0 16 22Z"/><path ${line} d="M36 30A17 17 0 1 1 20 8a14 14 0 0 0 16 22ZM30 6h12L31 18h12"/>`,
  leash: `<path ${b} d="M8 20 12 6l9 6h8l9-6 3 14c2 14-6 24-16 24S6 34 8 20Z"/><path ${line} d="M8 20 12 6l9 6h8l9-6 3 14c2 14-6 24-16 24S6 34 8 20Z"/><circle ${a} cx="18" cy="23" r="2.600"/><circle ${a} cx="32" cy="23" r="2.600"/><path ${a} d="M20 30h10l-5 5Z"/>`,
  ear: `<path ${b} d="M14 20a11 11 0 0 1 22 0c0 8-8 9-8 16a7 7 0 0 1-13 3Z"/><path ${line} d="M13 21a12 12 0 0 1 24 0c0 8-8 9-8 16a7 7 0 0 1-14 1M20 21a5 5 0 0 1 10 0c0 4-5 4-5 8"/><path ${line} d="M42 10c3 5 3 13 0 18"/>`,
  cloud: `<path ${b} d="M12 36a9 9 0 0 1 0-18 13 13 0 0 1 25 2 8 8 0 0 1 0 16Z"/><path ${line} d="M12 36a9 9 0 0 1 0-18 13 13 0 0 1 25 2 8 8 0 0 1 0 16Z"/><circle ${a} cx="19" cy="26" r="2.600"/><circle ${a} cx="30" cy="26" r="2.600"/>`,
};
export const icon = (id) => `<svg viewBox="0 0 48 48" aria-hidden="true">${ART[id]}</svg>`;
