'use strict'
const codePattern=/^[A-Z2-9]{8}$/
const namePattern=/^[a-z0-9][a-z0-9-]{0,99}$/
const socketPath=/^\/api\/game-parties\/([A-Z2-9]{8})\/((?:[a-z]+-)?socket)$/
function control({directory,call,base=''}){
  function view(room,viewer,feed){
    if(!room)return null
    const item=feed.games.find(g=>g.id===room.game)
    if(!item||!codePattern.test(room.code))throw Error('Refresh the game catalog.')
    const league=room.game==='chirpetleague',playing=room.phase==='playing'||(!league&&room.phase==='selecting')
    const params=new URLSearchParams({round:room.round,match:room.code})
    if(room.game==='basket-bros')params.set('roomId',room.nativeRoom)
    const member=room.members.find(m=>m.id===viewer)
    if(!member)throw Error('Reopen your party.')
    return {server:true,code:room.code,round:room.round,version:room.version,game:room.game,title:item.title,
      host:viewer===room.host,players:room.members.length,capacity:room.capacity||item.capacity,visibility:room.visibility,
      roster:room.members.map(m=>({name:m.display||m.name,host:room.host===m.id,me:m.id===viewer})),
      started:playing,phase:room.phase,reason:room.reason,map:room.map,track:room.track,side:member.side,
      path:playing?base+'/api/game-parties/'+room.code+'/court?'+params:null}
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
module.exports={control,codePattern,socketPath}
