// What a night is made of: crowds, tricks, surprises and the whale's shopping list. Numbers and texts, no code.

export const BASE = { start: 18, join: 1, invest: 1, nerve: 0, see: 1, look: 1, rival: 0, shake: 0.15, more: 1, eye: 2, height: 4, rich: 0, costume: 0, bounce: 0, auto: 0, dog: 0, ear: 0 };

// One of three after every candle. Each can be taken twice.
export const TRICKS = [
  { id: 'pizza', name: 'Free pizza', text: '50% more people climb on', use: (m) => { m.join *= 1.5; } },
  { id: 'star', name: 'Paid influencer', text: '18 more people are already waiting', use: (m) => { m.start += 18; } },
  { id: 'loan', name: 'Easy loans', text: 'Everybody brings 50% more money', use: (m) => { m.invest *= 1.5; } },
  { id: 'news', name: 'Fake news', text: 'Bought dips bring twice as many people', use: (m) => { m.more *= 2; } },
  { id: 'chat', name: 'Group chat', text: 'Every bought dip pays a lot more', use: (m) => { m.shake += 0.1; } },
  { id: 'thread', name: 'Longer thread', text: 'Great heights pay much more', use: (m) => { m.height += 2.5; } },
  { id: 'stare', name: 'Cold blood', text: 'Drop them while they stare: pays even more', use: (m) => { m.eye += 1; } },
  { id: 'gold', name: 'Golden invitations', text: 'Now and then somebody very rich climbs on', use: (m) => { m.rich += 0.035; } },
  { id: 'bounce', name: 'Trampoline', text: 'One in three falls twice and pays twice', use: (m) => { m.bounce += 0.33; } },
  { id: 'glue', name: 'Sticky wax', text: 'Fewer people jump off when you dip', use: (m) => { m.nerve += 0.12; } },
  { id: 'shades', name: 'Dark sunglasses', text: 'They need longer to notice you', use: (m) => { m.see *= 0.62; } },
  { id: 'music', name: 'Loud music', text: 'They look up less often', use: (m) => { m.look *= 1.4; } },
  { id: 'pills', name: 'Sleeping pills', text: 'The other whale shows up 10 seconds later', use: (m) => { m.rival += 10; } },
  { id: 'sleep', name: 'Sleep pulling', text: 'The candle keeps rising while your eyes are shut', use: (m) => { m.auto += 0.035; } },
  { id: 'leash', name: 'Good dog', text: 'The big dog comes to every candle and stays longer', use: (m) => { m.dog += 1; } },
  { id: 'ear', name: 'Big ears', text: 'You hear it earlier when they get suspicious', use: (m) => { m.ear += 0.4; } },
  { id: 'cloud', name: 'Cloud costume', text: 'The next time they catch you does not count', use: (m) => { m.costume += 1; } },
];
export const trick = (id) => TRICKS.find((t) => t.id === id);

// invest, join, look (time between looks), see (how fast they notice) are factors. nerve is added.
export const CROWDS = {
  people: { name: 'Normal people', text: 'They have a feeling', from: 0 },
  dentists: { name: 'Dentists', text: 'Very rich. Very nervous.', from: 1, invest: 1.9, join: 0.9, nerve: -0.05, look: 0.85 },
  grandmas: { name: 'Grandmas', text: 'Never panic. Get bored quickly.', from: 1, invest: 1.35, join: 0.9, nerve: 0.4, dull: 2.2, climb: 0.7 },
  influencers: { name: 'Influencers', text: 'Everybody brings followers. Always filming.', from: 1, invest: 0.8, join: 1.75, look: 0.75 },
  gym: { name: 'Gym guys', text: 'Nothing shakes them off', from: 2, invest: 1.15, nerve: 0.2, strong: true, size: 1.24 },
  sleepers: { name: 'Sleepwalkers', text: 'They hardly ever look up. Do not wake them.', from: 2, invest: 0.95, join: 0.95, look: 2, see: 1.5 },
  detectives: { name: 'Detectives', text: 'They came for you. They also invested.', from: 3, invest: 2.3, join: 0.9, look: 0.6, see: 1.2 },
};

export const EVENTS = {
  news: { from: 1, len: 6 },
  dark: { from: 1, len: 7 },
  gull: { from: 1, len: 11 },
  dog: { from: 1, len: 8 },
  vip: { from: 1, len: 30 },
  heli: { from: 2, len: 7.6 },
};

// The shopping list of a whale. After every candle the next thing has to be paid.
export const ITEMS = [
  { id: 'ring', name: 'a pinky ring', price: 5000, joke: 'You do not have pinkies.' },
  { id: 'watch', name: 'a second watch', price: 18000, joke: 'To check the first watch.' },
  { id: 'duck', name: 'a rubber duck', price: 55000, joke: 'Forty feet tall. Still cute.' },
  { id: 'tattoo', name: 'a tattoo', price: 160000, joke: 'It says MOM. She cried.' },
  { id: 'yacht', name: 'a yacht', price: 420000, joke: 'You cannot fit inside.' },
  { id: 'sign', name: 'a billboard', price: 1000000, joke: 'It says whales are not real.' },
  { id: 'island', name: 'an island', price: 2300000, joke: 'You ate the neighbours.' },
  { id: 'light', name: 'a lighthouse', price: 4800000, joke: 'You use it to read in bed.' },
  { id: 'rocket', name: 'a rocket', price: 9500000, joke: 'You had to buy the big seat.' },
  { id: 'moon', name: 'the moon', price: 18000000, joke: 'It is mostly dust.' },
];
export const itemAt = (level) => ITEMS[Math.min(level, ITEMS.length - 1)];
