import assert from 'node:assert/strict';
import {positions} from '../public/puzzles/positions.mjs';
import {Chess} from '../public/puzzles/rules.mjs';
import {asMove,attempt,configureDeck,nextSet,newDeck,resume,solved,validDeck} from '../public/puzzles/play.mjs';

const deck=newDeck();
assert(validDeck(deck));
assert.equal(positions.length,120);
assert.equal(new Set(positions.map(p=>p.fen.split(' ')[0])).size,120);
assert.equal(new Set(deck.order).size,120);
for(let start=0;start<120;start+=5){
  const set=deck.order.slice(start,start+5).map(id=>positions.find(p=>p.id===id));
  assert.equal(new Set(set.map(p=>p.difficulty)).size,3);
}
for(let size=1;size<=20;size++){
  let d=newDeck(size),seen=[];
  while(seen.length<120){
    assert(validDeck(d));
    const current=d.order.slice(0,size);
    seen.push(...current);
    const fresh=configureDeck(d,size,d.reset+1);
    assert(!fresh.order.slice(0,size).some(id=>current.includes(id)));
    assert.deepEqual(configureDeck(fresh,size,fresh.reset),fresh);
    d=nextSet(d);
  }
  assert.equal(new Set(seen.slice(0,120)).size,120);
}
const old={order:positions.slice(0,20).map(p=>p.id),start:15,index:3,paths:{[positions[18].id]:positions[18].lines[0]}};
const migrated=configureDeck(old);
assert.deepEqual(migrated.order.slice(0,5),old.order.slice(15));
assert.equal(migrated.index,3);
assert.deepEqual(configureDeck(migrated,9).paths,old.paths);
assert.equal(configureDeck(migrated,1).index,0);
assert.deepEqual(configureDeck(migrated,5,1).paths,{});
const encode=m=>m.from+m.to+(m.promotion||'');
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
console.log('PASS: all 120 positions, every legal defense and mating finish, wrong and illegal moves, resuming progress, and balanced five-puzzle sets.');
