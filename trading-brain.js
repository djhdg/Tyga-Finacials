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