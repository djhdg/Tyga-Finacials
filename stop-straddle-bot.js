/* Tyga Financials — Stop Straddle bot.
 * Native tick-triggered implementation of the supplied Pine strategy.
 * Safety: demo accounts only; no real-money execution path.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const state = {
    running:false, armed:false, symbol:null, pipSize:null, lastPrice:null,
    upper:null, lower:null, armBar:null, barKey:null, lastBarKey:null,
    position:null, trail:null, subscription:false, subscriptionId:null, socket:null,
    expiryBars:12, entryDist:100, slTicks:200, tpTicks:400,
    trailStart:200, trailDist:150, useTrail:true, useTime:false,
    startHour:8, endHour:20, stake:1, multiplier:30,
    log:[]
  };
  const log = message => {
    state.log.unshift(new Date().toLocaleTimeString()+' — '+message);
    state.log = state.log.slice(0,12);
    render();
  };
  const setStatus = message => { if($('ssStatus')) $('ssStatus').textContent=message; };
  const num = (id, fallback) => {
    const n=Number($(id)?.value);
    return Number.isFinite(n) ? n : fallback;
  };
  const connected = () => !!(derivExec?.authorized && tradingWs?.readyState===1);
  const demoOnly = () => !!(derivExec?.accountInfo?.is_virtual);
  const granularity = () => Math.max(1,Number(currentGranularity)||60);
  const inTimeWindow = epoch => {
    if(!state.useTime) return true;
    const h=new Date(epoch*1000).getUTCHours();
    return state.startHour<state.endHour ? h>=state.startHour&&h<state.endHour : h>=state.startHour||h<state.endHour;
  };
  function readSettings(){
    state.entryDist=Math.max(1,num('ssEntry',100));
    state.slTicks=Math.max(1,num('ssSL',200));
    state.tpTicks=Math.max(0,num('ssTP',400));
    state.expiryBars=Math.max(0,Math.floor(num('ssExpiry',12)));
    state.trailStart=Math.max(1,num('ssTrailStart',200));
    state.trailDist=Math.max(1,num('ssTrailDist',150));
    state.useTrail=$('ssUseTrail')?.checked!==false;
    state.useTime=$('ssUseTime')?.checked===true;
    state.startHour=Math.min(23,Math.max(0,num('ssStart',8)));
    state.endHour=Math.min(23,Math.max(0,num('ssEnd',20)));
    state.stake=Math.max(.35,num('ssStake',1));
    state.multiplier=Math.max(1,Math.floor(num('ssMultiplier',30)));
  }
  function render(){
    const price=state.lastPrice;
    if($('ssPrice')) $('ssPrice').textContent=price==null?'Waiting for tick…':String(price);
    if($('ssLevels')) $('ssLevels').textContent=state.armed
      ? 'BUY STOP '+state.upper+'  |  SELL STOP '+state.lower
      : state.position ? state.position.side+' position active' : 'Not armed';
    if($('ssPosition')) $('ssPosition').textContent=state.position
      ? state.position.side+' · entry '+state.position.entry+' · SL '+state.position.stop+' · TP '+(state.position.target??'OFF')+' · trail '+(state.position.trail||'OFF')
      : 'No open bot position';
    if($('ssLog')) $('ssLog').innerHTML=state.log.map(x=>'<div class="log-row">'+x.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))+'</div>').join('');
    if($('ssStart')) $('ssStart').disabled=state.running;
    if($('ssStop')) $('ssStop').disabled=!state.running;
  }
  function socket(){return tradingWs&&tradingWs.readyState===1?tradingWs:null;}
  function arm(price,epoch){
    if(state.position||state.armed||!inTimeWindow(epoch)) return;
    const step=state.pipSize||Math.pow(10,-(Number(decimalsFor?.(state.symbol))||2));
    state.upper=price+state.entryDist*step;
    state.lower=price-state.entryDist*step;
    state.armBar=Math.floor(epoch/granularity());
    state.armed=true;
    log('Straddle armed around '+price+'; waiting for either stop level.');
  }
  function openMultiplier(side,price){
    const ws=socket();
    if(!ws||!connected()||!demoOnly()){setStatus('Connect a DEMO Deriv account before arming the bot.');state.running=false;render();return;}
    const call=side==='LONG'?'BUY':'SELL';
    const req={buy:'1',price:state.stake,parameters:{
      amount:state.stake,basis:'stake',contract_type:side==='LONG'?'MULTUP':'MULTDOWN',
      currency:'USD',multiplier:state.multiplier,symbol:state.symbol
    }};
    lastTradeContext={type:'multiplier',symbol:state.symbol,source:'stop-straddle'};
    window.__tygaStopStraddlePending={side,triggerPrice:price,slTicks:state.slTicks,tpTicks:state.tpTicks,trailStart:state.trailStart,trailDist:state.trailDist,useTrail:state.useTrail,pipSize:state.pipSize};
    ws.send(JSON.stringify(req));
    state.armed=false;
    state.position={side,entry:price,stop:side==='LONG'?price-state.slTicks*state.pipSize:price+state.slTicks*state.pipSize,target:state.tpTicks? (side==='LONG'?price+state.tpTicks*state.pipSize:price-state.tpTicks*state.pipSize):null,trail:null,contractId:null};
    log(call+' trigger at '+price+'; submitting demo multiplier proposal.');
  }
  function closePosition(reason){
    const ws=socket(),p=state.position;
    if(!p||!p.contractId||!ws||p.closing)return;
    p.closing=true;
    ws.send(JSON.stringify({sell:p.contractId,price:0}));
    log('Exit requested: '+reason);
  }
  function onTick(tick){
    if(!state.running||!tick||tick.symbol!==state.symbol)return;
    const price=Number(tick.quote),epoch=Number(tick.epoch);
    if(!Number.isFinite(price)||!Number.isFinite(epoch))return;
    state.lastPrice=price;
    if(Number.isFinite(Number(tick.pip_size))&&Number(tick.pip_size)>0)state.pipSize=Number(tick.pip_size);
    if(!state.pipSize)state.pipSize=Math.pow(10,-(Number(decimalsFor?.(state.symbol))||2));
    const barKey=Math.floor(epoch/granularity());
    if(state.lastBarKey!==barKey){
      state.lastBarKey=barKey;
      if(state.armed&&state.expiryBars>0&&barKey-state.armBar>=state.expiryBars){
        const ws=socket();
        if(ws){ if(state.subscribedBuyId)ws.send(JSON.stringify({forget:state.subscribedBuyId})); if(state.subscribedSellId)ws.send(JSON.stringify({forget:state.subscribedSellId}));}
        state.armed=false;log('Pending straddle expired after '+state.expiryBars+' bars.');
      }
      if(!state.armed&&!state.position)arm(price,epoch);
    }
    if(state.armed&&!state.position){
      if(price>=state.upper){log('Buy stop triggered; opposite sell stop cancelled (OCO).');openMultiplier('LONG',price);}
      else if(price<=state.lower){log('Sell stop triggered; opposite buy stop cancelled (OCO).');openMultiplier('SHORT',price);}
    }
    const p=state.position;
    if(p&&p.contractId){
      const move=(price-p.entry)*(p.side==='LONG'?1:-1)/state.pipSize;
      if(state.useTrail&&move>=state.trailStart){
        const candidate=p.side==='LONG'?price-state.trailDist*state.pipSize:price+state.trailDist*state.pipSize;
        p.trail=p.trail==null?candidate:(p.side==='LONG'?Math.max(p.trail,candidate):Math.min(p.trail,candidate));
      }
      const activeStop=p.trail==null?p.stop:(p.side==='LONG'?Math.max(p.stop,p.trail):Math.min(p.stop,p.trail));
      if((p.side==='LONG'&&price<=activeStop)||(p.side==='SHORT'&&price>=activeStop)){closePosition('stop loss / trailing stop');}
      else if(p.target!=null&&((p.side==='LONG'&&price>=p.target)||(p.side==='SHORT'&&price<=p.target))){closePosition('take profit');}
    }
    render();
  }
  function attach(){
    const ws=socket();if(!ws||ws===state.socket)return;
    state.socket=ws;
    ws.addEventListener('message',ev=>{
      let data;try{data=JSON.parse(ev.data)}catch(_){return}
      if(data.msg_type==='tick'&&data.tick){state.subscriptionId=data.subscription?.id||state.subscriptionId;onTick(data.tick);}
      if(data.msg_type==='buy'&&window.__tygaStopStraddlePending){
        const pending=window.__tygaStopStraddlePending;
        if(data.error){state.position=null;state.running=false;setStatus('Buy rejected: '+(data.error.message||'Deriv error'));log('Entry rejected: '+(data.error.message||'unknown error'));delete window.__tygaStopStraddlePending;render();return;}
        const buy=data.buy||{};
        if(buy.contract_id){
          state.position={side:pending.side,entry:pending.triggerPrice,stop:pending.side==='LONG'?pending.triggerPrice-pending.slTicks*pending.pipSize:pending.triggerPrice+pending.slTicks*pending.pipSize,target:pending.tpTicks? (pending.side==='LONG'?pending.triggerPrice+pending.tpTicks*pending.pipSize:pending.triggerPrice-pending.tpTicks*pending.pipSize):null,trail:null,contractId:buy.contract_id};
          ws.send(JSON.stringify({proposal_open_contract:1,contract_id:buy.contract_id,subscribe:1}));
          log('Demo contract opened: '+buy.contract_id);
          delete window.__tygaStopStraddlePending;render();
        }
      }
      if(data.msg_type==='proposal_open_contract'&&data.proposal_open_contract){
        const c=data.proposal_open_contract;
        if(state.position&&String(c.contract_id)===String(state.position.contractId)&&c.is_sold){
          log('Contract settled. P/L '+Number(c.profit||0).toFixed(2));
          state.position=null;state.armed=false;
          if(state.running&&state.lastPrice!=null)arm(state.lastPrice,Math.floor(Date.now()/1000));
          render();
        }
      }
      if(data.msg_type==='sell'&&data.error){if(state.position)state.position.closing=false;setStatus('Exit request failed: '+data.error.message);}
      if(data.msg_type==='sell'&&!data.error){state.position=null;state.armed=false;log('Demo contract close confirmed by Deriv.');render();}
    });
  }
  function start(){
    readSettings();
    if(!connected()){setStatus('Deriv is not connected. Connect a DEMO account first.');return;}
    if(!demoOnly()){setStatus('Safety lock: this bot is restricted to DEMO accounts.');return;}
    if(!currentSymbol){setStatus('Select a market first.');return;}
    state.symbol=currentSymbol;
    state.pipSize=null;state.subscriptionId=null;
    state.running=true;state.armed=false;state.position=null;state.lastPrice=null;state.lastBarKey=null;
    attach();
    const ws=socket();if(!ws){state.running=false;setStatus('Deriv WebSocket is unavailable.');return;}
    ws.send(JSON.stringify({ticks:state.symbol,subscribe:1}));
    state.subscription=true;
    setStatus('DEMO ONLY · monitoring '+state.symbol+' live ticks.');
    log('Bot started on '+state.symbol+' (DEMO only).');
    render();
  }
  function stop(){
    state.running=false;state.armed=false;
    const ws=socket();
    if(ws&&state.subscriptionId)ws.send(JSON.stringify({forget:state.subscriptionId}));
    state.subscription=false;
    setStatus(state.position?'Stopped monitoring. Existing contract is not auto-closed.':'Bot stopped.');
    log('Bot stopped. Any open contract must be managed separately.');
    render();
  }
  function bind(){
    if(!$('ssStart'))return false;
    $('ssStart').onclick=()=>{if(!confirm('Start Stop Straddle on the connected DEMO account only? No real-money accounts are allowed.'))return;start();};
    $('ssStop').onclick=stop;
    $('ssUseTrail').onchange=readSettings;
    $('ssUseTime').onchange=readSettings;
    render();return true;
  }
  const observer=new MutationObserver(()=>{if(bind())observer.disconnect();});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{bind();observer.observe(document.documentElement,{childList:true,subtree:true});},{once:true});
  else {bind();observer.observe(document.documentElement,{childList:true,subtree:true});}
  window.TygaStopStraddle={start,stop,state};
})();
