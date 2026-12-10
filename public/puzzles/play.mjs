import {Chess} from './rules.mjs';
import {positions} from './positions.mjs';

export const asMove = uci => ({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]});
const asUci = move => move.from + move.to + (move.promotion || '');
const pieceName = {p:'pawn',r:'rook',n:'knight',b:'bishop',q:'queen',k:'king'};
export {pieceName};

function shuffled(list) {
  const copy=[...list];
  for(let i=copy.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}
  return copy;
}
export function newDeck() {
  const easy=shuffled(positions.filter(p=>p.goal===1));
  const longer=shuffled(positions.filter(p=>p.goal===2));
  const order=[];
  for(let i=0;i<4;i++)order.push(...easy.splice(0,3),...longer.splice(0,2));
  return {order:order.map(p=>p.id),start:0,index:0,paths:{}};
}
export function resume(position,path=[]) {
  const board=new Chess(position.fen);
  if(!Array.isArray(path)||!position.lines.some(line=>path.length<=line.length&&path.every((m,i)=>m===line[i])))return {board,path:[]};
  for(const uci of path)board.move(asMove(uci));
  return {board,path:[...path]};
}
export function validDeck(d) {
  return d && Array.isArray(d.order) && d.order.length===positions.length && new Set(d.order).size===positions.length &&
    d.order.every(id=>positions.some(p=>p.id===id)) && [0,5,10,15].includes(d.start) && Number.isInteger(d.index) &&
    d.index>=0&&d.index<5 && d.paths && typeof d.paths==='object' && !Array.isArray(d.paths);
}
export function solved(position,path) {
  return Array.isArray(path)&&position.lines.some(line=>line.length===path.length&&line.every((m,i)=>m===path[i]));
}

// Show a concrete defense to a wrong move, then let the player retry from the saved position.
function defend(board, remaining) {
  const replies=board.moves({verbose:true});
  if(remaining>1){
    for(const reply of replies){
      board.move(reply);
      const canMate=board.moves().some(san=>san.endsWith('#'));
      board.undo();
      if(!canMate)return reply;
    }
  }
  return replies.find(m=>m.san.endsWith('#')) || replies.find(m=>m.san.includes('+')) || replies[0];
}
export function attempt(position,saved,uci) {
  const {board,path}=resume(position,saved);
  const move=board.move(asMove(uci));
  if(!move)return {kind:'illegal',board,path,message:'That move is illegal here. Choose a highlighted square, keeping your king safe.'};
  const continuation=position.lines.filter(line=>path.every((m,i)=>m===line[i])&&line[path.length]===uci);
  if(!continuation.length){
    const reply=defend(board,position.goal-Math.floor(path.length/2));
    if(!reply)return {kind:'retry',board,path,last:uci,message:move.san+' leaves a stalemate. Try again and give the king check.'};
    board.move(reply);
    return {kind:'retry',board,path,last:asUci(reply),message:move.san+' is legal. After '+reply.san+', '+(board.in_checkmate()?'your king is checkmated.':'the forced mate in this puzzle is gone.')+' Try another move.'};
  }
  path.push(uci);
  if(board.in_checkmate())return {kind:'solved',board,path,last:uci,message:'Solved! '+position.explanation};
  const defenses=[...new Set(continuation.map(line=>line[path.length]))];
  const reply=defenses[Math.floor(Math.random()*defenses.length)];
  const answer=board.move(asMove(reply));
  path.push(reply);
  return {kind:'continue',board,path,last:reply,message:move.san+' is right. Your opponent plays '+answer.san+'. Find the checkmate.'};
}
