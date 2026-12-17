'use strict';
// A server deadline, not a local decrementing counter, keeps all clients in sync.
let eventIdentity='',eventGeneration=0,eventReading=false,eventBusy=false,eventLoaded=false,eventError='',eventState=null,eventServerNow=0,eventReceivedAt=0;
const eventNow=()=>eventServerNow+performance.now()-eventReceivedAt;
const eventRemaining=timer=>timer?Math.max(0,timer.endsAt===null?timer.remainingMs:timer.endsAt-eventNow()):0;
const eventClock=ms=>{
  const seconds=Math.ceil(ms/1000),minutes=Math.floor(seconds/60);
  return (minutes>=60?Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0'):String(minutes).padStart(2,'0'))+':'+String(seconds%60).padStart(2,'0');
};
const eventTimerStatus=timer=>!timer?'':!eventRemaining(timer)?'finished':timer.endsAt===null?'paused':'running';
const eventStatusLabel=status=>({running:'Running',paused:'Paused',finished:"Time’s up"}[status]||'');
function eventText(id,text){const el=$(id);if(el.textContent!==text)el.textContent=text;}
function eventVisible(id,visible){$(id).classList.toggle('hidden',!visible);}
function updateEventIdentity(){
  const identity=currentAccount?.id?currentAccount.id+':'+(isAdmin?'admin':'contestant'):'';
  if(identity!==eventIdentity){
    eventIdentity=identity;eventGeneration++;eventReading=false;eventBusy=false;eventLoaded=false;eventError='';eventState=null;
    $('eventAnnouncementForm').reset();$('eventTimerForm').reset();
    if(identity)refreshEventControls();
  }
  renderEventControls();
}
function acceptEventControls(data){
  eventState=data;eventServerNow=data.serverNow;eventReceivedAt=performance.now();eventLoaded=true;eventError='';
}
function renderEventControls(){
  const announcement=eventState?.announcement,timer=eventState?.timer,status=eventTimerStatus(timer);
  const admin=Boolean(eventIdentity&&isAdmin),available=admin&&eventLoaded&&!eventBusy&&!eventError;
  const show=Boolean(eventIdentity&&eventLoaded&&document.body.dataset.load==='ready');
  eventVisible('eventLiveRegion',show&&Boolean(announcement||timer));
  eventVisible('eventLiveAnnouncement',show&&Boolean(announcement));
  eventVisible('eventLiveTimer',show&&Boolean(timer));
  if(announcement){
    eventText('eventAnnouncementLiveLabel',eventError?'Announcement · Reconnecting':'Announcement');
    eventText('eventAnnouncementLiveText',announcement.message);
    eventText('eventAnnouncementPreview',announcement.message);
  }
  eventVisible('eventAnnouncementSummary',Boolean(announcement));
  eventText('eventAnnouncementSubmit',announcement?'Replace announcement':'Send announcement');
  $('eventAnnouncementSubmit').disabled=!available;
  $('eventClearAnnouncement').disabled=!available||!announcement;
  eventText('eventAnnouncementStatus',eventError||(!eventLoaded?'Connecting…':announcement?'Visible to signed-in users.':'No active announcement.'));
  eventText('eventTimerStatus',eventError||(!eventLoaded?'Connecting…':timer?'': 'No active timer.'));
  const formVisible=!timer||status==='finished';
  eventVisible('eventTimerForm',formVisible);
  eventVisible('eventTimerSummary',Boolean(timer));
  $('eventTimerStart').disabled=!available||!formVisible;
  if(timer){
    const time=eventClock(eventRemaining(timer)),label=eventStatusLabel(status)+(eventError?' · Reconnecting':'');
    eventText('eventTimerLiveTitle',timer.label);
    eventText('eventTimerLiveClock',time);eventText('eventTimerAdminClock',time);
    eventText('eventTimerLiveStatus',label);eventText('eventTimerAdminStatus',label);
    eventText('eventTimerAdminTitle',timer.label);
    $('eventLiveTimer').dataset.timerStatus=status;$('eventTimerSummary').dataset.timerStatus=status;
  }
  eventVisible('eventTimerPause',status==='running');eventVisible('eventTimerResume',status==='paused');
  $('eventTimerPause').disabled=!available||status!=='running';$('eventTimerResume').disabled=!available||status!=='paused';
  $('eventTimerReset').disabled=!available||!timer;$('eventTimerClear').disabled=!available||!timer;
}
async function refreshEventControls(){
  if(!eventIdentity||eventReading||eventBusy||document.hidden)return;
  const generation=eventGeneration;eventReading=true;
  try{
    const response=await fetch('/api/event-controls',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error('Event updates unavailable. Reconnecting…');
    const data=await response.json();
    if(generation===eventGeneration)acceptEventControls(data);
  }catch(error){if(generation===eventGeneration)eventError=error.message;}
  finally{if(generation===eventGeneration){eventReading=false;renderEventControls();}}
}
async function eventAction(action,fields={}){
  if(!isAdmin||!eventLoaded||eventBusy||!eventIdentity||eventError)return false;
  const generation=++eventGeneration;eventReading=false;eventBusy=true;
  const revision=['announce','clearAnnouncement'].includes(action)?eventState.announcementRevision:eventState.timerRevision;
  renderEventControls();
  try{
    const response=await fetch('/api/event-controls',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,revision,...fields}),signal:AbortSignal.timeout(12000)});
    const data=await response.json();
    if(generation!==eventGeneration)return false;
    if(!response.ok){if(typeof data.serverNow==='number')acceptEventControls(data);throw Error(data.error||'Could not update the event.');}
    acceptEventControls(data);
    return true;
  }catch(error){if(generation===eventGeneration)toast(error.message);return false;}
  finally{if(generation===eventGeneration){eventBusy=false;renderEventControls();refreshEventControls();}}
}
function initEventControls(){
  $('eventAnnouncementForm').onsubmit=async e=>{
    e.preventDefault();const message=$('eventAnnouncementInput').value.trim();
    if(!message){toast('Enter an announcement first.');return;}
    if(await eventAction('announce',{message})){$('eventAnnouncementInput').value='';toast('Announcement sent.');}
  };
  $('eventClearAnnouncement').onclick=async()=>{if(await eventAction('clearAnnouncement'))toast('Announcement cleared.');};
  $('eventTimerForm').onsubmit=async e=>{
    e.preventDefault();
    const label=$('eventTimerLabel').value.trim(),durationSeconds=Number($('eventTimerMinutes').value)*60+Number($('eventTimerSeconds').value);
    if(!label||!Number.isInteger(durationSeconds)||durationSeconds<1||durationSeconds>86400){toast('Enter a label and a duration from 1 second to 24 hours.');return;}
    if(await eventAction('start',{label,durationSeconds}))toast('Tournament timer started.');
  };
  for(const [id,action,message] of [['eventTimerPause','pause','Timer paused.'],['eventTimerResume','resume','Timer resumed.'],['eventTimerReset','reset','Timer reset. Press Resume to start it.'],['eventTimerClear','clearTimer','Timer cleared.']]){
    $(id).onclick=async()=>{if(await eventAction(action))toast(message);};
  }
  setInterval(()=>{if(!document.hidden)refreshEventControls();},4000);
  setInterval(()=>{if(eventIdentity&&!document.hidden)renderEventControls();},250);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){renderEventControls();refreshEventControls();}});
}
