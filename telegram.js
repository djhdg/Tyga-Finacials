/* Tyga Financials — Telegram signal notifications.
 * Bot credentials stay server-side in TELEGRAM_BOT_TOKEN.
 * Only the user's non-secret chat ID and notification preference are stored locally.
 */
(() => {
  'use strict';
  const KEY = 'tygaTelegramConfigV2';
  const LAST = 'tygaTelegramLastSignalV2';
  try { localStorage.removeItem('tygaTelegramConfigV1'); } catch {}
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));

  const style = document.createElement('style');
  style.textContent = `
    #tygaTelegramBtn{position:fixed;right:16px;bottom:88px;z-index:9999;border:1px solid var(--line,#362C5C);background:#229ED9;color:#fff;border-radius:12px;padding:10px 13px;font:700 12px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)}
    #tygaTelegramPanel{position:fixed;right:16px;bottom:142px;width:min(360px,calc(100vw - 32px));z-index:10000;background:var(--panel,#161331);color:var(--text,#F3F0FF);border:1px solid var(--line,#362C5C);border-radius:16px;padding:16px;box-shadow:0 16px 40px rgba(0,0,0,.35);display:none}
    #tygaTelegramPanel h3{margin:0 0 6px;font-size:15px}.tg-sub{font-size:11px;color:var(--muted,#8D84B8);margin-bottom:12px;line-height:1.45}
    .tg-field{margin:8px 0}.tg-field label{display:block;font-size:10px;color:var(--muted,#8D84B8);margin-bottom:4px}.tg-field input{width:100%;box-sizing:border-box;padding:10px;border-radius:9px;border:1px solid var(--line,#362C5C);background:var(--panel-hi,#211C42);color:var(--text,#F3F0FF)}
    .tg-row{display:flex;gap:8px;margin-top:10px}.tg-row button{flex:1;padding:10px;border-radius:9px;border:1px solid var(--line,#362C5C);font-weight:700;cursor:pointer}.tg-save{background:#229ED9;color:#fff;border-color:#229ED9!important}.tg-test{background:transparent;color:var(--text,#F3F0FF)}
    #tygaTelegramStatus{font-size:10px;margin-top:9px;min-height:14px;color:var(--muted,#8D84B8)}
  `;
  document.head.appendChild(style);

  function createUI(){
    if(document.getElementById('tygaTelegramBtn')) return;
    const btn=document.createElement('button');
    btn.id='tygaTelegramBtn';btn.type='button';btn.textContent='✈ Telegram';
    const panel=document.createElement('div');panel.id='tygaTelegramPanel';
    panel.innerHTML=`<h3>Telegram Signals</h3><div class="tg-sub">Your bot token is kept in the server environment. Add your Telegram chat ID below; create a chat with your bot and send it a message first.</div>
      <div class="tg-field"><label>TELEGRAM CHAT ID</label><input id="tgChatId" autocomplete="off" placeholder="123456789 or -1001234567890" /></div>
      <div class="tg-row"><button class="tg-test" id="tgTest">Send test</button><button class="tg-save" id="tgSave">Save & enable</button></div>
      <div id="tygaTelegramStatus"></div>`;
    document.body.append(btn,panel);
    const cfg=load();document.getElementById('tgChatId').value=cfg.chatId||'';
    btn.onclick=()=>{panel.style.display=panel.style.display==='block'?'none':'block';};
    document.getElementById('tgSave').onclick=()=>{
      const chatId=document.getElementById('tgChatId').value.trim();
      if(!/^-?\d+$/.test(chatId)){setStatus('Enter a valid Telegram chat ID.',true);return;}
      save({chatId,enabled:true});setStatus('Chat ID saved. Checking Telegram connection…');
      send('Tyga Financials test message — Telegram alerts are enabled.').then(()=>setStatus('Telegram connection verified.')).catch(e=>setStatus(e.message,true));
    };
    document.getElementById('tgTest').onclick=()=>{
      const chatId=document.getElementById('tgChatId').value.trim();
      if(!/^-?\d+$/.test(chatId)){setStatus('Enter a valid Telegram chat ID.',true);return;}
      save({...load(),chatId});
      send('Tyga Financials test message — Telegram connection is working.',true).then(()=>setStatus('Test message sent.')).catch(e=>setStatus(e.message,true));
    };
  }
  function setStatus(msg,error=false){
    const el=document.getElementById('tygaTelegramStatus');
    if(el){el.textContent=msg;el.style.color=error?'var(--sell,#FF4768)':'var(--buy,#2FE6A6)';}
  }
  async function send(text, allowDisabled=false){
    const cfg=load();
    if((!cfg.enabled&&!allowDisabled)||!cfg.chatId)throw new Error('Save a Telegram chat ID first.');
    const user=window.firebase&&firebase.auth&&firebase.auth().currentUser;
    if(!user)throw new Error('Sign in to Tyga before sending Telegram alerts.');
    const idToken=await user.getIdToken();
    const response=await fetch('/api/telegram/send',{
      method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${idToken}`},
      body:JSON.stringify({chatId:cfg.chatId,text:String(text||'').slice(0,4000)})
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok||!result.ok)throw new Error(result.error||'Telegram notification failed.');
    return result;
  }
  function getSignalText(){
    const candidates=[...document.querySelectorAll('.hero,.verdict,.signal-card,.signal,.signal-panel')];
    for(const el of candidates){
      const t=(el.innerText||'').replace(/\s+/g,' ').trim();
      if(/\b(BUY|SELL)\b/i.test(t)&&t.length<1800)return t;
    }
    return '';
  }
  let lastSeen=localStorage.getItem(LAST)||'', sending=false;
  async function check(){
    const t=getSignalText();if(!t||sending)return;
    if(!/\b(BUY|SELL)\b/i.test(t))return;
    const key=t.slice(0,1500);if(key===lastSeen)return;
    const cfg=load();if(!cfg.enabled||!cfg.chatId)return;
    sending=true;
    try{
      await send(`TYGA FINANCIALS SIGNAL\n\n${key}`);
      lastSeen=key;localStorage.setItem(LAST,key);
    }catch(e){setStatus(e.message,true);}
    finally{sending=false;}
  }
  function start(){createUI();setInterval(check,3000);setTimeout(check,2500);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
