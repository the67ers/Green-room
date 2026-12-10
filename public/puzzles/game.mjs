import {positions} from './positions.mjs';
import {asMove,attempt,newDeck,pieceName,resume,solved,validDeck} from './play.mjs';
const el=id=>document.getElementById(id);
const symbols='/puzzles/pieces.svg#';
const bank=new Map(positions.map(p=>[p.id,p]));
let key,deck,position,board,selected,last,retrying,promotion,focusSquare;
let initialized=false;
const memory=new Map();
function persist(){memory.set(key,deck);try{localStorage.setItem(key,JSON.stringify(deck));}catch{}}
function readDeck(){
  let data=memory.get(key);
  try{const raw=localStorage.getItem(key);if(raw)data=JSON.parse(raw);}catch{}
  return validDeck(data)?data:newDeck();
}
function report(text,tone=''){const box=el('puzzleFeedback');box.textContent=text;box.dataset.tone=tone;}
function done(id){return solved(bank.get(id),deck.paths[id]);}
function group(){return deck.order.slice(deck.start,deck.start+5);}
function hasWon(){return done(position.id);}
function coords(){
  const white=position.fen.split(' ')[1]==='w';
  return {files:[...(white?'abcdefgh':'hgfedcba')],ranks:[...(white?'87654321':'12345678')]};
}
function renderBoard(restoreFocus=false){
  const container=el('puzzleBoard'),{files,ranks}=coords(),targets=new Set(selected?board.moves({square:selected,verbose:true}).map(m=>m.to):[]);
  const cells=[];
  for(const rank of ranks)for(const file of files){
    const sq=file+rank,p=board.get(sq),button=document.createElement('button');
    button.type='button';button.dataset.square=sq;
    const dark=('abcdefgh'.indexOf(file)+Number(rank))%2===1;
    button.className=['sq',dark?'dark':'',p?'occupied':'',selected===sq?'selected':'',targets.has(sq)?'target':'',last&&[last.slice(0,2),last.slice(2,4)].includes(sq)?'last':''].join(' ');
    button.tabIndex=focusSquare===sq?0:-1;
    button.setAttribute('aria-label',sq+(p?', '+(p.color==='w'?'white ':'black ')+pieceName[p.type]:', empty')+(targets.has(sq)?', legal destination':''));
    button.setAttribute('aria-pressed',String(selected===sq));
    if(p){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      const use=document.createElementNS(svg.namespaceURI,'use');use.setAttribute('href',symbols+p.color+p.type);
      svg.setAttribute('viewBox','0 0 64 64');svg.setAttribute('aria-hidden','true');svg.append(use);button.append(svg);}
    cells.push(button);
  }
  container.replaceChildren(...cells);
  if(restoreFocus)container.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
}
function renderDetails(){
  const ids=group(),score=ids.filter(done).length;
  el('puzzleScore').textContent=score+' / 5 solved';
  const steps=ids.map((id,i)=>{
    const b=document.createElement('button');b.type='button';b.dataset.index=i;b.textContent=done(id)?'✓':i+1;
    b.setAttribute('aria-label','Puzzle '+(i+1)+(done(id)?', solved':''));
    if(i===deck.index)b.setAttribute('aria-current','step');
    b.classList.toggle('done',done(id));return b;
  });
  el('puzzleSteps').replaceChildren(...steps);
  el('puzzleTurn').textContent=(position.fen.split(' ')[1]==='w'?'White':'Black')+' to play';
  el('puzzleGoal').textContent='Mate in '+(position.goal===1?'one':'two');
  el('puzzleTitle').textContent=position.title;
  el('puzzleHint').hidden=hasWon()||retrying;
  el('puzzleNext').hidden=!hasWon()&&!retrying;
  el('puzzleNext').textContent=retrying?'Try again':score===5?'Next five puzzles':'Next puzzle';
  el('puzzlePromotion').hidden=!promotion;
}
function startPosition(){
  position=bank.get(group()[deck.index]);
  const restored=resume(position,deck.paths[position.id]);board=restored.board;deck.paths[position.id]=restored.path;
  selected=null;retrying=false;promotion=null;last=restored.path.at(-1);
  const {files,ranks}=coords();focusSquare=board.moves({verbose:true})[0]?.from||files[0]+ranks[0];
  for(const [kind,labels] of [['files',files],['ranks',ranks]]){
    document.querySelector('.puzzle-'+kind).replaceChildren(...labels.map(label=>{const s=document.createElement('span');s.textContent=label;return s;}));
  }
  if(hasWon())report('Solved! '+position.explanation,'good');
  else if(last)report('Your opponent played '+last.slice(0,2)+' to '+last.slice(2,4)+'. Find the checkmate.');
  else report('Select a piece, then its destination.');
  renderDetails();renderBoard();persist();
}
function play(uci){
  const result=attempt(position,deck.paths[position.id],uci);board=result.board;last=result.last;selected=null;promotion=null;
  retrying=result.kind==='retry';deck.paths[position.id]=result.path;persist();
  report(result.message,retrying||result.kind==='illegal'?'retry':'good');
  renderDetails();renderBoard(true);
}
function clickSquare(sq){
  focusSquare=sq;
  if(retrying){report('Choose Try again to return to the position before your move.','retry');return;}
  if(hasWon()){report('Solved! '+position.explanation,'good');return;}
  if(promotion){report('Choose your promotion piece below the board.');return;}
  const p=board.get(sq);
  if(p?.color===board.turn()){
    selected=selected===sq?null:sq;
    const n=selected?board.moves({square:sq}).length:0;
    report(selected?(n?'Choose a highlighted destination for the '+pieceName[p.type]+'.':'This '+pieceName[p.type]+' has no legal move. Choose another piece.'):'Select a piece, then its destination.');
    renderBoard(true);return;
  }
  if(!selected){report('Select one of your own pieces first.','retry');return;}
  const choices=board.moves({square:selected,verbose:true}).filter(m=>m.to===sq);
  if(!choices.length){report('The '+pieceName[board.get(selected).type]+' cannot legally move from '+selected+' to '+sq+'. Try a highlighted square.','retry');renderBoard(true);return;}
  if(choices.some(m=>m.promotion)){
    promotion=selected+sq;renderDetails();report('Choose the piece your pawn promotes to.');
    el('puzzlePromotion').querySelector('button').focus();return;
  }
  play(selected+sq);
}
function initialize(){
  el('puzzleBoard').onclick=e=>{const cell=e.target.closest('[data-square]');if(cell)clickSquare(cell.dataset.square);};
  el('puzzleBoard').onkeydown=e=>{
    const directions={ArrowUp:-8,ArrowDown:8,ArrowLeft:-1,ArrowRight:1};
    if(!(e.key in directions))return;
    e.preventDefault();const cells=[...el('puzzleBoard').children],index=cells.indexOf(e.target),next=index+directions[e.key];
    if(next<0||next>=64||(Math.abs(directions[e.key])===1&&Math.floor(index/8)!==Math.floor(next/8)))return;
    e.target.tabIndex=-1;cells[next].tabIndex=0;focusSquare=cells[next].dataset.square;cells[next].focus();
  };
  for(const type of ['q','r','b','n']){
    const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=pieceName[type];
    button.onclick=()=>{if(promotion)play(promotion+type);};el('puzzlePromotion').querySelector('div').append(button);
  }
  el('puzzleSteps').onclick=e=>{const b=e.target.closest('[data-index]');if(b){deck.index=Number(b.dataset.index);startPosition();el('puzzleSteps').children[deck.index].focus();}};
  el('puzzleNext').onclick=()=>{
    if(retrying){startPosition();el('puzzleBoard').querySelector('[tabindex="0"]').focus();return;}
    const ids=group();
    if(ids.every(done)){if(deck.start===15)deck=newDeck();else{deck.start+=5;deck.index=0;}}
    else{for(let i=1;i<=5;i++){const index=(deck.index+i)%5;if(!done(ids[index])){deck.index=index;break;}}}
    startPosition();el('puzzleBoard').querySelector('[tabindex="0"]').focus();
  };
  el('puzzleHint').onclick=()=>{
    if(hasWon()||retrying||promotion)return;
    const path=deck.paths[position.id]||[],line=position.lines.find(l=>path.every((m,i)=>m===l[i]));
    const move=asMove(line[path.length]);selected=move.from;focusSquare=selected;
    report(path.length?'Look for a mating check with the '+pieceName[board.get(selected).type]+' on '+selected+'.':position.hint);
    renderBoard();
  };
  initialized=true;
}
export function openPuzzles(account,enabled){
  if(!enabled())return;
  if(!initialized)initialize();
  key='greenroom-puzzles-v1:'+account;deck=readDeck();startPosition();
  if(!el('puzzleDialog').open)el('puzzleDialog').showModal();
}
