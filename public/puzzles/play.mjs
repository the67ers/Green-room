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
const bank=new Map(positions.map(p=>[p.id,p]));
export function newDeck(size=5,reset=0) {
  const tiers=['Beginner','Intermediate','Advanced'].map(level=>
    shuffled(positions.filter(p=>p.difficulty===level).map(p=>p.id)));
  const order=[];
  // Alternate short and long tactics, spacing the harder defenses throughout a cycle.
  while(tiers.some(tier=>tier.length)){
    for(const i of [0,1,0,2,0,1,0,1,0,2])if(tiers[i].length)order.push(tiers[i].pop());
  }
  return {order,size,reset,index:0,paths:{}};
}

export function nextSet(deck,size=deck.size,reset=deck.reset){
  const current=deck.order.slice(0,deck.size);
  const remaining=deck.order.slice(deck.size);
  if(remaining.length<size){
    // Finish the pool even for sizes that don't divide 120. Keep the previous set
    // at the back so a reset never deals a puzzle that was just on screen.
    const excluded=new Set([...remaining,...current]);
    remaining.push(...newDeck().order.filter(id=>!excluded.has(id)),...current);
  }
  return {order:remaining,size,reset,index:0,paths:{}};
}

export function configureDeck(saved,size=5,reset=0){
  if(!Number.isInteger(size)||size<1||size>20)size=5;
  if(saved && saved.size===undefined && Array.isArray(saved.order) && saved.order.length===20 &&
      [0,5,10,15].includes(saved.start)){
    // Keep the user's active set from the original 20-position library.
    const active=saved.order.slice(saved.start,saved.start+5);
    const migrated=newDeck();
    migrated.order=[...active,...migrated.order.filter(id=>!active.includes(id))];
    migrated.paths=Object.fromEntries(active.filter(id=>saved.paths?.[id]).map(id=>[id,saved.paths[id]]));
    saved={...migrated,index:saved.index};
  }
  if(!validDeck(saved))return newDeck(size,reset);
  if(saved.reset!==reset)return nextSet(saved,size,reset);
  const deck={...saved,size,index:Math.min(saved.index,size-1)};
  if(deck.order.length<size){
    deck.order=[...deck.order,...newDeck().order.filter(id=>!deck.order.includes(id))];
  }
  return deck;
}
export function resume(position,path=[]) {
  const board=new Chess(position.fen);
  if(!Array.isArray(path)||!position.lines.some(line=>path.length<=line.length&&path.every((m,i)=>m===line[i])))return {board,path:[]};
  for(const uci of path)board.move(asMove(uci));
  return {board,path:[...path]};
}
export function validDeck(d) {
  return d && Number.isInteger(d.size) && d.size>=1 && d.size<=20 && Number.isSafeInteger(d.reset) &&
    Array.isArray(d.order) && d.order.length>=d.size && d.order.length<=positions.length &&
    new Set(d.order).size===d.order.length && d.order.every(id=>bank.has(id)) &&
    Number.isInteger(d.index) && d.index>=0 && d.index<d.size &&
    d.paths && typeof d.paths==='object' && !Array.isArray(d.paths);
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
