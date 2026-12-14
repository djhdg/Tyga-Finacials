/* Tyga Financials — persistent signal/risk/execution guardrails. */
(() => {
  'use strict';
  const KEY = 'tygaRiskSettingsV1';
  const defaults = {
    mode: 'paper',
    paperMaxBalancePct: 0.60,
    liveMaxStake: 10,
    maxDailyLoss: 25,
    maxConsecutiveLosses: 3,
    maxTradesPerHour: 10,
    cooldownSeconds: 60
  };
  const today = () => new Date().toISOString().slice(0, 10);
  const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  let stored = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed;
  } catch (_) {}

  // Keep persisted risk counters across reloads. Reset only the daily counters
  // when the calendar day changes; retain the rolling hourly trade timestamps.
  const day = today();
  const sameDay = stored.day === day || !stored.day;
  const state = {
    ...defaults,
    ...stored,
    day,
    dailyPnL: sameDay ? finite(stored.dailyPnL, 0) : 0,
    consecutiveLosses: sameDay ? Math.max(0, Math.floor(finite(stored.consecutiveLosses, 0))) : 0,
    trades: Array.isArray(stored.trades) ? stored.trades.filter(t =>
      t && Number.isFinite(Number(t.time)) && Number.isFinite(Number(t.pnl))
    ) : []
  };
  if (state.mode !== 'paper' && state.mode !== 'live') state.mode = 'paper';
  // These are hard product limits, not user-overridable settings.
  state.paperMaxBalancePct = 0.60;
  state.liveMaxStake = 10;
  delete state.paperMaxStake;
  delete state.maxStake;

  function prune() {
    const cutoff = Date.now() - 60 * 60 * 1000;
    state.trades = state.trades.filter(t => Number(t.time) > cutoff);
  }
  function persist() {
    state.day = today();
    localStorage.setItem(KEY, JSON.stringify({
      ...state,
      trades: state.trades.slice(-100)
    }));
  }
  function rollDay() {
    const current = today();
    if (state.day !== current) {
      state.day = current;
      state.dailyPnL = 0;
      state.consecutiveLosses = 0;
      persist();
    }
  }
  rollDay();
  prune();
  persist();

  window.TygaRisk = {
    settings() {
      rollDay();
      return { ...state, maxStake: state.mode === 'live' ? state.liveMaxStake : null };
    },
    configure(options = {}) {
      const next = { ...options };
      delete next.maxStake;
      delete next.paperMaxStake;
      delete next.paperMaxBalancePct;
      delete next.liveMaxStake;
      Object.assign(state, next);
      if (state.mode !== 'paper' && state.mode !== 'live') state.mode = 'paper';
      state.paperMaxBalancePct = 0.60;
      state.liveMaxStake = 10;
      persist();
      return this.settings();
    },
    recordTrade({ pnl = 0 } = {}) {
      rollDay();
      prune();
      const amount = finite(pnl, 0);
      state.trades.push({ time: Date.now(), pnl: amount });
      state.dailyPnL += amount;
      state.consecutiveLosses = amount < 0 ? state.consecutiveLosses + 1 : 0;
      persist();
      return this.settings();
    },
    resetDay() {
      state.day = today();
      state.dailyPnL = 0;
      state.consecutiveLosses = 0;
      state.trades = [];
      persist();
      return this.settings();
    },
    canTrade({ stake = 0, balance = null, forceLive = false } = {}) {
      rollDay();
      prune();
      const amount = Number(stake);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { ok: false, reason: 'Stake must be a positive number.' };
      }
      if (forceLive && state.mode !== 'live') {
        return { ok: false, reason: 'Live trading is disabled: switch to Live mode explicitly.' };
      }
      let limit;
      if (state.mode === 'live') {
        limit = state.liveMaxStake;
      } else {
        const funds = Number(balance);
        if (!Number.isFinite(funds) || funds <= 0) {
          return { ok: false, reason: 'Demo account balance is required to calculate the 60% stake limit.' };
        }
        limit = funds * state.paperMaxBalancePct;
      }
      if (amount > limit) {
        return { ok: false, reason: state.mode === 'live'
          ? 'Stake exceeds live max stake ($10).'
          : 'Stake exceeds demo max stake (60% of balance = ' + limit.toFixed(2) + ').' };
      }
      if (state.dailyPnL <= -Math.abs(finite(state.maxDailyLoss, defaults.maxDailyLoss))) {
        return { ok: false, reason: 'Daily loss limit reached.' };
      }
      if (state.consecutiveLosses >= Math.max(1, finite(state.maxConsecutiveLosses, defaults.maxConsecutiveLosses))) {
        return { ok: false, reason: 'Consecutive-loss limit reached.' };
      }
      if (state.trades.length >= Math.max(1, finite(state.maxTradesPerHour, defaults.maxTradesPerHour))) {
        return { ok: false, reason: 'Hourly trade limit reached.' };
      }
      const last = state.trades[state.trades.length - 1];
      const cooldown = Math.max(0, finite(state.cooldownSeconds, defaults.cooldownSeconds)) * 1000;
      if (last && Date.now() - Number(last.time) < cooldown) {
        return { ok: false, reason: 'Cooldown active (' +
          Math.ceil((cooldown - (Date.now() - Number(last.time))) / 1000) + 's).' };
      }
      return { ok: true, limit };
    }
  };
})();
