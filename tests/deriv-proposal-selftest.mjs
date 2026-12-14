import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source = fs.readFileSync(new URL('../deriv-proposal-execution.js', import.meta.url), 'utf8');
const sockets = [];
class MockWebSocket {
  static CLOSED = 3;
  constructor() {
    this.readyState = 1;
    this.listeners = {};
    this.sent = [];
    this.send = payload => this.sent.push(JSON.parse(payload));
    sockets.push(this);
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  emit(type, data) { for (const fn of this.listeners[type] || []) fn({ data: JSON.stringify(data) }); }
}
const context = {
  window: { lastTradeContext: { type: 'multiplier', symbol: 'frxEURUSD' } },
  WebSocket: MockWebSocket,
  setTimeout,
  clearTimeout,
  console
};
vm.createContext(context);
vm.runInContext(source, context, { filename: 'deriv-proposal-execution.js' });
const ws = new MockWebSocket();
context.window.tradingWs = ws;
await new Promise(resolve => setTimeout(resolve, 300));

ws.send(JSON.stringify({ buy:'1', price:2, parameters:{
  amount:2,basis:'stake',contract_type:'MULTUP',currency:'USD',multiplier:100,symbol:'frxEURUSD'
}}));
const multiplierProposal = ws.sent.at(-1);
assert.equal(multiplierProposal.proposal, 1);
assert.equal(multiplierProposal.multiplier, 100);
assert.equal('duration' in multiplierProposal, false, 'multiplier proposals must not include duration');

ws.emit('message', { msg_type:'proposal', req_id:multiplierProposal.req_id, proposal:{id:'proposal-1',ask_price:1.8} });
const multiplierBuy = ws.sent.at(-1);
assert.equal(multiplierBuy.buy, 'proposal-1');
assert.equal(multiplierBuy.price, 2);
assert.ok(context.window.__tygaBuyContexts[multiplierBuy.req_id]);

const beforeInvalid = ws.sent.length;
ws.send(JSON.stringify({ buy:'1', price:1, parameters:{
  amount:1,basis:'stake',contract_type:'DIGITMATCH',currency:'USD',duration:1,duration_unit:'t',symbol:'R_100',barrier:12
}}));
assert.equal(ws.sent.length, beforeInvalid, 'invalid digit barriers must be blocked');

ws.send(JSON.stringify({ buy:'1', price:1, parameters:{
  amount:1,basis:'stake',contract_type:'DIGITDIFF',currency:'USD',duration:1,duration_unit:'t',symbol:'R_100',barrier:7
}}));
const digitProposal = ws.sent.at(-1);
assert.equal(digitProposal.duration, 1);
assert.equal(digitProposal.barrier, '7');

ws.emit('message', { msg_type:'proposal', req_id:digitProposal.req_id, proposal:{id:'proposal-2',ask_price:1.25} });
assert.equal(ws.sent.at(-1).buy, 'proposal-2');

ws.send(JSON.stringify({ buy:'1', price:0.5, parameters:{
  amount:1,basis:'stake',contract_type:'DIGITDIFF',currency:'USD',duration:1,duration_unit:'t',symbol:'R_100',barrier:7
}}));
const expensiveProposal = ws.sent.at(-1);
const beforeExpensive = ws.sent.length;
ws.emit('message', { msg_type:'proposal', req_id:expensiveProposal.req_id, proposal:{id:'proposal-3',ask_price:0.75} });
assert.equal(ws.sent.length, beforeExpensive, 'proposal above approved max price must not be bought');

console.log('PASS: multiplier/digit proposal payloads, barrier validation, buy context, and max-price gate.');
