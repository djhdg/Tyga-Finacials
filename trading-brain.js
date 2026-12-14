/* Tyga AI Trading Brain — independent discovery and market-analysis workspace.
   Data: DexScreener public API (new-token discovery), Binance public market data.
   Execution is intentionally disabled; no wallet keys or exchange credentials are used. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = { mode:'tokens', rows:[], busy:false, log:[] };
  const fmt = n => Number.isFinite(Number(n)) ? Number(n).toLocaleString(undefined,{maximumFractionDigits: n < 1 ? 8 : 2}) : '—';
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const setStatus = s => { const el=$('brainStatus'); if(el) el.textContent=s; };
  const log = (message, kind='info') => {
    state.log.unshift({time:new Date().toLocaleTimeString(),message,kind});
    state.log=state.log.slice(0,30);
    const el=$('brainLog'); if(el) el.innerHTML=state.log.map(x=>'<div class="log-row"><div class="log-top"><span class="lc '+(x.kind==='good'?'BUY':x.kind==='bad'?'SELL':'WAIT')+'">'+esc(x.message)+'</span><span class="log-time">'+esc(x.time)+'</span></div></div>').join('');
  };
  const render = rows => {
    const el=$('brainResults'); if(!el) return;
    if(!rows.length){el.innerHTML='<div class="gather">No candidates yet. Run a scan to load current market data.</div>';return;}
    el.innerHTML=rows.map((r,i)=>'<div class="feed-row"><div class="feed-left"><div class="fsym">'+esc(r.name||r.symbol||r.baseToken?.symbol||'Unknown')+'</div><div class="fdate">'+esc(r.chain||r.quote||'')+' · '+esc(r.detail||'')+'</div></div><div class="feed-right"><span class="feed-status '+(r.score>=70?'active':'closed')+'">'+(r.score??'—')+'/100</span><span>'+esc(r.signal||'WATCH')+'</span></div></div>').join('');
    document.dispatchEvent(new CustomEvent('tyga:brain-rows',{detail:rows}));
  };
  const riskLabel = r => {
    const liq=Number(r.liquidity?.usd||0), vol=Number(r.volume?.h24||0), age=r.pairCreatedAt?Date.now()-r.pairCreatedAt:Infinity;
    const flags=[];
    if(liq<10000) flags.push('very low liquidity');
    if(liq>=10000 && liq<50000) flags.push('thin liquidity');
    if(vol>0 && liq>0 && vol/liq>15) flags.push('extreme turnover');
    if(age<60*60*1000) flags.push('new pair');
    if(!r.pairCreatedAt) flags.push('age unknown');
    return {liq,vol,age,flags,score:Math.max(0,100-(liq<10000?40:liq<50000?20:0)-(vol/Math.max(liq,1)>15?20:0)-(age<3600000?15:0))};
  };
  async function scanTokens(){
    setStatus('Scanning latest token profiles…');
    const p=await fetch('https://api.dexscreener.com/token-profiles/latest/v1',{cache:'no-store'});
    if(!p.ok) throw new Error('DexScreener profiles returned HTTP '+p.status);
    const profiles=await p.json();
    const chosen=(Array.isArray(profiles)?profiles:[]).filter(x=>x.chainId&&x.tokenAddress).slice(0,18);
    const pairs=await Promise.all(chosen.map(async x=>{
      try{
        const q=await fetch('https://api.dexscreener.com/latest/dex/tokens/'+encodeURIComponent(x.tokenAddress),{cache:'no-store'});
        if(!q.ok)return null;
        const data=await q.json();
        const pair=(data.pairs||[]).filter(z=>z.chainId===x.chainId).sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0))[0];
        if(!pair)return null;
        const risk=riskLabel(pair);
        return {name:(pair.baseToken?.name||pair.baseToken?.symbol||x.tokenAddress),symbol:pair.baseToken?.symbol,chain:x.chainId,detail:'Liq $'+fmt(risk.liq)+' · 24h Vol $'+fmt(risk.vol)+' · '+risk.flags.join(', '),score:risk.score,signal:risk.score>=70?'REVIEW':'HIGH RISK',url:pair.url,price:pair.priceUsd,risk};
      }catch(_){return null;}
    }));
    state.rows=pairs.filter(Boolean).sort((a,b)=>b.score-a.score);
    render(state.rows); setStatus('Token discovery updated · '+state.rows.length+' pairs checked');
    log('Token discovery scan completed: '+state.rows.length+' pairs','good');
    if($('brainRiskSummary')) $('brainRiskSummary').textContent=state.rows.filter(x=>x.score<60).length+' high-risk flags · '+state.rows.filter(x=>x.score>=70).length+' candidates to review';
  }
  async function scanMarkets(){
    setStatus('Scanning established markets…');
    const symbols=['BTCUSDT','ETHUSDT','BNBUSDT','SOLUSDT','XRPUSDT','ADAUSDT','DOGEUSDT'];
    const rows=await Promise.all(symbols.map(async symbol=>{
      const url='https://api.binance.com/api/v3/klines?symbol='+symbol+'&interval=15m&limit=60';
      const res=await fetch(url,{cache:'no-store'}); if(!res.ok) throw new Error(symbol+' market feed HTTP '+res.status);
      const k=await res.json(), closes=k.map(x=>Number(x[4])), vols=k.map(x=>Number(x[5]));
      const ema=(arr,n)=>{const a=2/(n+1);return arr.slice(1).reduce((v,p)=>p*a+v*(1-a),arr[0]);};
      const gains=[],losses=[];
      for(let i=1;i<closes.length;i++){const d=closes[i]-closes[i-1];gains.push(Math.max(d,0));losses.push(Math.max(-d,0));}
      const ag=gains.slice(-14).reduce((a,b)=>a+b,0)/14, al=losses.slice(-14).reduce((a,b)=>a+b,0)/14;
      const rsi=al===0?100:100-(100/(1+ag/al));
      const e9=ema(closes.slice(-30),9),e21=ema(closes.slice(-45),21),last=closes.at(-1);
      const change=(last/closes.at(-5)-1)*100, volRatio=vols.at(-1)/(vols.slice(-21,-1).reduce((a,b)=>a+b,0)/20||1);
      const bullish=e9>e21&&rsi>52&&change>0, bearish=e9<e21&&rsi<48&&change<0;
      const score=Math.min(95,Math.round(45+(Math.abs(rsi-50)*0.8)+(Math.abs(change)*1.2)+(volRatio>1.5?8:0)));
      return {name:symbol.replace('USDT',''),symbol,chain:'Binance · 15m',quote:'USDT',detail:'RSI '+rsi.toFixed(1)+' · EMA '+(e9>e21?'bullish':'bearish')+' · 15m '+change.toFixed(2)+'%',score,signal:bullish?'BULLISH':bearish?'BEARISH':'WAIT',price:last};
    }));
    state.rows=rows.sort((a,b)=>b.score-a.score); render(state.rows);
    setStatus('Market scan updated · '+rows.length+' symbols checked');
    log('Established-market scan completed: '+rows.length+' symbols','good');
  }
  async function runScan(){
    if(state.busy)return; state.busy=true;
    const b=$('brainScan'); if(b){b.disabled=true;b.textContent='Scanning…';}
    try{if(state.mode==='tokens') await scanTokens(); else await scanMarkets();}
    catch(e){setStatus('Scan failed: '+e.message);log('Scan failed: '+e.message,'bad');}
    finally{state.busy=false;if(b){b.disabled=false;b.textContent='↻ Scan now';}}
  }
  function setMode(mode){
    state.mode=mode;
    $('brainTokens')?.classList.toggle('sel-win',mode==='tokens');
    $('brainMarkets')?.classList.toggle('sel-win',mode==='markets');
    render([]); setStatus(mode==='tokens'?'New-token discovery ready':'Established-market scanner ready');
  }
  function sizePosition(){
    const equity=Number($('brainEquity')?.value),risk=Number($('brainRisk')?.value),entry=Number($('brainEntry')?.value),stop=Number($('brainStop')?.value);
    const dist=Math.abs(entry-stop),cash=equity*risk/100;
    const out=$('brainSizeResult');
    if(![equity,risk,entry,stop].every(Number.isFinite)||equity<=0||risk<=0||dist<=0){out.textContent='Enter valid equity, risk %, entry and stop prices.';return;}
    out.textContent='Risk budget: $'+fmt(cash)+' · Position size: '+fmt(cash/dist)+' units (before fees/slippage).';
  }

  const PAPER_KEY='tyga-brain-paper-v1';
  const paper={trades:[],equity:100,rows:[]};
  const money=n=>'
    if(!$('brainView'))return;
    $('brainTokens')?.addEventListener('click',()=>setMode('tokens'));
    $('brainMarkets')?.addEventListener('click',()=>setMode('markets'));
    $('brainScan')?.addEventListener('click',runScan);
    $('brainSize')?.addEventListener('click',sizePosition);
    $('brainExecutor')?.addEventListener('click',()=>{setStatus('Execution locked. Connect a supported exchange and complete demo validation first.');log('Execution request blocked — demo execution is not integrated yet','bad');});
    $('brainLogClear')?.addEventListener('click',()=>{state.log=[];if($('brainLog'))$('brainLog').innerHTML='';});
    setMode('tokens');
    loadPaper();
    paperPanel();
    document.addEventListener('tyga:brain-rows',e=>updatePaperCandidates(e.detail||[]));
    try{const saved=JSON.parse(localStorage.getItem('tyga-brain-log')||'[]');if(Array.isArray(saved))state.log=saved.slice(0,30);}catch(_){}
    log('Trading Brain ready · read-only data mode');
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();+Number(n||0).toFixed(2);
  function loadPaper(){
    try{const x=JSON.parse(localStorage.getItem(PAPER_KEY)||'{}');if(Array.isArray(x.trades))paper.trades=x.trades;if(Number.isFinite(x.equity))paper.equity=x.equity;}catch(_){}
  }
  function savePaper(){try{localStorage.setItem(PAPER_KEY,JSON.stringify({trades:paper.trades,equity:paper.equity}));}catch(_){}}
  function paperPanel(){
    const anchor=$('brainSizeResult')?.closest('.acct-card');
    if(!anchor||$('brainPaperCard'))return;
    anchor.insertAdjacentHTML('afterend',`
      <div class="section-label">PAPER TRADING · SIMULATED ONLY</div>
      <div class="acct-card" id="brainPaperCard">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;"><b>Virtual trading desk</b><span class="strategy-pill" style="color:var(--wait);border-color:var(--wait);">NO REAL ORDERS</span></div>
        <p style="font-size:11px;color:var(--muted);line-height:1.5;">Open a simulated position from the latest scanner result. Prices update when you scan again. Close positions manually to record realized P&amp;L. No exchange account or wallet is connected.</p>
        <div class="cards" style="padding:0;grid-template-columns:1fr 1fr 1fr;">
          <div class="card"><div class="cname">Virtual equity</div><div class="cval" id="paperEquity">$100.00</div></div>
          <div class="card"><div class="cname">Closed P&amp;L</div><div class="cval" id="paperPnl">$0.00</div></div>
          <div class="card"><div class="cname">Win rate</div><div class="cval" id="paperWin">—</div></div>
        </div>
        <div class="field" style="margin-top:12px;"><label>Scanner candidate</label><select id="paperCandidate" style="width:100%;padding:12px;border-radius:10px;border:1px solid var(--line);background:var(--panel-hi);color:var(--text);"></select></div>
        <div class="cards" style="padding:0;grid-template-columns:1fr 1fr;">
          <div class="field"><label>Direction</label><select id="paperSide" style="width:100%;padding:12px;border-radius:10px;border:1px solid var(--line);background:var(--panel-hi);color:var(--text);"><option value="LONG">Long</option><option value="SHORT">Short</option></select></div>
          <div class="field"><label>Virtual stake (USD)</label><input id="paperStake" type="number" min="1" step="1" value="10"></div>
        </div>
        <button id="paperOpen" class="btn-primary">＋ Open paper position</button>
        <div id="paperMessage" style="font:11px var(--mono);color:var(--muted);margin-top:9px;">Scan markets first to load candidates.</div>
        <div style="font-size:12px;font-weight:700;margin:16px 0 8px;">Open positions</div><div id="paperOpenList"></div>
        <div style="font-size:12px;font-weight:700;margin:16px 0 8px;">Closed positions</div><div id="paperClosedList"></div>
        <button id="paperReset" class="btn-ghost" style="margin-top:10px;">Reset virtual account</button>
      </div>`);
    $('paperOpen')?.addEventListener('click',openPaper);
    $('paperReset')?.addEventListener('click',resetPaper);
    renderPaper();
  }
  function updatePaperCandidates(rows){
    paper.rows=rows||[];
    const select=$('paperCandidate');if(!select)return;
    const previous=select.value;
    select.innerHTML=paper.rows.map((r,i)=>'<option value="'+i+'">'+esc(r.name||r.symbol||'Candidate')+' · '+esc(r.signal||'WATCH')+' · '+(Number(r.price)>0?fmt(r.price):'no price')+'</option>').join('')||'<option value="">No candidates — scan first</option>';
    if(previous&&paper.rows[Number(previous)])select.value=previous;
    refreshPaperMarks();
  }
  function openPaper(){
    const i=Number($('paperCandidate')?.value),r=paper.rows[i],stake=Number($('paperStake')?.value),side=$('paperSide')?.value;
    if(!r||!Number.isFinite(Number(r.price))||Number(r.price)<=0){$('paperMessage').textContent='Choose a scanner result with a valid live price.';return;}
    const reserved=paper.trades.filter(t=>t.status==='OPEN').reduce((a,t)=>a+t.stake,0);\n    if(!Number.isFinite(stake)||stake<=0||stake+reserved>paper.equity){$('paperMessage').textContent='Stake must be positive and total open stakes cannot exceed virtual equity.';return;}
    const trade={id:Date.now().toString(36)+Math.random().toString(36).slice(2,7),symbol:r.name||r.symbol,side,entry:Number(r.price),mark:Number(r.price),stake,openedAt:Date.now(),status:'OPEN'};
    paper.trades.unshift(trade);savePaper();renderPaper();
    $('paperMessage').textContent='Paper position opened at '+fmt(trade.entry)+'. No real order was sent.';
    log('Paper '+side+' opened: '+trade.symbol,'good');
  }
  function refreshPaperMarks(){
    paper.trades.filter(t=>t.status==='OPEN').forEach(t=>{
      const match=paper.rows.find(r=>(r.name||r.symbol)===t.symbol);
      if(match&&Number(match.price)>0)t.mark=Number(match.price);
    });
    savePaper();renderPaper();
  }
  function closePaper(id){
    const t=paper.trades.find(x=>x.id===id&&x.status==='OPEN');if(!t)return;
    const move=(t.mark-t.entry)/t.entry*(t.side==='LONG'?1:-1);
    t.pnl=t.stake*move;t.status='CLOSED';t.closedAt=Date.now();
    paper.equity+=t.pnl;savePaper();renderPaper();
    log('Paper position closed: '+t.symbol+' · '+money(t.pnl),'info');
  }
  function renderPaper(){
    if(!$('brainPaperCard'))return;
    const closed=paper.trades.filter(t=>t.status==='CLOSED'),wins=closed.filter(t=>t.pnl>0).length,net=closed.reduce((a,t)=>a+t.pnl,0);
    $('paperEquity').textContent=money(paper.equity);$('paperPnl').textContent=money(net);$('paperWin').textContent=closed.length?Math.round(wins/closed.length*100)+'%':'—';
    $('paperOpenList').innerHTML=paper.trades.filter(t=>t.status==='OPEN').map(t=>{const move=(t.mark-t.entry)/t.entry*(t.side==='LONG'?1:-1),u=t.stake*move;return '<div class="jrow" style="margin:0 0 7px;"><span><b>'+esc(t.symbol)+'</b><br><span style="color:var(--muted);font-size:10px;">'+t.side+' · Entry '+fmt(t.entry)+' · Mark '+fmt(t.mark)+' · Unrealized '+money(u)+'</span></span><button class="copy-btn" data-paper-close="'+t.id+'">Close</button></div>';}).join('')||'<div class="news-empty">No open paper positions.</div>';
    $('paperClosedList').innerHTML=closed.slice(0,8).map(t=>'<div class="jrow"><span>'+esc(t.symbol)+' · '+t.side+'</span><span class="res '+(t.pnl>=0?'WIN':'LOSS')+'">'+money(t.pnl)+'</span></div>').join('')||'<div class="news-empty">No closed positions yet.</div>';
    $('paperOpenList').querySelectorAll('[data-paper-close]').forEach(b=>b.addEventListener('click',()=>closePaper(b.dataset.paperClose)));
  }
  function resetPaper(){
    if(!confirm('Reset the virtual account and erase all paper trades?'))return;
    paper.trades=[];paper.equity=100;savePaper();renderPaper();$('paperMessage').textContent='Virtual account reset to $100.00.';
  }

  function init(){
    if(!$('brainView'))return;
    $('brainTokens')?.addEventListener('click',()=>setMode('tokens'));
    $('brainMarkets')?.addEventListener('click',()=>setMode('markets'));
    $('brainScan')?.addEventListener('click',runScan);
    $('brainSize')?.addEventListener('click',sizePosition);
    $('brainExecutor')?.addEventListener('click',()=>{setStatus('Execution locked. Connect a supported exchange and complete demo validation first.');log('Execution request blocked — demo execution is not integrated yet','bad');});
    $('brainLogClear')?.addEventListener('click',()=>{state.log=[];if($('brainLog'))$('brainLog').innerHTML='';});
    setMode('tokens');
    try{const saved=JSON.parse(localStorage.getItem('tyga-brain-log')||'[]');if(Array.isArray(saved))state.log=saved.slice(0,30);}catch(_){}
    log('Trading Brain ready · read-only data mode');
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();