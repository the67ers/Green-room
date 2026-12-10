import assert from 'node:assert/strict';
import {positions} from '../public/puzzles/positions.mjs';
import {Chess} from '../public/puzzles/rules.mjs';
import {asMove,attempt,newDeck,resume,solved,validDeck} from '../public/puzzles/play.mjs';

const deck=newDeck();
assert(validDeck(deck));assert.equal(new Set(deck.order).size,20);
const encode=m=>m.from+m.to+(m.promotion||'');
for(let start=0;start<20;start+=5){
  const five=deck.order.slice(start,start+5).map(id=>positions.find(p=>p.id===id));
  assert.equal(five.filter(p=>p.goal===1).length,3);
  assert.equal(five.filter(p=>p.goal===2).length,2);
}
for(const p of positions){
  const board=new Chess(p.fen),all=[];
  assert.equal(board.fen(),p.fen);
  // Enumerate every winning first move, every defense, and every legal mating finish.
  for(const first of board.moves({verbose:true})){
    board.move(first);
    if(board.in_checkmate())all.push([encode(first)]);
    else if(p.goal===2){
      const lines=[],replies=board.moves({verbose:true});
      for(const reply of replies){
        board.move(reply);const mates=board.moves({verbose:true}).filter(m=>m.san.endsWith('#'));board.undo();
        if(!mates.length){lines.length=0;break;}
        for(const mate of mates)lines.push([encode(first),encode(reply),encode(mate)]);
      }
      all.push(...lines);
    }
    board.undo();
  }
  assert.deepEqual(all.map(l=>l.join(' ')).sort(),p.lines.map(l=>l.join(' ')).sort(),p.id);
  for(const line of p.lines){
    const prefix=line.slice(0,-1),result=attempt(p,prefix,line.at(-1));
    assert.equal(result.kind,'solved');assert(result.board.in_checkmate());assert(solved(p,result.path));
  }
  if(p.goal===2){const r=attempt(p,[],p.lines[0][0]);assert.equal(r.kind,'continue');assert.equal(resume(p,r.path).board.fen(),r.board.fen());}
  const wrong=board.moves({verbose:true}).find(m=>!p.lines.some(l=>l[0]===encode(m)));
  assert.equal(attempt(p,[],encode(wrong)).kind,'retry');
  assert.equal(attempt(p,[],'a1a1').kind,'illegal');
  assert.equal(resume(p,['a1a1']).board.fen(),p.fen);
}
console.log('PASS: all 20 positions, every legal defense and mating finish, wrong and illegal moves, resuming progress, and balanced five-puzzle sets.');
