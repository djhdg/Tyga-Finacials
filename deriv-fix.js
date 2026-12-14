/* Tyga Financials — Deriv 2026 authentication and execution session manager. */
(() => {
  'use strict';
  const API = 'https://api.derivws.com/trading/v1/options';
  let fixBound = false;
  let reconnectTimer = null;
  let manualDisconnect = false;
  let connectGeneration = 0;

  const $ = id => document.getElementById(id);
  const status = msg => { const el = $('dtStatus'); if (el) el.textContent = msg; };
  const read = id => ($(id)?.value || '').trim();
  const save = async () => {
    if (typeof storeSet === 'function' && typeof session !== 'undefined' && session?.u) {
      await storeSet('autoexec:' + session.u, derivExec, false);
    }
  };

  function friendlyError(statusCode, body) {
    let msg = '';
    try { const j = typeof body === 'string' ? JSON.parse(body) : body; msg = j?.errors?.[0]?.message || j?.error?.message || j?.message || ''; } catch (_) {}
    if (statusCode === 401) return msg ? `Deriv authentication failed (401): ${msg}` : 'Deriv authentication failed (401). Verify that this is a Personal Access Token (PAT), that it belongs to the same registered PAT application as the App ID, and that the Authorization header contains the complete token.';
    if (statusCode === 403) return msg ? `Deriv permission denied (403): ${msg}` : 'Deriv denied access (403). Verify that the PAT has the trade scope and belongs to this app.';
    if (statusCode === 404) return 'Deriv could not find the account (404). Select an account from “Look Up My Accounts” instead of entering a legacy Login ID.';
    return msg ? `Deriv ${statusCode}: ${msg}` : `Deriv request failed (HTTP ${statusCode}).`;
  }

  async function request(path, options = {}) {
    const appId = read('dtAppId');
    const token = read('dtToken');
    if (!appId || !token) throw new Error('Enter your Deriv App ID and API token first.');
    const res = await fetch(API + path, { ...options, headers: { 'Deriv-App-ID': appId, 'Authorization': 'Bearer ' + token, ...(options.headers || {}) } });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (_) {}
    if (!res.ok) throw new Error(friendlyError(res.status, data || text));
    return data;
  }

  function normalizeAccounts(payload) {
    const raw = payload?.data ?? payload?.accounts ?? [];
    const arr = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.values(raw) : []);
    return arr.map(a => ({
      id: a.account_id || a.accountId || a.id || a.loginid || a.login_id,
      type: String(a.account_type || a.type || '').toLowerCase(),
      currency: a.currency || 'USD', balance: a.balance, status: a.status || 'active'
    })).filter(a => a.id);
  }

  async function lookupAccounts() {
    const btn = $('btnDtLookup');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking Deriv…'; }
    try {
      status('🔎 Looking up your Deriv accounts…');
      const payload = await request('/accounts');
      const accounts = normalizeAccounts(payload);
      if (!accounts.length) throw new Error('No Options trading accounts were returned for this token. Make sure the token has the trade scope.');
      const select = $('dtAccountSelect');
      const field = $('dtAccountField');
      if (!select) throw new Error('Account selector is missing from the app.');
      select.innerHTML = '';
      accounts.forEach(a => {
        const o = document.createElement('option');
        o.value = a.id;
        const bal = a.balance == null ? '' : ` · ${a.currency} ${a.balance}`;
        o.textContent = `${a.id} — ${a.type === 'real' ? 'REAL' : 'DEMO'}${bal}`;
        o.dataset.balance = a.balance == null ? '' : String(a.balance);
        select.appendChild(o);
      });
      if (field) field.classList.remove('hidden');
      $('btnDtConnect')?.classList.remove('hidden');
      status(`🟢 Found ${accounts.length} account${accounts.length === 1 ? '' : 's'}. Select one, then Connect & Verify.`);
      return accounts;
    } catch (e) {
      status('❌ ' + e.message);
      return [];
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Look Up My Accounts'; }
    }
  }

  async function connect() {
    const accountId = read('dtAccountSelect');
    if (!accountId) { status('❌ Look up your accounts and select an account first.'); return; }
    manualDisconnect = false;
    clearTimeout(reconnectTimer);
    const generation = ++connectGeneration;
    try {
      if (tradingWs) {
        try { tradingWs.onclose = null; tradingWs.close(); } catch (_) {}
        tradingWs = null;
      }
      derivExec.appId = read('dtAppId');
      derivExec.token = read('dtToken');
      derivExec.loginId = accountId;
      derivExec.multiplier = Math.max(1, Math.floor(Number(read('dtMultiplier')) || 100));
      derivExec.dailyLossLimit = Number(read('dtDailyLimit')) > 0 ? Number(read('dtDailyLimit')) : null;
      derivExec.maxConcurrent = Math.max(1, Math.floor(Number(read('dtMaxConcurrent')) || 3));
      derivExec.authorized = false;
      derivExec.accountInfo = null;
      await save();
      status('🔐 Requesting a fresh Deriv trading session…');

      const payload = await request(`/accounts/${encodeURIComponent(accountId)}/otp`, { method: 'POST' });
      if (generation !== connectGeneration) return;
      const wsUrl = payload?.data?.url || payload?.url;
      if (!wsUrl) throw new Error('Deriv did not return a WebSocket URL. Check that the token has trade permission.');

      const socket = new WebSocket(wsUrl);
      tradingWs = socket;
      socket.onopen = () => {
        if (generation !== connectGeneration || tradingWs !== socket) { socket.close(); return; }
        derivExec.authorized = true;
        const opt = $('dtAccountSelect')?.selectedOptions?.[0];
        const isReal = /REAL/i.test(opt?.textContent || '');
        derivExec.accountInfo = {
          loginid: accountId,
          account_id: accountId,
          is_virtual: !isReal,
          balance: Number(opt?.dataset?.balance) || null
        };
        status(`🟢 Connected — ${accountId} (${isReal ? 'REAL MONEY' : 'DEMO'})`);
        if (typeof updateDailyStatus === 'function') updateDailyStatus();
        save().catch(() => {});
      };
      socket.onmessage = event => {
        let data;
        try { data = JSON.parse(event.data); } catch (_) { return; }
        if (data.error) {
          if (data.msg_type === 'buy' && typeof logExecutionResult === 'function') {
            const contexts = window.__tygaBuyContexts || {};
            const ctx = contexts[data.req_id] || window.lastTradeContext || {};
            delete contexts[data.req_id];
            logExecutionResult(false, data.error.message || 'Deriv rejected the trade', null, ctx.symbol, ctx.type);
          }
          return;
        }
        if (data.msg_type === 'buy') {
          const contexts = window.__tygaBuyContexts || {};
          const ctx = contexts[data.req_id] || window.lastTradeContext || { type: 'multiplier', symbol: currentSymbol };
          delete contexts[data.req_id];
          const buy = data.buy || {};
          const contractId = buy.contract_id;
          const price = Number(buy.buy_price);
          if (!contractId || !Number.isFinite(price)) {
            if (typeof logExecutionResult === 'function') logExecutionResult(false, 'Deriv returned an incomplete buy confirmation.');
            return;
          }
          if (typeof logExecutionResult === 'function') {
            logExecutionResult(true, `Contract ${contractId} opened at stake $${price.toFixed(2)}`, contractId, ctx.symbol || currentSymbol, ctx.type || 'multiplier');
          }
          return;
        }
        if (data.msg_type === 'proposal_open_contract' && data.proposal_open_contract && typeof handleContractUpdate === 'function') {
          handleContractUpdate(data.proposal_open_contract);
        }
      };
      socket.onerror = () => { if (generation === connectGeneration) status('❌ Deriv WebSocket connection failed.'); };
      socket.onclose = () => {
        if (generation !== connectGeneration || tradingWs !== socket) return;
        derivExec.authorized = false;
        if (manualDisconnect) return;
        status('🟡 Trading session ended — requesting a fresh session…');
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          if (generation === connectGeneration && read('dtToken') && read('dtAccountSelect')) connect();
        }, 5000);
      };
    } catch (e) {
      if (generation !== connectGeneration) return;
      derivExec.authorized = false;
      status('❌ ' + e.message);
      try { if (tradingWs) { tradingWs.onclose = null; tradingWs.close(); } } catch (_) {}
      tradingWs = null;
    }
  }

  function bind() {
    if (fixBound || !$('btnDtLookup')) return;
    fixBound = true;
    $('btnDtLookup').onclick = lookupAccounts;
    $('btnDtConnect').onclick = connect;

    window.loadDerivExec = async function() {
      if (typeof session === 'undefined' || !session?.u || typeof storeGet !== 'function') return;
      const saved = (await storeGet('autoexec:' + session.u, false)) || {};
      derivExec = Object.assign({ appId:'', loginId:'', token:'', multiplier:100, enabled:false, authorized:false, accountInfo:null, dailyLossLimit:null, maxConcurrent:3 }, saved, { authorized:false, accountInfo:null });
      if ($('dtAppId')) $('dtAppId').value = derivExec.appId || '';
      if ($('dtToken')) $('dtToken').value = derivExec.token || '';
      if ($('dtMultiplier')) $('dtMultiplier').value = derivExec.multiplier || 100;
      if ($('dtDailyLimit')) $('dtDailyLimit').value = derivExec.dailyLossLimit ?? '';
      if ($('dtMaxConcurrent')) $('dtMaxConcurrent').value = derivExec.maxConcurrent ?? 3;
      if (derivExec.loginId && $('dtAccountSelect')) {
        const opt = document.createElement('option');
        opt.value = derivExec.loginId;
        opt.textContent = derivExec.loginId + ' — saved account';
        $('dtAccountSelect').appendChild(opt);
        $('dtAccountSelect').value = derivExec.loginId;
        $('dtAccountField')?.classList.remove('hidden');
        $('btnDtConnect')?.classList.remove('hidden');
      }
      if (typeof updateDtToggleUI === 'function') updateDtToggleUI();
      if (typeof updateDailyStatus === 'function') updateDailyStatus();
      if (derivExec.appId && derivExec.token && derivExec.loginId) connect();
    };
  }

  function start() {
    bind();
    const observer = new MutationObserver(() => bind());
    observer.observe(document.documentElement, { childList:true, subtree:true });
    setTimeout(() => observer.disconnect(), 15000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once:true });
  else start();
})();
