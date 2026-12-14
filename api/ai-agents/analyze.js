import { verifyFirebaseUser } from '../../lib/verify-firebase-user.js';

const AGENTS = [
  ['forex','Forex Specialist','FX pairs, relative currency strength, session behavior, macro drivers, and multi-timeframe structure.'],
  ['crypto','Crypto Specialist','Digital assets, spot/perpetual market structure, liquidity, volatility, funding and cross-asset correlation.'],
  ['synthetics','Synthetics Specialist','Deriv synthetic indices only. Assess tick behavior, volatility regimes, swing structure and data limitations. Never assume exchange-market sessions.'],
  ['gold','Gold Specialist','XAUUSD, dollar and rates sensitivity, real yields, macro catalysts, liquidity pools and price structure.'],
  ['commodities','Commodities Specialist','Energy, metals and agricultural commodities; inventory/supply drivers, seasonality and contract context.'],
  ['indices','Indices Specialist','Equity indices, breadth, risk sentiment, major sessions, index constituents and macro catalysts.'],
  ['backtest','Strategy Backtesting Specialist','Design a reproducible historical test plan; demand out-of-sample data, costs, sample size, drawdown and benchmark comparisons. Never invent test results.'],
  ['news','News Specialist','Scheduled economic releases, central-bank decisions, geopolitical headlines and event risk. Clearly flag stale or unverified news.'],
  ['optimizer','Strategy Robustness Specialist','Challenge overfitting; propose walk-forward tests, parameter sensitivity, Monte Carlo and regime checks. Never claim optimization without data.']
];

const jsonOnly = 'Return valid JSON only with keys: stance (BUY, SELL, WAIT, or NOT_APPLICABLE), confidence (0-100; confidence in analysis quality, not win probability), summary (max 70 words), evidence (array of max 4 short strings), risks (array of max 3 strings), missingData (array of strings). Do not invent prices, news, backtest statistics, or data. If evidence is insufficient, use WAIT and say what is missing. This is analysis, never an instruction to execute a trade.';


function intervalFor(tf) {
  const map = {'5m':'5m','15m':'15m','1h':'1h','4h':'4h','1d':'1d'};
  return map[tf] || '15m';
}
async function fetchMarketData(market, timeframe) {
  const symbol = market.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const tf = intervalFor(timeframe);
  // Binance spot candles are an exchange data source, suitable only for listed crypto pairs.
  if (/^[A-Z0-9]{2,}USDT$/.test(symbol)) {
    const url = 'https://api.binance.com/api/v3/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + tf + '&limit=60';
    const response = await fetch(url, {headers:{'Accept':'application/json'}});
    if (response.ok) {
      const rows = await response.json();
      if (Array.isArray(rows) && rows.length >= 10) {
        const candles = rows.map(x=>({time:new Date(x[0]).toISOString(),open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5]}));
        const last = candles[candles.length-1];
        const highs=candles.slice(0,-1).map(x=>x.high), lows=candles.slice(0,-1).map(x=>x.low);
        return {status:'verified',source:'Binance Spot REST API',instrument:symbol,timeframe:tf,receivedAt:new Date().toISOString(),lastPrice:last.close,lastCandle:last,recentHigh:Math.max(...highs),recentLow:Math.min(...lows),candles};
      }
    }
  }
  // Yahoo continuous gold futures is only a proxy; never label it as spot XAUUSD.
  if (['XAUUSD','GOLD','GC'].includes(symbol)) {
    const url='https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=5d&interval=15m';
    const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0','Accept':'application/json'}});
    if(response.ok){
      const payload=await response.json(), result=payload.chart?.result?.[0];
      const q=result?.indicators?.quote?.[0], ts=result?.timestamp||[];
      const candles=ts.map((t,i)=>({time:new Date(t*1000).toISOString(),open:q.open?.[i],high:q.high?.[i],low:q.low?.[i],close:q.close?.[i],volume:q.volume?.[i]})).filter(x=>Number.isFinite(x.close));
      if(candles.length>=5){
        const last=candles[candles.length-1], prior=candles.slice(0,-1);
        return {status:'proxy',source:'Yahoo Finance COMEX Gold Futures (GC=F), not spot XAUUSD',instrument:'GC=F',timeframe:'15m',receivedAt:new Date().toISOString(),lastPrice:last.close,lastCandle:last,recentHigh:Math.max(...prior.map(x=>x.high).filter(Number.isFinite)),recentLow:Math.min(...prior.map(x=>x.low).filter(Number.isFinite)),candles:candles.slice(-60)};
      }
    }
  }
  return {status:'unavailable',source:null,instrument:market,reason:'No verified automatic feed is configured for this instrument. Supply broker/chart data; do not infer prices.'};
}
async function ask(model, messages) {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': 'Bearer ' + process.env.GROQ_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, temperature: 0.2, messages, response_format: { type: 'json_object' } })
  });
  if (!response.ok) {
    let detail = '';
    try {
      const payload = await response.json();
      detail = payload.error?.message || payload.message || payload.error || '';
      if (typeof detail !== 'string') detail = JSON.stringify(detail);
    } catch (_) {}
    const error = new Error('Groq API HTTP ' + response.status + (detail ? ': ' + String(detail).slice(0, 500) : ''));
    error.statusCode = response.status >= 400 && response.status < 500 ? 502 : 503;
    error.stage = 'ai_gateway';
    throw error;
  }
  const data = await response.json();
  const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) {
    const error = new Error('Groq API returned an empty response');
    error.stage = 'ai_gateway';
    throw error;
  }
  try { return JSON.parse(content); }
  catch (_) {
    const error = new Error('Groq API returned invalid JSON');
    error.stage = 'ai_gateway';
    throw error;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow','POST'); return res.status(405).json({ok:false,error:'Method not allowed'}); }
  let stage = 'authentication';
  try {
    await verifyFirebaseUser(req);
    if (!process.env.GROQ_API_KEY) return res.status(503).json({ok:false,configured:false,error:'Groq is not configured yet. Add GROQ_API_KEY in Vercel Project Settings → Environment Variables, then redeploy.'});
    const body=req.body||{};
    const market=String(body.market||'').trim().slice(0,80);
    const timeframe=String(body.timeframe||'').trim().slice(0,30);
    const context=String(body.context||'').trim().slice(0,12000);
    if (!market || !context) return res.status(400).json({ok:false,error:'Choose a market and provide a market snapshot or research context.'});
    stage = 'specialist_analysis';
    const model=process.env.GROQ_MODEL||'openai/gpt-oss-120b';
    stage = 'market_data';
    const marketData = await fetchMarketData(market, timeframe);
    const snapshot='Market: '+market+'\nTimeframe: '+(timeframe||'Not specified')+'\nUser-provided context (unverified unless sourced):\n'+context+'\n\nAUTOMATIC MARKET DATA (respect status/source):\n'+JSON.stringify(marketData);
    const specialistPayload=await ask(model,[
      {role:'system',content:'You are a panel of nine independent Tyga Financials market specialists. Produce one report for each exact agent ID in this list: '+AGENTS.map(a=>a[0]).join(', ')+'. Follow each specialist scope exactly. Return JSON with key specialists, an array of nine objects. Each object must contain id, name, stance (BUY, SELL, WAIT, NOT_APPLICABLE), confidence (0-100 analysis quality, not win probability), summary (max 70 words), evidence (array max 4), risks (array max 3), missingData (array). Do not invent prices, news or backtest results. Quote numerical price levels ONLY from the supplied snapshot or automatic market data. Label source and timestamp. If data status is unavailable, do not make price claims and use WAIT. If data status is proxy, explicitly label it a proxy and never call it spot XAUUSD. If evidence is insufficient use WAIT. Scopes: '+AGENTS.map(([id,name,scope])=>id+': '+name+' — '+scope).join(' | ')},
      {role:'user',content:snapshot}
    ]);
    const byId=new Map((specialistPayload.specialists||[]).map(x=>[x.id,x]));
    const specialistResults=AGENTS.map(([id,name])=>({id,name,stance:'WAIT',confidence:0,summary:'No report returned for this specialist.',evidence:[],risks:[],missingData:['Specialist report missing'],...(byId.get(id)||{})}));
    stage = 'master_analysis';
    const master=await ask(model,[
      {role:'system',content:'You are TYGA MASTER AI, chief market-intelligence coordinator. Reconcile the nine specialist reports, identify agreement and disagreement, prioritize verified evidence, reject unsupported claims, and give a cautious unified assessment. Do not turn consensus into certainty. Return JSON with keys: decision (BUY, SELL, WAIT, or NOT_APPLICABLE), confidence (0-100 analysis-quality score, not win probability), executiveSummary (max 120 words), consensus (array), disagreements (array), keyRisks (array), nextChecks (array), specialistCount (number). If evidence is inadequate, decision must be WAIT. BUY or SELL is forbidden unless the relevant market specialist has verified sourced price data and a directional setup; otherwise force WAIT. Never execute trades.'},
      {role:'user',content:JSON.stringify({snapshot,specialists:specialistResults})}
    ]);
    if (marketData.status === 'unavailable' && ['BUY','SELL'].includes(master.decision)) { master.decision='WAIT'; master.executiveSummary='Directional decision blocked: no verified automatic market feed is available for this instrument. '+(master.executiveSummary||''); master.keyRisks=[...(master.keyRisks||[]),'No verified automatic market data; directional signal blocked.']; }\n    return res.status(200).json({ok:true,market,timeframe,model,generatedAt:new Date().toISOString(),dataStatus:marketData.status,dataSource:marketData.source,marketData,specialists:specialistResults,master});
  } catch(error) {
    const status=error.statusCode||500;
    const message = status === 401 ? error.message : (error.message || 'Unexpected agent analysis failure');
    console.error('[ai-agents]', { stage: error.stage || stage, status, message });
    return res.status(status).json({ok:false,stage:error.stage||stage,error:message});
  }
}
