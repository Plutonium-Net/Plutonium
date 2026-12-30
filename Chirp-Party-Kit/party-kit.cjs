'use strict'
const {randomBytes,randomInt}=require('node:crypto')
const path=require('node:path')
const makeID=()=>randomBytes(18).toString('base64url')
function create({origin=process.env.CHIRP_PARTY_ORIGIN||'https://chirp0.com',key=process.env.CHIRP_PARTY_KEY,localPaths={},Chess,guestGames=[],request=fetch,now=Date.now}={}){
  if(!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/.test(origin)||!/^cpg_[\w-]{43}$/.test(key||''))throw Error('Configure the Chirp origin and party API key on your server.')
  const paths=new Map(Object.entries(localPaths))
  for(const value of paths.values())if(typeof value!=='string'||!/^\/[a-z0-9_-][a-z0-9_./-]*$/i.test(value)||value.includes('..')||value.includes('//'))throw Error('Use local game paths.')
  if(Chess)paths.set('chirp-chess',null)
  const visiting=new Set(guestGames)
  if(Chess)visiting.add('chirp-chess')
  for(const game of visiting)if(!paths.has(game))throw Error('Guest seats need a configured local game.')
  const base=origin+'/api/party-partners/v1'
  const members=new Map(),parties=new Map()
  const guestSeats=new Map(),gamePasses=new Map()
  let until=0,cached,loading,closed=false,dirty=false,pending,enabled=false
  async function call(name,method='GET',body){
    const result=await request(base+'/'+name,{method,headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(6500)})
    if(!result.ok){
      if([401,403].includes(result.status)){
        enabled=false;cached=null;until=0
        for(const r of parties.values())r.listing=null
      }
      throw Error('Party API returned HTTP '+result.status)
    }
    return result.json()
  }
  function directory(fresh=false){
    if(!fresh&&cached&&until>now())return Promise.resolve(cached)
    if(!loading)loading=call('directory').then(result=>{
      if(!Array.isArray(result.games)||!Array.isArray(result.rooms)||new URL(result.site).origin!==result.site)throw Error('Unexpected game directory.')
      enabled=true
      until=now()+3000
      cached={...result,games:result.games.map(g=>({...g,local:paths.has(g.id)}))}
      return cached
    }).finally(()=>{loading=null})
    return loading
  }
  async function launch(input){
    if(typeof input?.id!=='string'&&typeof input?.game!=='string')throw Error('Choose a game or party.')
    const result=await call('launch','POST',input.id?{id:input.id}:{game:input.game})
    const u=new URL(result.url)
    const allowed=result.kind==='visit'?/^\/party-games\/visit\/[\w-]{24}$/.test(u.pathname)&&/^#[\w-]{24}$/.test(u.hash):
      result.kind==='local'?/^\/party-games\/join\/[\w-]{24}$/.test(u.pathname)&&!u.hash:
      result.kind==='hosted'&&u.origin===origin&&/^\/games\/parties\/network\/[\w-]{24}$/.test(u.pathname)&&!u.hash
    if(u.protocol!=='https:'||u.username||u.password||u.search||!allowed)throw Error('Invalid game launch.')
    return result
  }
  function sync(){
    if(!paths.size)return Promise.resolve()
    dirty=true
    if(!pending)pending=(async()=>{
      while(dirty){
        dirty=false
        const rooms=[]
        for(const r of parties.values())if(r.listing)rooms.push({id:r.listing,game:r.game.id,visibility:'public',players:r.players.size,started:r.started,guests:visiting.has(r.game.id)})
        await call('rooms','PUT',{rooms})
        until=0
      }
    })().finally(()=>{pending=null})
    return pending
  }
  function publish(){sync().catch(()=>{})}
  function release(user,seat){
    if(seat.access)guestSeats.delete(seat.access)
    if(seat.gamePass)gamePasses.delete(seat.gamePass)
    members.delete(user)
  }
  function remove(user){
    const r=members.get(user)
    if(!r)return false
    release(user,r.players.get(user));r.players.delete(user)
    if(user===r.owner||r.chess){
      for(const [id,seat] of r.players)release(id,seat)
      parties.delete(r.code)
      r.players.clear()
    }
    return !!r.listing
  }
  function sweep(){
    let changed=false
    for(const [pl,r] of members)if(now()-r.players.get(pl).seen>90000||now()-r.created>7200000)changed=remove(pl)||changed
    if(changed)publish()
  }
  function validate(user){
    if(!closed&&typeof user==='symbol'&&members.has(user))return
    if(typeof user!=='string'||!user.trim()||user.length>200||closed)throw Error('A signed-in player is required.')
  }
  function mine(user){
    validate(user);sweep()
    const r=members.get(user)
    if(!r)return null
    const me=r.players.get(user)
    me.seen=now()
    return {...(me.access?{guest:true,...(r.started&&me.gamePass?{gamePass:me.gamePass}:{})}:{code:r.code,seat:me.seat}),game:r.game.id,title:r.game.title,capacity:r.game.capacity,players:r.players.size,started:r.started,host:r.owner===user,
      visibility:r.listing?'public':'private',path:r.started?paths.get(r.game.id):null,...(r.chess?{chess:r.chess.read(r.owner===user)}:{})}
  }
  function add(user,r,visit){
    if(!r||r.started||r.players.size>=r.game.capacity||members.has(user))throw Error('Party unavailable or already in another party.')
    members.set(user,r)
    r.players.set(user,{seat:makeID(),seen:now(),...visit})
    if(visit){
      guestSeats.set(visit.access,user)
      if(visit.gamePass)gamePasses.set(visit.gamePass,user)
    }
    if(r.listing)publish()
    return mine(user)
  }
  async function admit(id,token){
    const valid=value=>typeof value==='string'&&/^[\w-]{24}$/.test(value)
    if(!valid(id)||!valid(token)||closed)throw Error('Reopen this party.')
    const room=Array.from(parties.values()).find(r=>r.listing===id)
    if(!room||!visiting.has(room.game.id)||room.started||room.players.size>=room.game.capacity)throw Error('Unavailable party.')
    const invitation=await call('admit','POST',{token})
    sweep()
    if(closed||invitation.id!==id||room.listing!==id||parties.get(room.code)!==room||invitation.game!==room.game.id)throw Error('This listing changed.')
    const access=makeID()
    const mine=add(Symbol(),room,{access,gamePass:paths.get(room.game.id)?makeID():null})
    return {access,mine}
  }
  async function visit(access,op,data={}){
    sweep()
    const user=guestSeats.get(access)
    if(!user||closed)throw Error('This guest seat ended.')
    if(op==='state')return {mine:mine(user)}
    if(op!=='leave'&&op!=='move')throw Error('Only players can use this action.')
    return {mine:await act(user,op,data)}
  }
  async function act(user,action,data={}){
    validate(user);sweep()
    if(action==='leave'){if(remove(user))publish();return null}
    if(action==='create'){
      const g=(await directory()).games.find(x=>x.id===data.game&&x.local)
      if(!g||members.has(user)||parties.size>=64||closed)throw Error('Cannot create this game.')
      const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
      let code
      do {code=Array.from({length:8},()=>letters[randomInt(letters.length)]).join('')}while(parties.has(code))
      const r={matchId:makeID(),game:g,owner:user,code,listing:null,created:now(),players:new Map(),started:false}
      parties.set(code,r)
      return add(user,r)
    }
    if(action==='invite')return add(user,parties.get(String(data.code||'').toUpperCase()))
    if(action==='join'){
      const dir=await directory(true)
      const row=dir.rooms.find(x=>x.kind==='local'&&x.joinable&&x.url===dir.site+'/party-games/join/'+data.id)
      if(!enabled||!row)throw Error('This party is no longer public.')
      return add(user,Array.from(parties.values()).find(r=>r.listing===data.id&&r.game.id===row.game))
    }
    const room=members.get(user)
    if(action==='move'&&room?.chess){
      room.chess.move(room.owner===user,data)
      return mine(user)
    }
    if(!room||room.owner!==user)throw Error('Only the current host can do that.')
    if(action==='visibility'){
      if(!['public','private'].includes(data.visibility))throw Error('Choose a visibility.')
      const listing=room.listing=data.visibility==='public'?(room.listing||makeID()):null
      try{await sync()}catch{
        if(room.listing===listing)room.listing=null
        publish()
        throw Error('Room set to private. Directory sync is unavailable.')
      }
    }else if(action==='start'){
      if(room.started||room.players.size<2)throw Error('Wait for another player.')
      if(Chess&&room.game.id==='chirp-chess')room.chess=require('./chess.cjs').match(Chess)
      room.started=true
      if(room.listing)publish()
    }else throw Error('Unknown operation.')
    return mine(user)
  }
  const pulse=paths.size&&setInterval(()=>{sweep();if(Array.from(parties.values()).some(r=>r.listing))publish()},12000)
  if(pulse)pulse.unref()
  function mount(app,{access,write,player,csrf}){
    if([access,write,player,csrf].some(f=>typeof f!=='function'))throw Error('Pass your sign-in, write checks, player ID and CSRF functions.')
    const prefix='/party-games'
    const page=async(req,res)=>{
      try{
        const {site,hosts}=await directory()
        res.set({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'})
        if(req.params.id){
          if(!/^[\w-]{24}$/.test(req.params.id))return res.sendStatus(404)
          const allowed=Array.from(new Set([origin,site,...(hosts||[])])).filter(u=>/^https:\/\/[a-z0-9.-]+$/.test(u))
          res.removeHeader('X-Frame-Options')
          res.set('Content-Security-Policy',"default-src 'self'; frame-ancestors 'self' "+allowed.join(' ')+"; object-src 'none'; base-uri 'none'")
        }
        res.sendFile(path.join(__dirname,'party-games.html'))
      }catch{res.status(503).send('Party access unavailable.')}
    }
    const handle=fn=>async(req,res)=>{
      res.set('Cache-Control','private, no-store')
      try{res.json(await fn(req,res))}
      catch{res.status(409).json({error:'Party unavailable. Check your sign-in and refresh.'})}
    }
    app.get(prefix,access,page)
    app.get(prefix+'/join/:id',access,page)
    if(visiting.size){
      app.get(prefix+'/visit/:id',page)
      app.post(prefix+'/visit/:action',handle(async req=>{
        const site=cached?.site||(await directory()).site
        if(req.get('origin')!==site||!req.is('application/json'))throw Error('Invalid game action.')
        const op=req.params.action
        if(op==='admit')return admit(req.body?.id,req.body?.token)
        return visit(req.get('x-party-seat'),op,req.body)
      }))
    }
    for(const file of ['widget.js','party-games.css'])app.get(prefix+'/'+file,(_req,res)=>res.sendFile(path.join(__dirname,file)))
    app.get(prefix+'/directory',access,handle(async(req,res)=>{
      const user=player(req),active=mine(user)
      let feed
      try{feed=await directory()}
      catch(e){
        if(!active)throw e
        feed={games:[],rooms:[],offline:true}
      }
      return {...feed,csrf:await csrf(req,res),mine:mine(user),local:!!paths.size}
    }))
    app.post(prefix+'/launch',access,write,handle(req=>launch(req.body)))
    app.post(prefix+'/room/:action',access,write,handle(async req=>({mine:await act(player(req),req.params.action,req.body)})))
  }
  function match(user,game){
    const current=mine(user)
    if(!current?.started||current.game!==game)return null
    const room=members.get(user)
    return {matchId:room.matchId,seat:room.players.get(user).seat,host:current.host,players:room.players.size}
  }
  function visitMatch(pass,game){
    sweep()
    const user=gamePasses.get(pass)
    if(!user||members.get(user)?.game.id!==game)return null
    return match(user,game)
  }
  return {directory,launch,act,mine,mount,sync,match,admit,visit,visitMatch,close:async()=>{closed=true;clearInterval(pulse);members.clear();parties.clear();guestSeats.clear();gamePasses.clear();await sync()}}
}
module.exports={create}
