// Everything the little people say. Must be funny to somebody who has never bought a coin.
export const SAY = {
  join: ['my cousin told me', 'what are we buying', 'sold my car', 'am I early', 'all in', 'my dentist is in too', 'it has a dog on it'],
  pump: ['I TOLD YOU ALL', 'I quit my job', 'only up', 'I am a genius', 'this is totally natural', 'calling my mom', 'I can feel it', 'who needs a job'],
  dip: ["it's over", 'I feel sick', 'who sold??', 'tell my wife', 'I want my mom'],
  shake: ['BUY THE DIP', 'cheaper!!', 'called it', 'borrowed more', 'it was a test'],
  tell: ['who is pulling this?', 'did the sky blink?', 'why does it smell like fish', 'is something up there?', 'that cloud has a watch'],
  hidden: ['never mind. cloud.', 'just the moon', 'probably nothing', 'I need sleep', 'totally natural growth'],
  close: ['...that was an eye', 'the moon looked at me', 'I saw a flipper'],
  bored: ['boring', 'going outside', 'it died'],
  left: ['got out!', 'bye', 'I can pay rent!'],
  flung: ['TOO FAST', 'AAAAA'],
  slam: ['no', 'wait', 'put it back', 'I was JUST there', 'mom?', 'not again', 'oh.'],
  spotted: ['WHALE!!', 'IT HAS EYES', 'IT WAS THE SKY', 'RUN', 'I KNEW IT'],
  hero: ['still early', 'this is a discount', 'it will come back', 'I am not selling', 'great time to buy'],
};

// What each crowd says on top of the usual.
export const CROWD_SAY = {
  dentists: ['the numbers look healthy', 'this will not hurt', 'my yacht needs a yacht', 'open wide', 'I floss and I buy'],
  grandmas: ['is this the bus?', 'I knitted it a hat', 'in my day candles were wax', 'I sold the cat', 'who wants soup?', 'my grandson did this once'],
  influencers: ['link in bio', 'guys. GUYS.', 'day 1 of being rich', 'not advice!!', 'use code CANDLE', 'crying on camera rn'],
  gym: ['light weight!', 'green is protein', 'never skip candle day', 'my wallet is on a bulk', 'one more rep'],
  sleepers: ['zzz', 'five more minutes', 'mom I have no school', 'is this my kitchen?', 'zzz... all in... zzz'],
  detectives: ['interesting.', 'I smell plankton', 'the cloud did it', 'who benefits? me', 'just one more question'],
};
export const EVENT_SAY = {
  dog: ['DOG', 'look at him', 'big dog', 'he is perfect', 'I would die for him', 'forget the money'], dogEnd: ['bye dog', 'where were we'],
  dark: ['who paid the bill?', 'I cannot see my money', 'is it over?', 'who touched me', 'very romantic'], darkEnd: ['oh good', 'nobody saw that'],
  gull: ['why did it get dark on the left', 'that bird sits on nothing', 'even the bird is early'], heli: ['they came for us!', 'wave!!', 'is that the police?'],
  vip: ['is that HIM?', 'he owns a lake', 'sir!! SIR!!', 'he smells like money'], vipGone: ['he left??', 'so do I'],
  news: ['it is on TV!!', 'my barber knew', 'I am on TV'], costume: ['aww, a cloud', 'nice cloud', 'cloud with a watch. ok.'],
};
export const HEADLINES = [
  'Candle goes up. Experts say up is good.', 'Man quits job to stand on candle.', 'Scientists: line has never gone down on a Tuesday.', 'Your neighbour is already rich.',
  'Bank says do not. So everybody does.', 'Candle now worth more than Belgium.', 'Local dog also up 400%.', 'Expert who was wrong nine times is sure this time.',
];

export const NEWS = [
  'Experts blame Tuesday.', 'Experts blame the moon.', 'Experts call it "healthy".', 'Experts call it "a feeling".', 'Experts say nobody could have seen it coming. A whale did.',
  'Local man still holding.', 'Man in yellow hoodie calls it a discount.', 'Weather: raining people.', 'Officials rule out marine animals.', 'Dentists hit hardest.',
];
export const RIVAL = ['The other whale did not even blink.', 'You fed them. He ate them.', 'He sends his regards.'];
export const CLOSE = ['One more dip would have paid for it.', 'So close. Ten more people would have done it.', 'You could see it in the shop window.'];
export const BROKE = ['The shop kept your card.', 'You asked for a discount. They laughed in whale.', 'Even your watch looked away.', 'Money is not everything. You said that very quietly.'];
export const CAUGHT = ['Somebody filmed it. It got four likes.', 'They told everyone. Nobody believed them.', 'They all went home and got jobs. Terrible.'];

const last = new Map();
export const pick = (list) => {
  let i = Math.floor(Math.random() * list.length);
  if (i === last.get(list)) i = (i + 1) % list.length;
  last.set(list, i);
  return list[i];
};
