import { pick } from './lines.js';

// The joke of the end screen: what he tells the internet, and what really happened.
// Must be funny to somebody who has never bought a coin.
const NAMES = [['rentmoney.', 'due_friday'], ['Head of Losses', 'still_early'], ['chartwhisperer', 'reads_candles'], ['Not Selling', 'sold_twice'], ['Financial Advisor (self)', 'trust_me_ok']];
const POSTS = {
  rekt: [
    ['Taking a break from trading to focus on my health.', 'Fell off a candle after {t} seconds.'],
    ['I actually closed that trade way earlier. Check my story.', 'He did not. There is no story.'],
    ['Losing is learning. Today I learned a lot.', 'He learned {p} worth.'],
    ['My landlord and I are taking some time apart.', 'The rent melted.'],
    ['Money does not buy happiness anyway.', 'He would like to check that.'],
    ['Leaving social media for good. This is my last post.', 'He posted again after four minutes.'],
    ['It is not a loss if you do not look.', 'He looked. It was {p}.'],
    ['Does anyone have a free couch? Asking for a friend.', 'He is the friend.'],
    ['Up big this year if you do not count today.', 'He was up for {t} seconds.'],
  ],
  pump: [
    ['Took profits. Discipline is what separates us from the crowd.', 'It went up without him one second later.'],
    ['Never regret a winning trade.', 'He has been staring at it for an hour.'],
    ['Happy for everyone who held. Really.', 'He is not happy for anyone.'],
    ['I am at peace with my decision.', 'He has said that eleven times today.'],
    ['Sold at {v}. Could not care less what it does now.', 'He has 14 price alerts set.'],
  ],
  dump: [
    ['Sold the exact top. My course opens Monday.', 'He sneezed and hit the button.'],
    ['Some call it luck. I call it {t} seconds of research.', 'He was reaching for his drink.'],
    ['Ask me anything.', 'Nobody asked.'],
    ['I do not predict the market. The market predicts me.', 'He now has {v} and no humility.'],
  ],
  loss: [
    ['Protected my capital today. Pros do that.', 'He came with $1,000. He left with {v}.'],
    ['Small red day. Part of the plan.', 'There is no plan.'],
    ['I treat losses as a subscription.', 'He cannot find the cancel button.'],
  ],
  moon: [
    ['Told you.', 'He told nobody. He was sure he would die.'],
    ['I am writing this from the actual moon.', 'It is true. Nobody believes him.'],
    ['Landed on the moon. Reception is bad, please like this twice.', '{v}. He is buying another candle.'],
  ],
};

export const postFor = ({ kind, value, peak, seconds, money }) => {
  const [text, reality] = pick(POSTS[kind]);
  const [name, handle] = pick(NAMES);
  const fill = (s) => s.replace('{t}', Math.max(1, Math.round(seconds))).replace('{v}', money(value)).replace('{p}', money(peak)).replace(/\b1 seconds/, '1 second');
  // Good news travels slowly, disasters do numbers.
  const likes = kind === 'rekt' ? 900 + Math.floor(Math.random() * 40000) : Math.floor(Math.random() * 9);
  return { name, handle, text: fill(text), reality: fill(reality), likes };
};
