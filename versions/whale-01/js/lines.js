// Never the same line twice in a row.
const lastPick = new WeakMap();
export const pick = (list) => {
  let i = Math.floor(Math.random() * list.length);
  if (i === lastPick.get(list)) i = (i + 1) % list.length;
  lastPick.set(list, i);
  return list[i];
};

// Rule for every line: funny without knowing what a leverage is. The joke is always on him.
export const BUBBLES = {
  start: ['one candle. then bed.', "it's not gambling, it's research", 'rent is due friday. easy.', 'I have a system', 'nobody tell my mom', 'today is different', 'I watched a video about this'],
  green: ['I KNEW IT', 'who needs sleep', 'only up from here', 'mom was wrong', 'I am basically a bank', 'too easy', 'call my boss', 'never working again', 'talent. pure talent.'],
  level: ['more please', 'this is responsible', 'risk is a mindset', 'the chart loves me', 'what does 10x mean', 'borrowed money is still money', 'faster!!'],
  max: ['100X BABY', 'I CAN SEE EVERYTHING', 'I AM THE MARKET', 'I CAN TASTE COLOURS'],
  red: ['this is fine (crying)', "it's fine. it's fine.", 'the game is rigged', 'it looks better from far away', 'not a loss until I sell', 'my shoes are melting', 'this is where I buy more'],
  bull: ['WE ARE SO BACK', 'cancel my job', 'to the moon!!', 'EVERYTHING IS GREEN'],
  bear: ["it's so over", 'who sold??', 'not like this', 'I want my mom'],
  rug: ['it said TRUST ME', 'THAT WAS A CARPET', 'I trusted that guy!!', 'he had a podcast!!'],
  saved: ['I am immortal', "can't kill me", 'I meant to do that', 'even death said no'],
  margin: ['please please please', 'is that my rent melting', 'warm. very warm.', 'mom?', 'I can fix this'],
  dark: ['who turned off the sun', 'I can see fine', 'romantic', 'this is cheaper anyway'],
  dogs: ['WHO IS A GOOD BOY', 'I love this market', 'finally, something real', 'can I keep one'],
  call: ['not now', 'I am in a meeting', 'she can feel it', 'let it ring'],
  pump: ['...', 'no', 'no no no no', 'put it back', 'I was JUST there'],
  dump: ['called it', 'I am a genius', 'screenshot this', 'I should teach this'],
};

// Somebody calls in the middle of a run. He never answers. Then they write.
export const MOM_CALLS = [
  { who: 'Mom', missed: 7, text: 'Sent you $50. Buy vegetables.' },
  { who: 'Mom', missed: 12, text: 'Here is $50. Are you eating?' },
  { who: 'Mom', missed: 23, text: 'I sent $50. Your father does not know.' },
];
export const CALLS = [
  { who: 'Landlord', missed: 31, text: 'It is Friday.' },
  { who: 'Boss', missed: 4, text: 'The meeting is about you.' },
  { who: 'Your bank', missed: 9, text: 'Is this you? Please say no.' },
  { who: 'Dentist', missed: 2, text: 'You still owe us for the grinding.' },
  { who: 'Ex', missed: 1, text: 'Saw your post. Lol.' },
  { who: 'Gym', missed: 48, text: 'We miss you. We never met you.' },
];

// The rule of this run, announced at the start.
export const TWISTS = {
  shoes: ['New shoes', 'Three jumps. Bought with the rent.'],
  carpets: ['Everybody is so nice', 'Carpets that say TRUST ME. Green pays more.'],
  wobbly: ['Shaky hands', 'Everything wobbles. So does he. Pays more.'],
  coffee: ['Six coffees', 'Everything is faster. Pays more too.'],
  wallet: ['Somebody lost a wallet', 'Coins everywhere'],
  undecided: ['Nobody knows anything', 'Candles change their mind. Pays almost double.'],
  loan: ['His cousin lent him money', 'He starts at 10x. The cousin does not know.'],
  puppies: ['Bring your dog to work', 'Good boys everywhere'],
  candlelight: ['Candlelight dinner', 'The power keeps going out'],
  redday: ['Everybody is crying', 'Red everywhere. The last green ones pay a lot.'],
};

export const MILESTONES = [
  [2000, ['Rent: paid', 'He will not pay the rent'], ['Double', 'He tells the bus driver'], ['Rent money: found', 'It was his the whole time'], ['Two thousand', 'He has already spent three']],
  [5000, ['New graphics card', 'For "work"'], ['Bought a second phone', 'To look at both'], ['Gaming chair', 'For his back, he says'], ['Bought gold teeth', 'Two of them']],
  [10000, ['Quit the job', 'By voice note'], ['Told his boss', 'Everything. With names.'], ['Ordered business cards', 'They say "Visionary"'], ['Blocked his dentist', 'He is above that now']],
  [50000, ['Leased a sports car', '84 easy payments'], ['Bought a watch', 'He cannot read it'], ['Hired an assistant', 'It is his mom'], ['Bought a horse', 'He lives on the fourth floor']],
  [100000, ['Six figures', 'Now selling a course'], ['He speaks slowly now', 'Like rich people do'], ['Wrote a book', 'It has eleven pages'], ['Gave an interview', 'To his own podcast']],
  [1000000, ['Millionaire', 'On paper'], ['A million', 'He still takes the free ketchup'], ['Bought a yacht', 'He gets seasick']],
  [10000000, ['Bought an island', 'It is a sandbank'], ['Named a star', 'After himself. Twice.']],
  [100000000, ['Owns the bank', 'Withdrawals paused'], ['Bought the building', 'He still owes the rent. To himself.']],
];

export const SOLD_PUMP = [
  ['You left too early', '{g}. He would have {v}.'],
  ['It waited for you to leave', '{g}. That is {v} he can think about tonight.'],
  ['It ran without him', '{g}. He is not taking it well.'],
  ['He took profits', 'Very responsible. {g}. It would be {v} by now.'],
  ['So sensible', '{g}. It could have been {v}. Sleep well.'],
];
// The next candle was red when he sold, and turned green right after.
export const SOLD_TURNED = [
  ['It was red. Honestly.', 'It turned green the second he left. He would have {v}.'],
  ['The candle was joking', 'Red for him, green for everybody else. {v}.'],
  ['Outplayed by a candle', 'It changed its mind. He would have {v}.'],
];
// Sold with less than he came with.
export const SOLD_LOSS = [
  ['He got out', 'He paid {l} to stand on a candle.'],
  ['A small tuition fee', '{l}. He learned nothing.'],
  ['He saved the rest', 'The rest is not much.'],
  ['Almost break even', 'Only {l} short. He will tell people he won.'],
];
export const SOLD_DUMP = [
  ['Sold the top', 'It crashed two seconds later. Nobody will believe you.'],
  ['Actual genius', 'Perfect exit. He will talk about this for eleven years.'],
  ['Lucky', 'Do not tell him. He thinks it was skill.'],
  ['Got out alive', 'He will tell this story at every wedding. Including yours.'],
];
export const REKT_FELL = [
  ['Wiped out', 'He stepped off the chart. The chart did not mind.'],
  ['Rent money: gone', 'The landlord has seen the replay.'],
  ['He blames the shoes', 'The gap was right there.'],
  ['He is fine', 'He is not.'],
  ['Gravity won again', 'It has never lost.'],
  ['He believed he could fly', 'He had no evidence for it.'],
  ['Account closed', 'The account was also him.'],
];
export const REKT_SEA = [
  ['Warm welcome', 'The wax was expecting him.'],
  ['Fully cooked', 'He wanted to stay liquid. Now he is.'],
  ['Melted', 'Stood on red too long. A classic.'],
  ['Nice and warm', 'He is soup now.'],
  ['The floor was wax', 'He was told as a child. He forgot.'],
];
export const REKT_NEXT_GREEN = 'The very next candle was green.';

// Things that happen in every run need more than one joke.
export const ZONE_LINES = [[''],
  ['Hold on to something', 'He calls it a discount', 'Umbrella not included', 'Everyone is calm. Loudly'],
  ['He survived the night', 'He has not slept either', 'The birds are judging him', 'Breakfast is cold coffee'],
  ['No more air, no more doubts', 'Mom can see him from here', 'He forgot to pack oxygen', 'Technically a business trip']];
export const EVENTS = {
  bull: ['Everything is green. Suspicious.', 'He takes full credit', 'He calls it skill', 'Even the dentist is buying'],
  quake: ['Or six coffees. Hard to say.', 'It was not him this time', 'The candles are nervous too', 'Somebody dropped the market'],
  buy: ['He is buying everything', 'He bought the ocean too', 'He did not read it either'],
  sell: ['He is selling. He has never heard of you.', 'He needs a bigger bathtub', 'He got bored'],
  power: ['He did not pay the bill', 'It was the bill or the candle', 'He trades by smell now'],
  dogs: ['Nobody knows why. It pays more.', 'Do not pet them. Pet them.', 'All of them are very good'],
  hot: ['He has stopped blinking', 'His watch called an ambulance', 'He can hear colors now', 'His hands are not his anymore'],
  max: ['Biggest bet possible. Seek help.', 'The button does not go higher', 'His mother felt something', 'This is not a plan'],
};
export const MOON = [
  ['He made it', 'Everyone said it would never happen. Everyone was at the landing.'],
  ['Actually the moon', 'There is nothing up here. He is already looking at Mars.'],
];
