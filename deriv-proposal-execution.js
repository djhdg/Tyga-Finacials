/* Tyga Financials — validated Deriv proposal -> buy adapter.
 * Multiplier contracts use multiplier (not duration); digit contracts use tick duration.
 */
(() => {
  'use strict';
  const pending = new Map();
  let seq = 7000;
  const MULTIPLIER_TYPES = new Set(['MULTUP', 'MULTDOWN']);
  const DIGIT_TYPES = new Set(['DIGITMATCH','DIGITDIFF','DIGITOVER','DIGITUNDER','DIGITEVEN','DIGITODD']);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const report = message => {
    try { window.logExecutionResult?.(false, message); } catch (_) {}
  };
  const finitePositive = value => Number.isFinite(Number(value)) && Number(value) > 0;

  function normalizeParameters(input) {
    const p = { ...(input || {}) };
    p.underlying_symbol = p.underlying_symbol || p.symbol;
    delete p.symbol;
    delete p.loginid;
    delete p.subscribe;
    delete p.limit_order;
    const type = String(p.contract_type || '').toUpperCase();
    p.contract_type = type;

    if (!type || !p.underlying_symbol || !p.currency) {
      throw new Error('Order is missing contract type, symbol, or currency.');
    }
    if (!finitePositive(p.amount)) throw new Error('Order amount must be a positive number.');
    if (!['stake','payout'].includes(String(p.basis || 'stake'))) {
      throw new Error('Order basis must be stake or payout.');
    }
    p.basis = p.basis || 'stake';

    if (MULTIPLIER_TYPES.has(type)) {
      if (!Number.isInteger(Number(p.multiplier)) || Number(p.multiplier) <= 0) {
        throw new Error('Multiplier contracts require a positive whole-number multiplier.');
      }
      delete p.duration;
      delete p.duration_unit;
      delete p.date_expiry;
    } else {
      if (!Number.isInteger(Number(p.duration)) || Number(p.duration) < 1) {
        throw new Error('Contract duration must be a positive whole number.');
      }
      p.duration = Number(p.duration);
      p.duration_unit = p.duration_unit || 't';
      if (!['t','s','m','h','d'].includes(p.duration_unit)) {
        throw new Error('Unsupported contract duration unit.');
      }
      if (['DIGITMATCH','DIGITDIFF','DIGITOVER','DIGITUNDER'].includes(type)) {
        const barrier = Number(p.barrier);
        if (!Number.isInteger(barrier) || barrier < 0 || barrier > 9) {
          throw new Error('Digit contracts require a barrier from 0 to 9.');
        }
        p.barrier = String(barrier);
      }
    }
    return p;
  }

  function patch(ws) {
    if (!ws || ws.__tygaProposalFlow) return;
    const originalSend = ws.send.bind(ws);
    ws.__tygaProposalFlow = true;
    ws.send = function(payload) {
      let msg;
      try { msg = typeof payload === 'string' ? JSON.parse(payload) : payload; }
      catch (_) { return originalSend(payload); }
      if (!msg || String(msg.buy) !== '1') return originalSend(payload);

      let p;
      try { p = normalizeParameters(msg.parameters); }
      catch (error) { report(error.message || 'Invalid Deriv order.'); return; }
      if (pending.size >= 8) { report('Too many Deriv proposals are pending. Wait for an earlier request.'); return; }

      const requestedMax = Number(msg.price);
      const maxPrice = finitePositive(requestedMax) ? requestedMax : Number(p.amount);
      const reqId = ++seq;
      const proposalReq = {
        proposal: 1,
        amount: Number(p.amount),
        basis: p.basis,
        contract_type: p.contract_type,
        currency: String(p.currency),
        underlying_symbol: String(p.underlying_symbol),
        req_id: reqId
      };
      if (MULTIPLIER_TYPES.has(p.contract_type)) {
        proposalReq.multiplier = Number(p.multiplier);
      } else {
        proposalReq.duration = p.duration;
        proposalReq.duration_unit = p.duration_unit;
      }
      for (const key of ['barrier','barrier2','date_expiry','selected_tick','growth_rate','cancellation','payout_per_point','passthrough']) {
        if (p[key] != null) proposalReq[key] = p[key];
      }

      const timer = setTimeout(() => {
        if (!pending.has(reqId)) return;
        pending.delete(reqId);
        report('Deriv proposal timed out. No trade was placed.');
      }, 15000);
      pending.set(reqId, {
        maxPrice,
        context: window.lastTradeContext || null,
        timer,
        created: Date.now()
      });
      try { originalSend(JSON.stringify(proposalReq)); }
      catch (error) {
        clearTimeout(timer);
        pending.delete(reqId);
        throw error;
      }
      return;
    };

    ws.addEventListener('message', event => {
      let data;
      try { data = JSON.parse(event.data); } catch (_) { return; }
      const reqId = Number(data?.req_id);
      const ctx = pending.get(reqId);
      if (!ctx) return;
      pending.delete(reqId);
      clearTimeout(ctx.timer);

      if (data.error) {
        report(data.error.message || 'Deriv rejected the proposal.');
        return;
      }
      const proposal = data.proposal;
      const proposalId = proposal?.id;
      const ask = Number(proposal?.ask_price);
      if (!proposalId || !finitePositive(ask)) {
        report('Deriv returned an invalid proposal. No trade was placed.');
        return;
      }
      if (ask > ctx.maxPrice) {
        report('Deriv proposal price exceeds the maximum stake you approved. No trade was placed.');
        return;
      }

      const buyReqId = ++seq;
      window.__tygaBuyContexts = window.__tygaBuyContexts || {};
      window.__tygaBuyContexts[buyReqId] = ctx.context;
      try {
        originalSend(JSON.stringify({ buy: String(proposalId), price: ctx.maxPrice, req_id: buyReqId }));
      } catch (error) {
        delete window.__tygaBuyContexts[buyReqId];
        report(error.message || 'Could not submit the Deriv buy request.');
      }
    });

    ws.addEventListener('close', () => {
      for (const entry of pending.values()) clearTimeout(entry.timer);
      pending.clear();
    });
  }

  async function install() {
    for (let i = 0; i < 120; i++) {
      const ws = window.tradingWs;
      if (ws && ws.readyState !== WebSocket.CLOSED) {
        patch(ws);
        if (ws.__tygaProposalFlow) return;
      }
      await sleep(250);
    }
  }
  install();
})();
