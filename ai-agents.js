/* Tyga Financials — 9 specialist agents + Master AI control room. */
(()=>{
'use strict';
const agents=[
{id:'forex',name:'Forex Specialist',icon:'💱',scope:'Currency markets'},
{id:'crypto',name:'Crypto Specialist',icon:'₿',scope:'Digital assets'},
{id:'synthetics',name:'Synthetics Specialist',icon:'📉',scope:'Deriv synthetic indices'},
{id:'gold',name:'Gold Specialist',icon:'🥇',scope:'XAUUSD and precious metals'},
{id:'commodities',name:'Commodities Specialist',icon:'🛢️',scope:'Energy and raw materials'},
{id:'indices',name:'Indices Specialist',icon:'📊',scope:'Global equity indices'},
{id:'backtest',name:'Strategy Tester',icon:'🧪',scope:'Historical backtesting'},
{id:'news',name:'News Specialist',icon:'📰',scope:'Macro and event risk'},
{id:'optimizer',name:'Strategy Optimizer',icon:'⚙️',scope:'Robustness and validation'}
];
let latest=null,selected='master';
const $=id=>document.getElementById(id);
function mount(){
 if($('view-agents'))return;
 const nav=$('bottomNav');if(!nav)return;
 const tab=document.createElement('button');tab.className='nav-item';tab.dataset.view='agents';tab.innerHTML='<span class="ic">🤖</span>Agents';nav.insertBefore(tab,nav.querySelector('[data-view="news"]'));
 const view=document.createElement('section');view.className='view';view.id='view-agents';
 view.innerHTML=`
 <div style="padding:18px 16px 110px;max-width:1000px;margin:auto">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px"><div><div class="section-label" style="margin:0">TYGA INTELLIGENCE NETWORK</div><h2 style="margin:5px 0;font-size:22px">AI Command Centre</h2></div><span id="agentStatus" class="badge" style="border:1px solid var(--line);padding:6px 9px;border-radius:20px;color:var(--wait)">● SETUP REQUIRED</span></div>
  <div class="acct-card" style="border-color:var(--gold);background:linear-gradient(135deg,var(--panel),rgba(234,192,105,.08))">
   <div style="font-size:11px;color:var(--gold);font-weight:800;letter-spacing:1.4px">MASTER AI · TYGA COMMAND</div><h3 style="margin:7px 0">Chief Intelligence Coordinator</h3><p style="font-size:12px;color:var(--muted);line-height:1.5;margin:0">Delegates analysis to all nine specialists, compares evidence and produces one consolidated assessment. It does not place trades.</p>
   <div id="masterResult" style="margin-top:12px;font-size:12px;color:var(--muted)">No team analysis run yet.</div>
  </div>
  <div class="section-label">SPECIALIST NETWORK · 9 AGENTS</div>
  <div id="agentGrid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px"></div>
  <div class="section-label">RUN TEAM ANALYSIS</div>
  <div class="acct-card">
   <div class="field"><label>Market / instrument</label><input id="agentMarket" placeholder="e.g. XAUUSD, BTCUSDT, Volatility 75"></div>
   <div class="field"><label>Timeframe</label><select id="agentTimeframe" style="width:100%;padding:11px;border-radius:9px;border:1px solid var(--line);background:var(--panel-hi);color:var(--text)"><option>5m</option><option>15m</option><option>1h</option><option>4h</option><option>1d</option></select></div>
   <div class="field"><label>Market snapshot / chart observations / news context</label><textarea id="agentContext" rows="5" maxlength="12000" placeholder="Paste current price, OHLC candles, market structure, liquidity levels, chart observations, and any verified news. Do not paste passwords or API keys." style="width:100%;padding:11px;border-radius:9px;border:1px solid var(--line);background:var(--panel-hi);color:var(--text);resize:vertical"></textarea></div>
   <button id="agentRun" class="btn-primary" type="button">🤖 Run all 9 specialists + Master AI</button>
   <p style="font-size:10.5px;color:var(--muted);line-height:1.5;margin:10px 0 0">This first release runs on demand against the context supplied here. Always-on background monitoring requires the AI Gateway key, persistent market-data storage and a scheduled worker to be configured.</p>
  </div>
  <div class="section-label">SPECIALIST REPORTS</div><div id="agentReports"><div class="acct-card" style="color:var(--muted);font-size:12px">Reports will appear here after a successful team run.</div></div>
 </div>`;
 const app=$('app');app.appendChild(view);
 tab.addEventListener('click',()=>{
  document.querySelectorAll('.nav-item').forEach(x=>x.classList.remove('active'));
  document.querySelectorAll('.view').forEach(x=>x.classList.remove('active'));
  tab.classList.add('active');view.classList.add('active');
 });
 $('agentRun').addEventListener('click',runTeam);
 renderAgents();
}
function renderAgents(){
 $('agentGrid').innerHTML=agents.map(a=>'<div class="acct-card" style="padding:12px"><div style="display:flex;justify-content:space-between"><b>'+a.icon+' '+a.name+'</b><span style="color:var(--wait);font-size:10px">STANDBY</span></div><div style="font-size:10px;color:var(--muted);margin-top:5px">'+a.scope+'</div></div>').join('');
}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function runTeam(){
 const market=$('agentMarket').value.trim(),context=$('agentContext').value.trim(),timeframe=$('agentTimeframe').value,btn=$('agentRun');
 if(!market||!context){alert('Enter a market and a current market snapshot first.');return;}
 const user=window.firebase&&firebase.auth&&firebase.auth().currentUser;
 if(!user){alert('Sign in to run the AI team.');return;}
 btn.disabled=true;btn.textContent='⏳ Specialists analysing in parallel…';$('agentStatus').textContent='● ANALYSING';$('agentStatus').style.color='var(--wait)';
 $('masterResult').textContent='Nine specialists are reviewing the supplied context. Master AI will reconcile their reports.';
 try{
  const token=await user.getIdToken();
  const r=await fetch('/api/ai-agents/analyze',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({market,timeframe,context})});
  const data=await r.json();if(!r.ok||!data.ok)throw new Error(data.error||'Analysis request failed.');
  latest=data;$('agentStatus').textContent='● TEAM COMPLETE';$('agentStatus').style.color='var(--buy)';
  const m=data.master;
  $('masterResult').innerHTML='<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b style="font-size:17px;color:var(--text)">'+esc(m.decision||'WAIT')+'</b><span style="font-size:10px;color:var(--muted)">Analysis quality: '+esc(m.confidence??'—')+'/100</span></div><p style="line-height:1.55;color:var(--text)">'+esc(m.executiveSummary||'')+'</p><div style="font-size:11px;color:var(--muted)">'+(m.consensus||[]).map(x=>'• '+esc(x)).join('<br>')+'</div>';
  $('agentReports').innerHTML=data.specialists.map(a=>'<div class="acct-card" style="margin-bottom:9px"><div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(a.name)+'</b><b style="font-size:11px;color:'+(a.stance==='BUY'?'var(--buy)':a.stance==='SELL'?'var(--sell)':'var(--wait)')+'">'+esc(a.stance||'WAIT')+'</b></div><p style="font-size:12px;line-height:1.5">'+esc(a.summary||'')+'</p><div style="font-size:10px;color:var(--muted)">Evidence: '+(a.evidence||[]).map(esc).join(' · ')+'</div>'+(a.missingData&&a.missingData.length?'<div style="font-size:10px;color:var(--wait);margin-top:5px">Missing: '+a.missingData.map(esc).join(' · ')+'</div>':'')+'</div>').join('');
 }catch(e){$('agentStatus').textContent='● OFFLINE / SETUP';$('agentStatus').style.color='var(--sell)';$('masterResult').textContent=e.message;alert(e.message);}
 finally{btn.disabled=false;btn.textContent='🤖 Run all 9 specialists + Master AI';}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
