'use strict'
const social=require('./party-social.cjs')
const codePattern=/^[A-Z2-9]{8}$/
const namePattern=/^[a-z0-9][a-z0-9-]{0,99}$/
const socketPath=/^\/(?:api\/game-parties|party-games\/play)\/([A-Z2-9]{8})\/((?:[a-z]+-)?socket)$/
function message(data){
  const text=typeof data?.text==='string'?data.text.trim():''
  if(!text||text.length>500||typeof data.nonce!=='string'||!/^[\w-]{8,64}$/.test(data.nonce))throw Error('Enter a message up to 500 characters.')
  return {text,nonce:data.nonce}
}
function launchIssue(status,dest){
  if(status===401)return {code:'SIGN_IN',error:'Sign in again on the game site.'}
  if(status===403&&dest!=='iframe')return {code:'FRAME_REQUIRED',error:'Open the match in the party frame.'}
  if(status===403)return {code:'PLAYER_ACCESS',error:'The game server could not confirm this seat.'}
  if(status===404)return {code:'SEAT_ENDED',error:'This seat has closed. Rejoin the party.'}
  if(status===409)return {code:'ROUND_CHANGED',error:'The round has changed. Refresh the party.'}
  if(status===429)return {code:'BUSY',error:'Wait a few seconds before reconnecting.'}
  return {code:'GAME_UNAVAILABLE',error:'The game could not load. Try again shortly.'}
}
function control({directory,call}){
  function view(room,viewer,feed){
    if(!room)return null
    const item=feed.games.find(g=>g.id===room.game)
    if(!item||!codePattern.test(room.code))throw Error('Refresh the game catalog.')
    const league=room.game==='chirpetleague',playing=room.phase==='playing'||(!league&&room.phase==='selecting')
    const params=new URLSearchParams({round:room.round,match:room.code})
    if(room.game==='basket-bros')params.set('roomId',room.nativeRoom)
    const practice=!playing&&room.practice===true
    const wait=new URLSearchParams({round:room.round,practice:1})
    if(league)wait.set('embed','1')
    const member=room.members.find(m=>m.id===viewer)
    if(!member)throw Error('Reopen your party.')
    return {server:true,code:room.code,round:room.round,version:room.version,game:room.game,title:item.title,
      host:viewer===room.host,players:room.members.length,capacity:room.capacity||item.capacity,visibility:room.visibility,
      roster:room.members.map(m=>({name:m.name||m.display,site:m.site,host:room.host===m.id,me:m.id===viewer,score:m.score,ready:m.ready,watching:m.watching,place:m.place})),
      messages:room.messages,social:room.social===true,activity:room.activity||[],typing:(room.typing||[]).filter(m=>m.slot!==viewer),connected:room.connected,score:room.score,heat:room.heat,survivalPhase:room.survivalPhase,
      started:playing,phase:room.phase,reason:room.reason,map:room.map,track:room.track,side:member.side,
      practice,practicePath:practice?'/api/game-parties/'+room.code+'/wait?'+wait:null,
      path:playing?(league?'/api/game-parties/':'/party-games/play/')+room.code+'/court?'+params:null}
  }
  async function mine(user,feed){
    const info=await call(user,'/mine')
    return view(info.room,info.viewer,feed||await directory())
  }
  async function act(user,action,data={}){
    if(action==='create'){
      if(!namePattern.test(data.game||'')||!(await directory()).games.some(g=>g.id===data.game))throw Error('Choose a game from the catalog.')
      await call(user,'',{game:data.game})
    }else if(action==='join'){
      if(!/^[\w-]{24}$/.test(data.id||'')||!namePattern.test(data.game||''))throw Error('Refresh the party list.')
      await call(user,'/public/'+data.id+'/join',{game:data.game})
    }else if(action==='invite'){
      const id=String(data.code||'').trim().toUpperCase()
      if(!codePattern.test(id))throw Error('Enter the eight-character invite code.')
      await call(user,'/'+id+'/join',{})
    }else{
      const code=String(data.code||'')
      if(['message','typing','react'].includes(action)){
        if(!codePattern.test(code))throw Error('Reopen the party.')
        const feed=await directory()
        if(!feed.capabilities?.partyChat)throw Error('This server needs the party chat update.')
        if(action!=='message'&&!feed.capabilities?.partySocial)throw Error('Update the party service first.')
        const body=action==='message'?message(data):{...social.input(action,data),round:data.round}
        const info=await call(user,'/'+code+'/messages',body)
        return view(info.room,info.viewer,feed)
      }
      if(!codePattern.test(code)||!['visibility','start','switch','leave','map','rematch','track'].includes(action))throw Error('Reopen the party.')
      const body={round:data.round}
      if(action==='visibility')body.visibility=data.visibility
      if(action==='map')Object.assign(body,{map:data.map,restart:data.restart===true})
      if(action==='switch')body.game=data.game
      if(action==='track')Object.assign(body,{id:data.id,code:data.trackCode})
      if(action==='rematch')body.heat=data.heat
      await call(user,'/'+code+'/'+action,body)
      if(action==='leave')return null
    }
    return mine(user)
  }
  return {act,mine}
}
module.exports={control,codePattern,socketPath,launchIssue,message}
