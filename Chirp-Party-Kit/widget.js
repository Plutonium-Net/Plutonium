(()=>{
  const layout="<main data-party-network aria-label=\"Chirp multiplayer\">\n<header><div><span data-brand>Chirp Parties</span><h1>Multiplayer</h1></div><input aria-label=\"Search games and sites\" type=\"search\" placeholder=\"Search games and sites\"></header>\n<p role=\"status\">Looking for games\u2026</p>\n<section data-guest hidden></section>\n<div data-live data-side=\"closed\" hidden>\n<div data-board>\n<div data-fault role=\"alert\" hidden><div><strong>Game interrupted</strong><p data-explanation></p><small data-reason></small></div><button type=\"button\" data-retry>Retry</button></div>\n<section data-room hidden></section>\n<div data-loading role=\"status\" aria-live=\"polite\" hidden><span aria-hidden=\"true\"></span><b>Loading game\u2026</b></div>\n</div>\n<aside data-chat aria-label=\"Party chat\" hidden>\n<div data-chat-head><h2>Party chat</h2><button data-sounds aria-label=\"Chat sounds\" type=\"button\" aria-pressed=\"false\" title=\"Turn on chat sounds\"><svg width=\"17\" height=\"17\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.85\" stroke-linejoin=\"round\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M3 3l18 18M5 6c-2 4 1 7-2 11h14M9 4a6 6 0 0 1 9 5v3m-8 9h4\"></path></svg></button><button type=\"button\" aria-label=\"Close chat\" data-chat-close><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"m6 6 12 12M18 6 6 18\"></path></svg></button></div>\n<div data-chat-log role=\"log\" aria-live=\"polite\" aria-label=\"Party messages\" tabindex=\"0\"></div>\n<button data-react-icon type=\"button\" aria-expanded=\"false\" hidden><svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.85\" stroke-linejoin=\"round\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M22 12A10 10 0 1 1 12 2M8 14q4 5 8 0M8.5 10h.01M14.5 10h.01M19 2v6M16 5h6\"></path></svg></button>\n<div data-quick hidden><div><small data-react-to></small><button data-react-close type=\"button\" aria-label=\"Close reactions\"><svg width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.85\" stroke-linejoin=\"round\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"m6 6 12 12M18 6 6 18\"></path></svg></button></div><div data-react-picker role=\"group\" aria-label=\"Quick reactions\" hidden></div></div>\n<p data-typing aria-live=\"polite\"></p>\n<p data-chat-note role=\"alert\"></p>\n<form data-send><input type=\"text\" data-text maxlength=\"500\" autocomplete=\"off\" aria-label=\"Message the party\" placeholder=\"Message the party\"><button data-submit type=\"submit\" aria-label=\"Send message\" disabled><svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.3\" stroke-linejoin=\"round\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M12 20V4m-7 7 7-7 7 7\"></path></svg></button></form>\n</aside>\n</div>\n<div data-directory hidden>\n<section><div class=\"directory-bar\"><h2>Public parties <small data-total></small></h2><button type=\"button\" data-refresh>Refresh</button></div><div data-rooms class=\"tiles\"></div></section>\n<section><h2>Start a game</h2><p>New parties are private. You can list yours from the party menu.</p>\n<form data-invite hidden><input placeholder=\"Private code\" autocomplete=\"off\" required maxlength=\"8\" pattern=\"[A-Za-z2-9]{8}\" aria-label=\"Private party code\"><button>Join with code</button></form>\n<div class=\"tiles\" data-games></div></section>\n</div>\n<dialog><header><b></b><button data-close>Close</button></header></dialog>\n</main>"
  function style(root,source){
    const mode=source.getAttribute('layout'),label=source.getAttribute('brand-label'),accent=source.getAttribute('accent')
    root.setAttribute('data-layout',['bottom','floating'].includes(mode)?mode:'sidebar')
    root.setAttribute('data-density',source.hasAttribute('compact')?'compact':'normal')
    const brand=label?.trim().slice(0,48)||'Chirp Parties'
    root.querySelector('[data-brand]').textContent=brand
    root.setAttribute('aria-label',brand+' multiplayer')
    if(accent&&accent.length<=60&&CSS.supports('color',accent)&&!/[;{}]|var\(|url\(/i.test(accent))root.style.setProperty('--cp-accent',accent)
    else root.style.removeProperty('--cp-accent')
  }
  const mounts=new Set()
  let owner
  function mount(root,mode=''){
  const compact=mode==='public'
  if(compact)root.dataset.compact=''
  const lifecycle=new AbortController()
  const signal=lifecycle.signal
  const find=k=>root.querySelector(k),status=find('[role=status]'),room=find('[data-room]'),stage=find('dialog'),guest=find('[data-guest]'),search=find('[type=search]')
  const make=(tag,str)=>{const node=document.createElement(tag);node.textContent=str||'';return node}
  let state,pending=false,busy=false,reading=false,last='',roomKey='',revision=0
  const joining=location.pathname.match(/^\/party-games\/join\/([\w-]{24})$/)?.[1]
  const visiting=location.pathname.match(/^\/party-games\/visit\/([\w-]{24})$/)?.[1]
  let token=visiting?location.hash.slice(1):'',access='',closed=false
  if(visiting)history.replaceState(null,'',location.pathname)
  const live=find('[data-live]'),chat=find('[data-chat]'),log=find('[data-chat-log]'),composer=find('[data-send]'),text=find('[data-text]'),submit=find('[data-submit]'),notice=find('[data-chat-note]')
  const chatOnly=mode==='chat',matchOnly=mode==='match'
  if(chatOnly||matchOnly){
    root.setAttribute('data-standalone',mode)
    find('header').hidden=true
  }
  const invite=find('[data-invite]')
  let thread='',lastChat='',expanded=true,read=0,retry=null,sending=false,toggle
  let gameTimer
  const cues=find('[data-sounds]'),hint=find('[data-typing]'),tray=find('[data-quick]'),menu=find('[data-react-picker]')
  const faces=['👍','❤️','😂','🔥','👏','🎉']
  const soundIcon=cues.querySelector('path')
  let audio,alerting=false,latest=0,prior='',roundKey='',observed='',pickerId=0,typingJob,clearHint,stopJob,sentAt=0,typingId='',soundAt=0
  let priorOwner=null
  const itemNodes=new Map()
  function fire(type,detail){
    if(typeof CustomEvent==='function')root.dispatchEvent(new CustomEvent('chirp:'+type,{bubbles:true,composed:true,detail:Object.freeze(detail)}))
  }
  function report(me){
    const current=me?.code||access||''
    const change=me?JSON.stringify([current,me.game,me.round,me.players,me.visibility,me.phase,me.started,me.practice,me.map,me.roster?.map(m=>[m.name,m.site,m.host])]):''
    const id=me?.started?JSON.stringify([current,me.game,me.round,me.heat??0]):''
    if(observed!==current)roundKey=''
    const transition=change!==prior,start=id&&id!==roundKey
    observed=current
    prior=change
    roundKey=id
    const data=me?{joined:true,game:me.game,title:me.title,round:me.round??1,players:me.players,visibility:me.visibility,host:!!me.host,started:!!me.started,practice:!!me.practice}:{joined:false}
    if(transition)fire('party-change',data)
    if(start)fire('round-start',{...data,heat:me.heat??0})
  }
  function ding(){
    if(!alerting||audio?.state!=='running'||Date.now()-soundAt<700)return
    soundAt=Date.now()
    const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain()
    o.type='sine'
    o.frequency.setValueAtTime(740,t)
    g.gain.setValueAtTime(.0001,t)
    g.gain.exponentialRampToValueAtTime(.055,t+.009)
    g.gain.exponentialRampToValueAtTime(.0001,t+.15)
    o.connect(g).connect(audio.destination)
    o.start(t);o.stop(t+.16)
  }
  cues.onclick=async()=>{
    try{
      if(!alerting){
        audio??=new AudioContext()
        await audio.resume()
      }
      if(signal.aborted)return
      alerting=!alerting
      cues.setAttribute('aria-pressed',String(alerting))
      cues.title=alerting?'Mute chat sounds':'Turn on chat sounds'
      soundIcon.setAttribute('d',alerting?'M6 9a6 6 0 0 1 12 0c0 5 2 6 2 8H4c0-2 2-3 2-8M10 21h4':'M3 3l18 18M5 6c-2 4 1 7-2 11h14M9 4a6 6 0 0 1 9 5v3m-8 9h4')
      if(alerting)ding()
    }catch{notice.textContent='Chat sounds are unavailable in this browser.'}
  }
  function typing(active){
    if(!active){clearTimeout(typingJob);typingJob=null}
    clearTimeout(stopJob)
    if(!thread||!state?.mine?.social||closed||signal.aborted)return
    const here=thread,round=state.mine.round
    const send=()=>{
      typingJob=null
      if(closed||signal.aborted||thread!==here||round!==state?.mine?.round)return
      if(!active&&typingId!==here)return
      typingId=active?here:''
      sentAt=active?Date.now():0
      const body={code:state.mine.code,active,round}
      const write=visiting?visitor('typing',body):api('room/typing',body)
      write.catch(()=>{})
    }
    if(active){
      if(!typingJob)typingJob=setTimeout(send,Math.max(180,sentAt+2200-Date.now()))
      stopJob=setTimeout(()=>typing(false),2000)
    }else send()
  }
  function displayTyping(list){
    clearTimeout(clearHint)
    const end=list.filter(x=>x.remaining>0).map(x=>({name:x.name,expires:Date.now()+Math.min(4500,x.remaining)}))
    const tick=()=>{
      const now=Date.now(),active=end.filter(u=>u.expires>now)
      const label=!active.length?'':active.length===1?active[0].name+' is typing…':active.length===2?active[0].name+' and '+active[1].name+' are typing…':active.length+' people are typing…'
      if(hint.textContent!==label)hint.textContent=label
      if(active.length)clearHint=setTimeout(tick,Math.min(...active.map(u=>u.expires-now))+5)
    }
    tick()
  }
  function resetSocial(){
    clearTimeout(clearHint);clearTimeout(typingJob);clearTimeout(stopJob)
    typingJob=null;typingId=hint.textContent=''
    latest=sentAt=pickerId=0
    tray.hidden=menu.hidden=true
    priorOwner=null
    itemNodes.clear()
  }
  function tag(title){
    const el=make('small',title)
    el.setAttribute('data-site','')
    el.title=title
    return el
  }
  function emojiButton(emoji,count=0,mine=false){
    const b=make('button',emoji+(count?' '+count:''))
    b.type='button'
    b.setAttribute('aria-label',(mine?'Remove ':'React with ')+emoji+(count?', '+count+' reactions':''))
    b.setAttribute('aria-pressed',String(mine))
    return b
  }
  function vote(id,emoji){
    if(!id||busy||!thread||!state?.mine?.social)return
    const row=state.mine.messages.find(m=>m.id===id)
    if(!row)return
    menu.hidden=true
    if(priorOwner)priorOwner.setAttribute('aria-expanded','false')
    pickerId=0
    const remove=row.reactions?.some(r=>r.emoji===emoji&&r.mine)
    return execute(async()=>{
      try{await act('react',{id,emoji:remove?'':emoji})}
      catch(e){notice.textContent=e.message||'Please try again.'}
    })
  }
  for(const emoji of faces){
    const button=emojiButton(emoji)
    button.onclick=()=>vote(pickerId,emoji)
    menu.append(button)
  }
  function endPicker(){
    pickerId=0;menu.hidden=true
    if(priorOwner){
      priorOwner.setAttribute('aria-expanded','false')
      if(priorOwner.isConnected)priorOwner.focus({preventScroll:true})
    }
    priorOwner=null
  }
  find('[data-react-close]').onclick=endPicker
  chat.addEventListener('keydown',e=>{if(e.key==='Escape'&&pickerId){e.preventDefault();endPicker()}},{signal})
  function newLine(m,canReact){
    const entry=make('div'),line=make('div'),name=make('b',m.me?'You':m.name)
    entry.setAttribute('data-line',m.me?'mine':'other')
    line.append(name)
    if(m.site)line.append(tag(m.site))
    if(Number.isSafeInteger(m.at)&&m.at>0){
      const t=new Date(m.at),stamp=make('time',t.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}))
      stamp.dateTime=t.toISOString()
      line.append(stamp)
    }
    if(canReact){
      const add=find('[data-react-icon]').cloneNode(true)
      add.hidden=false
      add.removeAttribute('data-react-icon')
      add.setAttribute('data-react','')
      add.setAttribute('aria-label','React to '+m.name+'’s message')
      add.onclick=()=>{
        if(m.id===pickerId)return endPicker()
        if(priorOwner)priorOwner.setAttribute('aria-expanded','false')
        priorOwner=add
        add.setAttribute('aria-expanded','true')
        pickerId=m.id
        tray.hidden=menu.hidden=false
        find('[data-react-to]').textContent='React to '+(m.me?'your message':m.name)
        menu.querySelector('button').focus({preventScroll:true})
      }
      line.append(add)
    }
    const chips=make('div')
    chips.setAttribute('data-votes','')
    entry.append(line,make('p',m.text),chips)
    return entry
  }
  function renderLog(me,rows,fresh){
    const all=[...rows.map(m=>({at:m.at||0,key:'m'+m.id,msg:m})),...(me.activity||[]).map(e=>({at:e.at,key:'s'+e.sequence,event:e}))]
    all.sort((a,b)=>a.at-b.at)
    const keep=new Set(all.map(item=>item.key))
    for(const [k,el] of itemNodes)if(!keep.has(k)){el.remove();itemNodes.delete(k)}
    if(pickerId&&!keep.has('m'+pickerId))endPicker()
    if(!all.length){
      log.replaceChildren(make('p','Say hi to your party. Only players in this room can read messages.'))
      return
    }
    if(!itemNodes.size)log.replaceChildren()
    for(const [index,{key,event,msg:m}] of all.entries()){
      let el=itemNodes.get(key)
      if(!el){
        if(event){
          el=make('p',event.text)
          el.setAttribute('data-notice',event.kind)
        }else el=newLine(m,me.social)
        itemNodes.set(key,el)
      }
      if(m){
        const set=JSON.stringify(m.reactions||[])
        if(el.reactions!==set){
          const chips=el.querySelector('[data-votes]')
          chips.replaceChildren(...(m.reactions||[]).map(({emoji,count,mine})=>{
            const b=emojiButton(emoji,count,mine)
            b.onclick=()=>vote(m.id,emoji)
            return b
          }))
          el.reactions=set
        }
      }
      const current=log.children[index]
      if(!current)log.append(el)
      else if(current!==el)log.insertBefore(el,current)
    }
    const incoming=fresh?[]:rows.filter(m=>m.id>latest)
    latest=Math.max(latest,rows.at(-1)?.id||0)
    if(incoming.some(m=>!m.me)&&(!expanded||document.hidden||!document.hasFocus?.()))ding()
    for(const m of incoming)fire('message',{id:m.id,me:!!m.me,name:m.name,site:m.site||'',at:m.at||null})
  }
  signal.addEventListener('abort',()=>{audio?.close().catch(()=>{});resetSocial()},{once:true})
  const closeChat=find('[data-chat-close]')
  const bar=make('div')
  bar.setAttribute('data-game-tools','')
  const floating=make('button'),members=make('button','Party'),exit=make('button')
  for(const button of [floating,members,exit])button.type='button'
  floating.setAttribute('aria-label','Party chat')
  floating.setAttribute('data-floating-chat','')
  floating.hidden=true
  exit.setAttribute('aria-label','Exit fullscreen')
  exit.title='Exit fullscreen'
  floating.title='Party chat'
  members.setAttribute('aria-expanded','false')
  function glyph(b,d){
    const ns='http://www.w3.org/2000/svg'
    const svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path')
    svg.setAttribute('viewBox','0 0 24 24')
    svg.setAttribute('aria-hidden','true')
    p.setAttribute('d',d)
    svg.append(p)
    b.append(svg)
  }
  glyph(floating,'M21 11.5a9 9 0 0 1-9 8.5 9 9 0 0 1-4-.8L3 21l1.5-4.9A8 8 0 0 1 3 11.5a9 8.5 0 0 1 18 0ZM8.5 10h7m-7 4h4')
  glyph(exit,'M9 4v5H4m11-5v5h5m-5 11v-5h5M9 20v-5H4')
  bar.append(floating,members,exit)
  live.append(bar)
  function partyMenu(on){
    live.toggleAttribute('data-controls-open',on)
    members.setAttribute('aria-expanded',String(on))
    if(on)showChat(false)
  }
  function full(){return live.matches(':fullscreen')||live.getRootNode().fullscreenElement===live}
  let previousChat
  function fullChange(){
    if(full()&&previousChat===undefined){
      previousChat=expanded
      showChat(false)
      partyMenu(false)
    }else if(!full()&&previousChat!==undefined){
      partyMenu(false)
      showChat(previousChat)
      previousChat=undefined
    }
  }
  document.addEventListener('fullscreenchange',fullChange,{signal})
  exit.onclick=()=>document.exitFullscreen?.().catch(()=>{})
  members.onclick=()=>partyMenu(!live.hasAttribute('data-controls-open'))
  floating.onclick=()=>{
    partyMenu(false)
    showChat(!expanded)
    if(expanded)text.focus({preventScroll:true})
    else room.querySelector('iframe')?.focus()
  }
  if(chatOnly)closeChat.hidden=true
  function showChat(show){
    if(show&&live.hasAttribute('data-controls-open'))partyMenu(false)
    expanded=chatOnly||show
    if(!expanded&&thread){typing(false);if(pickerId)endPicker()}
    chat.hidden=!expanded||!thread
    live.setAttribute('data-side',chat.hidden?'closed':'open')
    if(expanded&&thread&&!document.hidden){
      read=state.mine.messages?.at(-1)?.id||0
      log.scrollTop=log.scrollHeight
    }
    updateChatButton()
  }
  function updateChatButton(){
    if(!toggle)return
    toggle.hidden=!thread
    const number=(state?.mine?.messages||[]).filter(m=>!m.me&&m.id>read).length
    toggle.textContent=number?'Party chat · '+number:'Party chat'
    toggle.setAttribute('data-unread',number?'yes':'no')
    floating.hidden=!thread
    floating.setAttribute('aria-expanded',String(!chat.hidden))
    floating.dataset.count=number?String(number):''
    floating.setAttribute('aria-label',chat.hidden?toggle.textContent:'Close party chat')
    toggle.setAttribute('aria-expanded',String(!chat.hidden))
  }
  function chatButton(actions){
    if(!thread||chatOnly)return
    toggle=make('button')
    toggle.type='button'
    toggle.setAttribute('data-chat-toggle','')
    toggle.onclick=()=>{showChat(!expanded);if(expanded)text.focus({preventScroll:true})}
    actions.append(toggle)
    updateChatButton()
  }
  closeChat.onclick=()=>{showChat(false);(full()?floating:toggle)?.focus()}
  function resetChat(){
    resetSocial()
    thread=lastChat=''
    retry=toggle=null
    floating.hidden=true
    read=0
    sending=false
    notice.textContent=text.value=''
    log.replaceChildren()
    submit.disabled=true
    showChat(false)
  }
  function messages(me){
    if(!Array.isArray(me?.messages)){if(thread)resetChat();return}
    const key=me.code||access
    if(!key)return
    const fresh=key!==thread
    if(fresh){
      resetChat()
      thread=key
      showChat(true)
    }
    const rows=me.messages
    displayTyping(me.typing||[])
    const signature=JSON.stringify([rows,me.activity])
    if(lastChat===signature)return
    lastChat=signature
    const end=fresh||log.scrollHeight-log.clientHeight-log.scrollTop<44||(rows.at(-1)?.me&&rows.at(-1)?.id>latest)
    const old=log.scrollTop
    if(expanded&&!document.hidden&&end)read=rows.at(-1)?.id||0
    renderLog(me,rows,fresh)
    log.scrollTop=end?log.scrollHeight:old
    updateChatButton()
  }
  function editing(){
    submit.disabled=sending||!text.value.trim()
  }
  text.oninput=()=>{notice.textContent='';editing();typing(!!text.value.trim())}
  text.onblur=()=>typing(false)
  composer.onsubmit=async e=>{
    e.preventDefault()
    const message=text.value.trim(),target=thread
    if(!target||!message||sending||busy||closed)return
    if(!retry||retry.text!==message){
      const nonce=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
      retry={text:message,nonce}
    }
    typing(false)
    sending=true;editing()
    notice.textContent=''
    await execute(async()=>{
      try{
        await act('message',retry)
        if(target!==thread)return
        if(text.value.trim()===message)text.value=''
        retry=null
      }catch(e){
        if(target===thread)notice.textContent=e.message||'Message not sent. Try again.'
      }finally{
        if(target===thread){sending=false;editing()}
      }
    })
  }
  const loading=find('[data-loading]')
  const problem=find('[data-fault]'),faultText=find('[data-explanation]'),reason=find('[data-reason]')
  const issues={
    SIGN_IN:'Sign back in on this site, then reopen the party.',
    FRAME_REQUIRED:'The game needs to open in its own frame. Check the partner’s game integration.',
    PLAYER_ACCESS:'The game server could not confirm this player. Refresh the party and try again.',
    SEAT_ENDED:'Your seat has closed. Return to the party list and join again.',
    ROUND_CHANGED:'This round changed. Refresh to play the latest round.',
    BUSY:'Wait a few seconds, then reconnect.',
    GAME_UNAVAILABLE:'The game server could not load this round.',
    FRAME_UNAVAILABLE:'This site did not return the game page. Reconnect or check the game route.',
    START_TIMEOUT:'The game is taking longer than expected. You can wait or reconnect.',
    SOCKET_WAIT:'Still waiting for the game connection. You can keep waiting or reconnect.',
    CONNECTION_LOST:'The match lost its connection. Your party is still open.'
  }
  function clearProblem(){
    reason.textContent=''
    clearTimeout(gameTimer)
    problem.hidden=true
    loading.hidden=true
  }
  function explain(code,frame){
    if(!frame||!room.contains(frame)||closed)return
    clearTimeout(gameTimer)
    if(!Object.hasOwn(issues,code))code='FRAME_UNAVAILABLE'
    if(code!=='START_TIMEOUT'&&code!=='CONNECTION_LOST'&&code!=='SOCKET_WAIT')frame.hidden=true
    loading.hidden=true
    frame.removeAttribute('data-pending')
    reason.textContent=code
    const practice=frame.hasAttribute('data-practice')
    problem.querySelector('strong').textContent=practice?'Practice paused':'Game interrupted'
    faultText.textContent=practice?'You can retry practice or keep waiting here. Your invite still works.':issues[code]
    problem.hidden=false
  }
  function sourceFor(me){
    if(!me?.server||!/^[A-Z2-9]{8}$/.test(me.code))return null
    const src=me.started?me.path:me.practice?me.practicePath:null
    if(!src)return null
    const url=new URL(src,location.origin)
    const base='/api/game-parties/'+me.code
    const names=me.started?[base+'/court','/party-games/play/'+me.code+'/court']:[base+'/wait']
    if(!src.startsWith('/')||url.origin!==location.origin||!names.includes(url.pathname)||url.hash||
      url.searchParams.get('round')!==String(me.round)||(me.started?url.searchParams.get('match')!==me.code:
      url.searchParams.get('practice')!=='1'||url.searchParams.has('match')))throw Error('Refresh your party.')
    return src
  }
  function supervise(f){
    clearProblem()
    f.setAttribute('data-pending','')
    loading.hidden=false
    loading.querySelector('b').textContent='Loading '+(state.mine?.title||'your game')+'…'
    gameTimer=setTimeout(()=>explain('START_TIMEOUT',f),35000)
    gameTimer.unref?.()
    f.onload=()=>{
      if(!room.contains(f))return
      try{
        const doc=f.contentDocument
        if(doc?.location.href==='about:blank')return
        if(!doc||doc.location.origin!==location.origin)return explain('FRAME_UNAVAILABLE',f)
        if(doc.contentType!=='text/html'){
          let result
          try{result=JSON.parse(doc.body?.textContent||'')}catch{}
          return explain(result?.code||(['Sign in first.','Unauthorized'].includes(result?.error)?'SIGN_IN':'FRAME_UNAVAILABLE'),f)
        }
        if(!doc.querySelector(f.hasAttribute('data-practice')?'script,canvas':'script[src*="/api/party/runtime/"],canvas'))return explain('FRAME_UNAVAILABLE',f)
        clearProblem()
        f.removeAttribute('data-pending')
        f.hidden=false
        if(!f.hasAttribute('data-practice')&&state?.mine?.connected===false){
          gameTimer=setTimeout(()=>{
            if(state?.mine?.connected===false)explain('SOCKET_WAIT',f)
          },35000)
          gameTimer.unref?.()
        }
      }catch{explain('FRAME_UNAVAILABLE',f)}
    }
    f.onerror=()=>explain('FRAME_UNAVAILABLE',f)
  }
  async function reconnect(){
    const before=room.querySelector('iframe')
    const next=await api('directory')
    if(closed)return
    state=next
    draw()
    if(before&&room.contains(before)&&sourceFor(next.mine)===before.getAttribute('src')){
      before.hidden=false
      supervise(before)
      before.src=sourceFor(next.mine)
    }
  }
  find('[data-retry]').onclick=()=>execute(reconnect)
  signal.addEventListener('abort',()=>{clearProblem();resetChat()},{once:true})
  const action=(label,run,disabled=false)=>{
    const b=make('button',label)
    b.type='button';b.disabled=disabled
    b.onclick=()=>execute(run)
    return b
  }
  async function execute(fn){
    if(busy||closed)return
    revision++;busy=true
    status.textContent=''
    try{await fn()}catch(e){status.textContent=e.message}
    finally{busy=false;if(pending){pending=false;refresh()}}
  }
  async function api(url,body){
    const response=await fetch('/party-games/'+url,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf},body:JSON.stringify(body)}:{})})
    if(response.status===401||response.status===403){
      const data=await response.json().catch(()=>null)
      throw Object.assign(Error(data?.error||'Sign in on this site and refresh the party list.'),{signIn:true})
    }
    if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'Party unavailable. Check your account and try again.')
    return response.json()
  }
  async function act(op,body={}){
    if(state?.mine&&(state.server||op==='react'||op==='message'))body={code:state.mine.code,round:state.mine.round,...body}
    const result=visiting?await visitor(op,body):await api('room/'+op,body)
    if(visiting&&op==='leave'){report(null);return finish()}
    if(closed||signal.aborted)return
    state.mine=result.mine
    draw()
    for(const other of mounts)if(other!==refresh)other()
  }
  async function visitor(op,body={}){
    const response=await fetch('/party-games/visit/'+op,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Party-Seat':access},body:JSON.stringify(body),signal:AbortSignal.timeout(11000)})
    if(!response.ok){
      if(op==='state'&&[403,409,410].includes(response.status))finish('This seat has closed. Reopen the party list.')
      throw Error('That action is unavailable. Check the room and try again.')
    }
    return response.json()
  }
  function finish(message='You left the party. You can close this panel.'){
    access='';token='';closed=true;state=null
    room.replaceChildren()
    live.hidden=true
    guest.replaceChildren()
    status.textContent=message
    lifecycle.abort()
  }
  function prepareVisit(){
    search.hidden=true
    guest.hidden=false
    find('[data-directory]').hidden=true
    status.textContent=''
    if(!/^[\w-]{24}$/.test(token))return finish('Reopen this game from the public list.')
    const join=action('Join as a guest',async()=>{
      join.disabled=true
      try{
        const reply=await visitor('admit',{id:visiting,token})
        token=''
        access=reply.access
        state={mine:reply.mine}
        draw()
      }catch{return finish('This party is full, private or expired. Close the panel and refresh the list.')}
    })
    guest.replaceChildren(make('h2','Join public party'),make('p','This match runs on '+location.hostname+'. You’ll have a guest seat for this match only.'),join)
  }
  function leaveGuest(){
    if(!access)return
    fetch('/party-games/visit/leave',{method:'POST',body:'{}',credentials:'omit',redirect:'error',keepalive:true,headers:{'Content-Type':'application/json','X-Party-Seat':access}}).catch(()=>{})
    access=''
  }
  function frame(src,title){
    const f=make('iframe')
    f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-pointer-lock')
    f.allow='fullscreen; gamepad';f.title=title;f.referrerPolicy='no-referrer';f.src=src
    return f
  }
  async function open(item,hosting=false){
    if(state.server&&!hosting&&item.kind==='hosted')return act('join',{id:item.id,game:item.game})
    if(hosting&&item.local)return act('create',{game:item.id})
    if(!state.server&&!hosting&&item.kind==='local'&&new URL(item.url).origin===location.origin)return act('join',{id:item.url.split('/').pop()})
    const {url,kind}=await api('launch',hosting?{game:item.id}:{id:item.id})
    const dest=new URL(url)
    if(dest.protocol!=='https:'||dest.username||dest.password||dest.search||!['hosted','local','visit'].includes(kind))throw Error('Unexpected party address.')
    if(kind==='hosted'){
      if(!/^\/games\/parties\/network\/[\w-]{24}$/.test(dest.pathname)||dest.hash)throw Error('Invalid Chirp link.')
    }else{
      const expected=kind==='visit'?item.url.replace('/party-games/join/','/party-games/visit/'):item.url
      if(addressMismatch(dest,expected,kind))throw Error('This party changed. Refresh the list.')
    }
    stage.querySelector('b').textContent=item.title
    stage.append(frame(url,item.title))
    stage.showModal()
  }
  function addressMismatch(dest,expected,kind){
    return dest.origin+dest.pathname!==expected||(kind==='visit'?!/^#[\w-]{24}$/.test(dest.hash):!!dest.hash)
  }
  function chess(board){
    const wrap=make('div'),grid=make('div'),promote=make('select')
    const names={P:'♙',N:'♘',B:'♗',R:'♖',Q:'♕',K:'♔',p:'♟',n:'♞',b:'♝',r:'♜',q:'♛',k:'♚'}
    const message=make('p',board.result||((board.turn===board.side?'Your turn':'Their turn')+(board.check?' · Check':'')+' · Playing '+(board.side==='w'?'white':'black')))
    grid.className='board'
    promote.setAttribute('aria-label','Promotion piece')
    for(const n of ['Queen','Rook','Bishop','Knight'])promote.add(new Option(n,n==='Knight'?'n':n[0].toLowerCase()))
    let chosen
    for(let at=0;at<64;at++){
      const i=board.side==='w'?at:63-at,r=i>>3,c=i%8,piece=board.board[r][c]
      const square=action(names[piece]||'',async()=>{
        if(board.turn!==board.side||board.result)return
        if(piece&&(piece===piece.toUpperCase())===(board.side==='w')){
          grid.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false')
          chosen=i;square.setAttribute('aria-pressed','true');return
        }
        if(chosen!=null)await act('move',{from:chosen,to:i,ply:board.ply,promotion:promote.value})
      })
      square.className=(r+c)%2?'dark':'light'
      square.setAttribute('aria-label','abcdefgh'[c]+(8-r)+' '+(piece||'empty'))
      grid.append(square)
    }
    wrap.append(message,grid,make('small','Promote to'),promote)
    return wrap
  }
  let events,watched='',queued
  function watch(code){
    if(watched===code)return
    events?.close()
    watched=code
    clearTimeout(queued)
    if(!code||!window.EventSource)return
    events=new EventSource('/api/game-parties/'+code+'/events')
    function update(){
      clearTimeout(queued)
      queued=setTimeout(()=>{if(busy||reading)pending=true;else refresh()},80)
    }
    events.addEventListener('room',e=>{
      let report
      try{report=JSON.parse(e.data)}catch{}
      if(report?.version!==state?.mine?.version)update()
    })
    events.addEventListener('closed',()=>{watch('');update()})
    events.addEventListener('match-unavailable',()=>{explain('CONNECTION_LOST',room.querySelector('iframe'))})
  }
  signal.addEventListener('abort',()=>watch(''),{once:true})
  function renderMatch(me){
    watch(me.code)
    if(me.connected&&['SOCKET_WAIT','START_TIMEOUT','CONNECTION_LOST'].includes(reason.textContent)){
      const liveGame=room.querySelector('iframe')
      if(liveGame)liveGame.hidden=false
      clearProblem()
    }
    members.textContent=me.game==='chirpetleague'&&!me.started&&me.host&&me.players>1?'Party · Start match':'Party · '+me.players
    const sig=JSON.stringify({...me,messages:null,typing:null,activity:null,version:null,connected:null})
    if(sig===roomKey)return
    roomKey=sig
    const controls=make('div'),top=make('div'),roster=make('div')
    top.className='match-head'
    controls.className='tools'
    roster.className='players'
    const publicRoom=me.visibility==='public'
    const copy=action(me.code,async()=>{
      try{await navigator.clipboard.writeText(me.code);copy.textContent='Copied';setTimeout(()=>{copy.textContent=me.code},1600)}
      catch{status.textContent='Invite code · '+me.code}
    })
    copy.title='Copy invite code'
    copy.setAttribute('aria-label','Copy invite code '+me.code)
    copy.className='code'
    const title=make('div')
    title.append(make('h2',me.title),make('p',(publicRoom?'Public on all partner sites':'Private · Invite only')+' · '+me.players+' / '+me.capacity+' players'+(me.track?' · '+me.track:'')))
    top.append(title,copy)
    for(const member of me.roster){
      const badge=make('span',member.name+(member.me?' · You':'')+(member.host?' · Host':'')+(member.watching?' · Watching':Number.isFinite(member.score)?' · '+member.score:''))
      if(member.site)badge.append(tag(member.site))
      roster.append(badge)
    }
    if(me.host){
      const toggle=action(publicRoom?'Make private':'List publicly',()=>act('visibility',{visibility:publicRoom?'private':'public'}))
      toggle.setAttribute('aria-pressed',String(publicRoom))
      controls.append(toggle)
      if(me.game==='chirpetleague'){
        const map=make('select')
        map.setAttribute('aria-label','Arena')
        for(const id of ['park','ice','flux','nightfall','random']){
          const option=make('option',id[0].toUpperCase()+id.slice(1))
          option.value=id;option.selected=me.map===id
          map.append(option)
        }
        map.disabled=me.started
        map.onchange=()=>execute(()=>act('map',{map:map.value}))
        controls.append(map)
        if(!me.started)controls.append(action('Start match',()=>act('start'),me.players<2))
      }else if(me.phase==='ended'&&me.players>=2){
        controls.append(action('Play again',()=>act('rematch',{heat:me.heat})))
      }
      const chooser=make('select')
      chooser.setAttribute('aria-label','Switch games')
      const label=make('option','Switch games')
      label.value=''
      chooser.append(label)
      for(const game of state.games){
        if(me.game===game.id)continue
        const opt=make('option',game.title+' · '+game.capacity)
        opt.value=game.id
        opt.disabled=game.capacity<me.players
        chooser.append(opt)
      }
      chooser.onchange=()=>{
        const id=chooser.value
        chooser.value=''
        if(id&&(!me.started||confirm('End the current round and switch games for everyone?')))execute(()=>act('switch',{game:id}))
      }
      controls.append(chooser)
    }
    chatButton(controls)
    const current=room.querySelector('iframe')
    const src=sourceFor(me)
    let next=current
    if(current&&current.getAttribute('src')!==src){
      clearProblem()
      current.remove()
      next=null
      partyMenu(false)
    }
    if(src){
      if(!next){
        next=frame(src,me.title+(me.practice?' · Practice':''))
        next.toggleAttribute('data-practice',me.practice)
        supervise(next)
      }
      if(live.requestFullscreen&&document.fullscreenEnabled!==false){
        const button=action('Fullscreen',()=>live.requestFullscreen())
        button.setAttribute('data-expand','')
        controls.append(button)
      }
      controls.append(action('Reconnect',reconnect))
    }else if(full())exit.click()
    const leave=action(me.host?'End party':'Leave party',async()=>{
      if(!me.host||me.players<2||confirm('End this party for everyone?')){await act('leave');last=''}
    })
    leave.className='exit'
    controls.append(leave)
    let panel=room.querySelector('[data-match-panel]')
    if(!panel){
      panel=make('div')
      panel.setAttribute('data-match-panel','')
      room.replaceChildren(panel)
    }
    panel.replaceChildren(top,roster,controls)
    if(me.practice){
      const note=make('p',me.game==='chirpetleague'?'Free play stays open until the host starts the match.':'Play solo while you wait. The match opens when another player joins.')
      note.setAttribute('data-practice-note','')
      panel.append(note)
    }else if(!me.started){
      panel.append(make('p',me.reason||(me.players<2?'Share your invite code or make this party public.':me.host?'Choose an arena and start when everyone is ready.':'Waiting for the host to start.')))
    }
    if(next&&!room.contains(next))room.append(next)
  }
  window.addEventListener('message',e=>{
    const game=room.querySelector('iframe')
    if(!game||e.origin!==location.origin||e.source!==game.contentWindow||!state?.mine?.server)return
    if(e.data?.type==='chirp-open-game-party'){
      showChat(true)
      chat.scrollIntoView({block:'nearest'})
    }
    if(e.data?.type==='chirpetleague:load-error')explain('GAME_UNAVAILABLE',game)
    if(e.data?.type==='chirpetleague:leave'){
      if(game.hasAttribute('data-practice')){if(full())partyMenu(true);else room.scrollIntoView({block:'nearest'})}
      else execute(()=>act('leave'))
    }
  },{signal})


  function draw(){
    const me=state.mine
    if(!me&&owner===refresh)owner=null
    if(me&&!chatOnly&&!owner)owner=refresh
    const secondary=me&&!chatOnly&&owner!==refresh
    const active=!!me&&!secondary
    live.hidden=!active
    if(!active){
      if(full())exit.click()
      if(roomKey)last=''
      if(thread)resetChat()
      clearProblem()
      watch('')
      room.replaceChildren()
      roomKey=''
    }
    report(active?me:null)
    if(active)messages(me)
    if(chatOnly||matchOnly||secondary){
      find('[data-directory]').hidden=true
      guest.hidden=room.hidden=true
      if(secondary||!me||chatOnly){
        if(secondary)status.textContent='Your party is open on this page.'
        if(!me)status.textContent='Join a party to get started.'
        if(me&&chatOnly&&me.server)watch(me.code)
        return
      }
    }
    find('[data-directory]').hidden=!!me||!!joining||!!visiting
    search.hidden=!!me||!!joining||!!visiting
    room.hidden=!me;guest.hidden=!joining||!!me
    if(me?.server)return renderMatch(me)
    watch('')
    if(!me){room.replaceChildren();roomKey=''}
    if(me){
      const signature=JSON.stringify({...me,messages:null,typing:null,activity:null})
      if(signature===roomKey)return
      roomKey=signature
      const summary=make('p',me.players+' / '+me.capacity+' players · '+(me.visibility==='public'?'Public':'Private')+(me.guest?' · Guest seat':' · Invite code '+me.code))
      const buttons=make('div')
      buttons.className='tools'
      if(me.host){
        const isPublic=me.visibility==='public'
        buttons.append(action(isPublic?'Make private':'List publicly',()=>act('visibility',{visibility:isPublic?'private':'public'})))
        if(!me.started)buttons.append(action('Start match',()=>act('start'),me.players<2))
      }
      chatButton(buttons)
      buttons.append(action(me.host?'End party':'Leave party',()=>act('leave')))
      const old=room.querySelector('iframe')
      if(old&&me.started&&old.getAttribute('src')===me.path){
        room.querySelector('p').replaceWith(summary)
        room.querySelector('.tools').replaceWith(buttons)
      }else{
        room.replaceChildren(make('h2',me.title),summary,buttons)
        if(me.chess)room.append(chess(me.chess))
        if(me.started&&me.path)room.append(frame(me.path,me.title))
      }
      return
    }
    if(joining){
      const row=state.rooms.find(x=>x.url===state.site+'/party-games/join/'+joining)
      guest.replaceChildren(make('h2',row?.title||'Party unavailable'),make('p',row?row.site+' · '+row.players+' / '+row.capacity+' players':'This public listing is no longer available.'))
      if(row?.joinable)guest.append(action('Join party',()=>act('join',{id:joining})))
      return
    }
    const q=search.value.toLowerCase().trim()
    const key=JSON.stringify([q,state.rooms,state.games,state.local])
    if(key===last)return
    last=key
    const games=find('[data-games]'),rooms=find('[data-rooms]')
    games.replaceChildren();rooms.replaceChildren()
    for(const [rows,box] of [[state.rooms,rooms],[state.games,games]])for(const item of rows){
      if(!(item.title+' '+(item.site||'')).toLowerCase().includes(q))continue
      const hosting=box===games
      const card=make('article'),info=make('div')
      const stats=make('small',hosting?'Up to '+item.capacity+' players':item.players+' / '+item.capacity+' players')
      if(!hosting&&item.site)stats.prepend(tag(item.site))
      info.append(make('strong',item.title),stats)
      card.append(info,action(hosting?'Start':item.joinable?'Join':item.players===item.capacity?'Full':'In game',()=>open(item,hosting),!hosting&&!item.joinable))
      box.append(card)
    }
    const total=state.rooms.filter(x=>(x.title+' '+x.site).toLowerCase().includes(q)).reduce((n,r)=>n+r.players,0)
    find('[data-total]').textContent=rooms.children.length?rooms.children.length+' · '+total+(total===1?' player':' players'):''
    invite.hidden=!state.local
    if(!rooms.children.length)rooms.append(make('p','No matching public parties right now.'))
    if(!games.children.length)games.append(make('p','No matching games.'))
  }
  async function refresh(){
    if(stage.open||(document.hidden&&(!thread||!alerting))||closed||signal.aborted||(visiting&&!access))return
    if(busy||reading){pending=true;return}
    reading=true
    const old=state,rev=revision
    try{
      const info=visiting?await visitor('state'):await api('directory')
      if(!closed&&!busy&&state===old&&rev===revision){
        state=info
        status.textContent=info.offline?'Directory offline. Local matches can continue.':''
        draw()
      }
    }catch(e){
      if(!closed&&!busy&&rev===revision){
        if(e.signIn&&state?.mine){
          state.mine=null
          draw()
        }
        status.textContent=e.signIn?e.message:'Connection interrupted. Retrying…'
        find('[data-rooms]').replaceChildren()
        find('[data-total]').textContent=''
        if(state?.rooms)state.rooms=[]
        last=''
      }
    }finally{reading=false;if(pending&&!busy){pending=false;refresh()}}
  }
  const form=invite
  form.onsubmit=e=>{e.preventDefault();execute(()=>act('invite',{code:form.querySelector('input').value}))}
  search.oninput=()=>state&&draw()
  find('[data-close]').onclick=()=>stage.close()
  stage.onclose=()=>{stage.querySelector('iframe')?.remove();refresh()}
  find('[data-refresh]').onclick=refresh
  function markRead(){
    if(!expanded||document.hidden||!thread||!state?.mine?.messages||log.scrollHeight-log.scrollTop-log.clientHeight>44)return
    read=state.mine.messages.at(-1)?.id||0
    updateChatButton()
  }
  log.addEventListener('scroll',markRead,{signal,passive:true})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)typing(false);else{markRead();refresh()}},{signal})
  window.addEventListener('pageshow',refresh,{signal})
  if(visiting){
    window.addEventListener('pagehide',leaveGuest,{signal})
    window.addEventListener('message',e=>{
      const game=room.querySelector('iframe')
      if(!game||game.contentWindow!==e.source||e.origin!==location.origin||e.data?.type!=='chirp:request-seat'||!state?.mine?.gamePass)return
      game.contentWindow.postMessage({type:'chirp:seat',game:state.mine.game,pass:state.mine.gamePass},location.origin)
    },{signal})
  }
  mounts.add(refresh)
  const loops=[setInterval(refresh,4000),setInterval(()=>{if(state?.mine&&!state.mine.server)refresh()},1200)]
  signal.addEventListener('abort',()=>{loops.forEach(clearInterval);stage.querySelector('iframe')?.remove()},{once:true})
  if(visiting)prepareVisit()
  else refresh()
  const dispose=()=>{
    closed=true
    mounts.delete(refresh)
    leaveGuest()
    lifecycle.abort()
    if(owner===refresh){owner=null;for(const next of mounts)next()}
  }
  dispose.refresh=refresh
  return dispose
  }
  const root=document.querySelector('[data-party-network]')
  if(root){
    if(!root.querySelector('[data-sounds]')){
      const template=document.createElement('template')
      template.innerHTML=layout
      const fresh=template.content.firstElementChild
      root.replaceChildren(...fresh.childNodes)
    }
    style(root,root)
    mount(root)
  }
  if(!customElements.get('chirp-parties'))customElements.define('chirp-parties',class extends HTMLElement{
    static get observedAttributes(){return ['accent','brand-label','compact','layout']}
    attributeChangedCallback(){
      const root=this.shadowRoot?.querySelector('[data-party-network]')
      if(root)style(root,this)
    }
    connectedCallback(){
      if(this.dispose)return
      const shadow=this.shadowRoot||this.attachShadow({mode:'open'})
      const css=document.createElement('link'),template=document.createElement('template')
      css.rel='stylesheet'
      css.href='/party-games/party-games.css?v=244'
      template.innerHTML=layout
      shadow.replaceChildren(css,template.content.cloneNode(true))
      const root=shadow.querySelector('[data-party-network]')
      style(root,this)
      this.dispose=mount(root,this.getAttribute('view'))
    }
    refresh(){return this.dispose?.refresh()}
    disconnectedCallback(){this.dispose?.();this.dispose=null}
  })
})()
