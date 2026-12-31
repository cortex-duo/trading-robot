'use strict';
// Ready-made rule sets. The panel shows each one's record on real history before it can be started.
module.exports = [
  { id: 'surfer', buy: [{ k: 'above', d: 50 }, { k: 'high', d: 20 }], sell: { rule: { k: 'below', d: 20 } } },
  { id: 'guard', buy: [{ k: 'above', d: 100 }], sell: { rule: { k: 'below', d: 100 } } },
  { id: 'rocket', buy: [{ k: 'rise', p: 15, d: 7 }], sell: { sl: 12, days: 14 } },
  { id: 'dipper', buy: [{ k: 'drop', p: 10, d: 3 }], sell: { tp: 12, sl: 10, days: 20 } }
];
