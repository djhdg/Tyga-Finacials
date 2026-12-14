/* Tyga Financials — user-scoped Composio account connections. */
(() => {
  'use strict';
  function currentUser(){
    return window.firebase && firebase.auth && firebase.auth().currentUser;
  }
  async function request(path, method='GET', body){
    const user=currentUser();
    if(!user)throw new Error('Sign in to Tyga first.');
    const token=await user.getIdToken();
    const response=await fetch(path,{
      method,
      headers:{'Authorization':`Bearer ${token}`,'Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{})
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw new Error(data.error||'Composio request failed.');
    return data;
  }
  function mount(){
    if(document.getElementById('tygaComposioButton'))return;
    const style=document.createElement('style');
    style.textContent=`
      #tygaComposioButton{position:fixed;right:16px;bottom:138px;z-index:9998;border:1px solid var(--line,#362C5C);background:#635BFF;color:#fff;border-radius:12px;padding:10px 13px;font:700 12px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)}
      #tygaComposioPanel{position:fixed;right:16px;bottom:192px;width:min(340px,calc(100vw - 32px));z-index:10000;background:var(--panel,#161331);color:var(--text,#F3F0FF);border:1px solid var(--line,#362C5C);border-radius:16px;padding:16px;box-shadow:0 16px 40px rgba(0,0,0,.35);display:none}
      #tygaComposioPanel h3{margin:0 0 6px;font-size:15px}.tc-sub{font-size:11px;color:var(--muted,#8D84B8);line-height:1.45;margin-bottom:12px}
      #tygaComposioStatus{font-size:11px;min-height:18px;margin:10px 0;color:var(--muted,#8D84B8)}
      #tygaComposioPanel button{padding:10px 12px;border-radius:9px;border:0;background:#635BFF;color:#fff;font-weight:700;width:100%;cursor:pointer}
      #tygaComposioPanel a{color:#A99FFF;word-break:break-all;font-size:11px}
    `;
    document.head.appendChild(style);
    const button=document.createElement('button');
    button.id='tygaComposioButton';button.type='button';button.textContent='✦ Connect Apps';
    const panel=document.createElement('div');panel.id='tygaComposioPanel';
    panel.innerHTML=`<h3>Connected Apps</h3><div class="tc-sub">Connect your Gmail account through Composio. Each Tyga account gets its own isolated connection. More app actions can be enabled as workflows are added.</div><div id="tygaComposioStatus">Checking connection…</div><button id="tygaComposioConnect" type="button">Connect Gmail</button><div id="tygaComposioLink" style="margin-top:10px"></div>`;
    document.body.append(button,panel);
    button.onclick=()=>{panel.style.display=panel.style.display==='block'?'none':'block';refresh();};
    document.getElementById('tygaComposioConnect').onclick=async()=>{
      const status=document.getElementById('tygaComposioStatus');
      const link=document.getElementById('tygaComposioLink');
      status.textContent='Preparing secure Gmail connection…';link.textContent='';
      try{
        const data=await request('/api/composio/connect','POST',{toolkit:'gmail'});
        if(data.connected){status.textContent='Gmail is already connected.';return;}
        const a=document.createElement('a');a.href=data.redirectUrl;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Open secure Composio connection';
        link.appendChild(a);status.textContent='Complete the Google authorization in the new page, then refresh this panel.';
      }catch(e){status.textContent=e.message;}
    };
    async function refresh(){
      const status=document.getElementById('tygaComposioStatus');
      try{const data=await request('/api/composio/status');status.textContent=data.connected?'Gmail connected.':'Gmail not connected yet.';}
      catch(e){status.textContent=e.message;}
    }
    if(new URLSearchParams(location.search).get('composio')==='connected'){
      panel.style.display='block';refresh();
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
})();
