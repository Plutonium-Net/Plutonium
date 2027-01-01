(()=>{
  const API='https://api.plutoniumnet.work'
  const layout="<main data-party-network aria-label=\"Chirp multiplayer\">\n<header><div><span>Chirp Parties</span><h1>Multiplayer</h1></div><input aria-label=\"Search games and sites\" type=\"search\" placeholder=\"Search games and sites\"></header>\n<p role=\"status\">Looking for games\u2026</p>\n<section data-guest hidden></section>\n<section data-room hidden></section>\n<div data-directory hidden>\n<section><div class=\"directory-bar\"><h2>Public parties <small data-total></small></h2><button type=\"button\" data-refresh>Refresh</button></div><div data-rooms class=\"tiles\"></div></section>\n<section><h2>Start a game</h2><p>New parties are private. You can list yours from the party menu.</p>\n<form hidden><input placeholder=\"Private code\" required maxlength=\"8\" pattern=\"[A-Za-z2-9]{8}\" aria-label=\"Private party code\"><button>Join with code</button></form>\n<div class=\"tiles\" data-games></div></section>\n</div>\n<dialog><header><b></b><button data-close>Close</button></header></dialog>\n</main>"
  function mount(root,compact=false){
  if(compact)root.dataset.compact=''
  const lifecycle=new AbortController()
  const signal=lifecycle.signal
  const find=k=>root.querySelector(k),status=find('[role=status]'),room=find('[data-room]'),stage=find('dialog'),guest=find('[data-guest]'),search=find('[type=search]')
  const make=(tag,str)=>{const node=document.createElement(tag);node.textContent=str||'';return node}
  let state,busy=false,reading=false,last='',roomKey='',revision=0
  const joining=location.pathname.match(/^\/party-games\/join\/([\w-]{24})$/)?.[1]
  const visiting=location.pathname.match(/^\/party-games\/visit\/([\w-]{24})$/)?.[1]
  let token=visiting?location.hash.slice(1):'',access='',closed=false
  if(visiting)history.replaceState(null,'',location.pathname)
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
    finally{busy=false}
  }
  async function api(url,body){
    const response=await fetch(API+'/party-games/'+url,{credentials:'include',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000),...(body?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':state.csrf},body:JSON.stringify(body)}:{})})
    if(response.status===401||response.status===403)throw Object.assign(Error('Sign in on this site and refresh the party list.'),{signIn:true})
    if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||'Party unavailable. Check your account and try again.')
    return response.json()
  }
  async function act(op,body={}){
    if(state?.server&&state.mine)body={code:state.mine.code,round:state.mine.round,...body}
    const result=visiting?await visitor(op,body):await api('room/'+op,body)
    if(visiting&&op==='leave')return finish()
    state.mine=result.mine
    draw()
  }
  async function visitor(op,body={}){
    const response=await fetch(API+'/party-games/visit/'+op,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Party-Seat':access},body:JSON.stringify(body),signal:AbortSignal.timeout(11000)})
    if(!response.ok){
      if(op==='state'&&[403,409,410].includes(response.status))finish('This seat has closed. Reopen the party list.')
      throw Error('That action is unavailable. Check the room and try again.')
    }
    return response.json()
  }
  function finish(message='You left the party. You can close this panel.'){
    access='';token='';closed=true;state=null
    room.replaceChildren()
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
    fetch(API+'/party-games/visit/leave',{method:'POST',body:'{}',credentials:'omit',redirect:'error',keepalive:true,headers:{'Content-Type':'application/json','X-Party-Seat':access}}).catch(()=>{})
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
    events=new EventSource(API+'/api/game-parties/'+code+'/events',{withCredentials:true})
    function update(){
      clearTimeout(queued)
      queued=setTimeout(refresh,80)
    }
    events.addEventListener('room',e=>{
      let report
      try{report=JSON.parse(e.data)}catch{}
      if(report?.version!==state?.mine?.version)update()
    })
    events.addEventListener('closed',()=>{watch('');update()})
    events.addEventListener('match-unavailable',()=>{status.textContent='Match connection interrupted. Reconnect from the party controls.'})
  }
  signal.addEventListener('abort',()=>watch(''),{once:true})
  function renderMatch(me){
    watch(me.code)
    const sig=JSON.stringify(me)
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
      const badge=make('span',member.name+(member.me?' · You':'')+(member.host?' · Host':''))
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
        controls.append(action('Play again',()=>act('rematch')))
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
    const current=room.querySelector('iframe')
    let next=current
    if(current&&current.getAttribute('src')!==me.path){current.remove();next=null}
    if(me.started&&me.path){
      const local=me.path?.startsWith(API)?me.path.slice(API.length):me.path
      if(!/^\/api\/game-parties\/[A-Z2-9]{8}\/court\?/.test(local))throw Error('Refresh your game.')
      if(!next){
        next=frame(me.path,me.title)
        next.addEventListener('load',()=>{
          try{
            if(next.contentDocument?.contentType==='application/json'||next.contentDocument?.contentType==='text/plain')status.textContent='Unable to start this round. Check the game server and reconnect.'
          }catch{}
        })
      }
      controls.append(action('Fullscreen',()=>next.requestFullscreen()),action('Reconnect',()=>{next.src=me.path}))
    }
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
    if(!me.started){
      panel.append(make('p',me.reason||(me.players<2?'Share your invite code or make this party public.':me.host?'Choose an arena and start when everyone is ready.':'Waiting for the host to start.')))
    }else if(next&&!room.contains(next))room.append(next)
  }
  window.addEventListener('message',e=>{
    const game=room.querySelector('iframe')
    if(!game||e.origin!==location.origin||e.source!==game.contentWindow||!state?.mine?.server)return
    if(e.data?.type==='chirpetleague:load-error')status.textContent='Chirpetleague could not load. Check the installed build and reconnect.'
    if(e.data?.type==='chirpetleague:leave')execute(()=>act('leave'))
  },{signal})


  function draw(){
    const me=state.mine
    find('[data-directory]').hidden=!!me||!!joining||!!visiting
    search.hidden=!!me||!!joining||!!visiting
    room.hidden=!me;guest.hidden=!joining||!!me
    if(me?.server)return renderMatch(me)
    watch('')
    if(!me){room.replaceChildren();roomKey=''}
    if(me){
      const signature=JSON.stringify(me)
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
    const key=JSON.stringify([q,state.rooms,state.games])
    if(key===last)return
    last=key
    const games=find('[data-games]'),rooms=find('[data-rooms]')
    games.replaceChildren();rooms.replaceChildren()
    for(const [rows,box] of [[state.rooms,rooms],[state.games,games]])for(const item of rows){
      if(!(item.title+' '+(item.site||'')).toLowerCase().includes(q))continue
      const hosting=box===games
      const card=make('article'),info=make('div')
      info.append(make('strong',item.title),make('small',hosting?(item.local?'On this site':'On Chirp')+' · Up to '+item.capacity:(item.site+' · '+item.players+' / '+item.capacity+' players')))
      card.append(info,action(hosting?'Start':item.joinable?'Join':item.players===item.capacity?'Full':'In game',()=>open(item,hosting),!hosting&&!item.joinable))
      box.append(card)
    }
    const total=state.rooms.filter(x=>(x.title+' '+x.site).toLowerCase().includes(q)).reduce((n,r)=>n+r.players,0)
    find('[data-total]').textContent=rooms.children.length?rooms.children.length+' · '+total+(total===1?' player':' players'):''
    find('form').hidden=!state.local
    if(!rooms.children.length)rooms.append(make('p','No matching public parties right now.'))
    if(!games.children.length)games.append(make('p','No matching games.'))
  }
  async function refresh(){
    if(busy||reading||stage.open||document.hidden||closed||signal.aborted||(visiting&&!access))return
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
        status.textContent=e.signIn?e.message:'Connection interrupted. Retrying…'
        find('[data-rooms]').replaceChildren()
        find('[data-total]').textContent=''
        if(state?.rooms)state.rooms=[]
        last=''
      }
    }finally{reading=false}
  }
  const form=find('form')
  form.onsubmit=e=>{e.preventDefault();execute(()=>act('invite',{code:form.querySelector('input').value}))}
  search.oninput=()=>state&&draw()
  find('[data-close]').onclick=()=>stage.close()
  stage.onclose=()=>{stage.querySelector('iframe')?.remove();refresh()}
  find('[data-refresh]').onclick=refresh
  document.addEventListener('visibilitychange',refresh,{signal})
  window.addEventListener('pageshow',refresh,{signal})
  if(visiting){
    window.addEventListener('pagehide',leaveGuest,{signal})
    window.addEventListener('message',e=>{
      const game=room.querySelector('iframe')
      if(!game||game.contentWindow!==e.source||e.origin!==location.origin||e.data?.type!=='chirp:request-seat'||!state?.mine?.gamePass)return
      game.contentWindow.postMessage({type:'chirp:seat',game:state.mine.game,pass:state.mine.gamePass},location.origin)
    },{signal})
  }
  const loops=[setInterval(refresh,4000),setInterval(()=>{if(state?.mine?.chess)refresh()},1200)]
  signal.addEventListener('abort',()=>{loops.forEach(clearInterval);stage.querySelector('iframe')?.remove()},{once:true})
  if(visiting)prepareVisit()
  else refresh()
  return ()=>{leaveGuest();lifecycle.abort()}
  }
  const root=document.querySelector('[data-party-network]')
  if(root)mount(root)
  if(!customElements.get('chirp-parties'))customElements.define('chirp-parties',class extends HTMLElement{
    connectedCallback(){
      if(this.dispose)return
      const shadow=this.shadowRoot||this.attachShadow({mode:'open'})
      const css=document.createElement('link'),template=document.createElement('template')
      css.rel='stylesheet'
      css.href='/party-games/party-games.css'
      template.innerHTML=layout
      shadow.replaceChildren(css,template.content.cloneNode(true))
      this.dispose=mount(shadow.querySelector('[data-party-network]'),this.getAttribute('view')==='public')
    }
    disconnectedCallback(){this.dispose?.();this.dispose=null}
  })
})()
