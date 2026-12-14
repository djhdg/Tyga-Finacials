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
    const snapshot='Market: '+market+'\nTimeframe: '+(timeframe||'Not specified')+'\nUser-provided / connected snapshot:\n'+context;
    const specialistPayload=await ask(model,[
      {role:'system',content:'You are a panel of nine independent Tyga Financials market specialists. Produce one report for each exact agent ID in this list: '+AGENTS.map(a=>a[0]).join(', ')+'. Follow each specialist scope exactly. Return JSON with key specialists, an array of nine objects. Each object must contain id, name, stance (BUY, SELL, WAIT, NOT_APPLICABLE), confidence (0-100 analysis quality, not win probability), summary (max 70 words), evidence (array max 4), risks (array max 3), missingData (array). Do not invent prices, news or backtest results. If evidence is insufficient use WAIT. Scopes: '+AGENTS.map(([id,name,scope])=>id+': '+name+' — '+scope).join(' | ')},
      {role:'user',content:snapshot}
    ]);
    const byId=new Map((specialistPayload.specialists||[]).map(x=>[x.id,x]));
    const specialistResults=AGENTS.map(([id,name])=>({id,name,stance:'WAIT',confidence:0,summary:'No report returned for this specialist.',evidence:[],risks:[],missingData:['Specialist report missing'],...(byId.get(id)||{})}));
    stage = 'master_analysis';
    const master=await ask(model,[
      {role:'system',content:'You are TYGA MASTER AI, chief market-intelligence coordinator. Reconcile the nine specialist reports, identify agreement and disagreement, prioritize verified evidence, reject unsupported claims, and give a cautious unified assessment. Do not turn consensus into certainty. Return JSON with keys: decision (BUY, SELL, WAIT, or NOT_APPLICABLE), confidence (0-100 analysis-quality score, not win probability), executiveSummary (max 120 words), consensus (array), disagreements (array), keyRisks (array), nextChecks (array), specialistCount (number). If evidence is inadequate, decision must be WAIT. Never execute trades.'},
      {role:'user',content:JSON.stringify({snapshot,specialists:specialistResults})}
    ]);
    return res.status(200).json({ok:true,market,timeframe,model,generatedAt:new Date().toISOString(),specialists:specialistResults,master});
  } catch(error) {
    const status=error.statusCode||500;
    const message = status === 401 ? error.message : (error.message || 'Unexpected agent analysis failure');
    console.error('[ai-agents]', { stage: error.stage || stage, status, message });
    return res.status(status).json({ok:false,stage:error.stage||stage,error:message});
  }
}
