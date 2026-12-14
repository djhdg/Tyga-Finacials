import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source = fs.readFileSync(new URL('../trading-safety.js', import.meta.url), 'utf8');
const storage = new Map();
const localStorage = {
  getItem: key => storage.has(key) ? storage.get(key) : null,
  setItem: (key, value) => storage.set(key, String(value))
};
function boot() {
  const context = { window: {}, localStorage, Date, console };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'trading-safety.js' });
  return context.window.TygaRisk;
}

let risk = boot();
risk.configure({ mode: 'paper', cooldownSeconds: 0, maxConsecutiveLosses: 2 });
risk.recordTrade({ pnl: -5 });
risk.recordTrade({ pnl: -4 });
assert.equal(risk.settings().dailyPnL, -9);
assert.equal(risk.settings().consecutiveLosses, 2);

risk = boot();
assert.equal(risk.settings().dailyPnL, -9, 'daily P/L must survive reload');
assert.equal(risk.settings().consecutiveLosses, 2, 'loss streak must survive reload');
assert.equal(risk.canTrade({ stake: 1, balance: 100 }).ok, false, 'loss-streak limit must survive reload');

risk.resetDay();
assert.equal(risk.settings().dailyPnL, 0);
assert.equal(risk.settings().consecutiveLosses, 0);
assert.equal(risk.canTrade({ stake: 1, balance: 100 }).ok, true);

risk.configure({ mode: 'live', cooldownSeconds: 0 });
assert.equal(risk.canTrade({ stake: 10, forceLive: true }).ok, true);
assert.equal(risk.canTrade({ stake: 10.01, forceLive: true }).ok, false);
assert.equal(risk.canTrade({ stake: 1, forceLive: false }).ok, true);
console.log('PASS: risk counters persist across reloads; limits and reset behavior verified.');
