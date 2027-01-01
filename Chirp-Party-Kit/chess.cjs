'use strict'
function match(Engine){
  const board=new Engine()
  function read(host){
    const end=board.isGameOver()
    return {board:board.board,side:host?'w':'b',turn:board.turn,ply:board.history.length,result:end.over?(end.winner?(end.winner==='w'?'White':'Black')+' wins by checkmate':'Draw · '+end.result.replaceAll('_',' ')):'',check:board.isCheck(board.turn)}
  }
  function move(host,data){
    const {from,to,promotion,ply}=data
    if(![from,to].every(v=>Number.isInteger(v)&&v>=0&&v<64)||ply!==board.history.length||board.turn!==(host?'w':'b')||board.isGameOver().over)throw Error('Refresh the board.')
    const r=from>>3,c=from%8
    if(board.getColor(board.board[r][c])!==board.turn)throw Error('Choose your piece.')
    const m=board.getLegalMoves(r,c).find(m=>m.to.r*8+m.to.c===to&&(!m.promotion||m.promotion.toLowerCase()===promotion))
    if(!m)throw Error('Choose a legal move.')
    board.makeMove(m)
  }
  return {read,move}
}
module.exports={match}
