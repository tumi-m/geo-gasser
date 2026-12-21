import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLobbyState, reduce, toPublicSnapshot} from '../game/machine.ts';
import {mergeHostSnapshot, matchesQuestion} from './sync.ts';
import {isWireMessage} from './protocol.ts';

function room() {
 let s=reduce(createLobbyState(),{type:'CREATE_DUEL',playerId:'host',name:'Host',seed:9,roomCode:'ABC234',matchLength:'escape',now:0});
 s=reduce(s,{type:'PLAYER_JOIN',playerId:'guest',name:'Guest',now:1});
 s=reduce(s,{type:'START_MATCH',now:2});
 return reduce(s,{type:'INTRO_DONE',now:3});
}
test('guest draft preserves only its own pin without hiding host revision',()=>{
 const host=room(); const guest=mergeHostSnapshot(createLobbyState(),toPublicSnapshot(host),'guest');
 const draft={...guest,players:guest.players.map(p=>p.id==='guest'?{...p,guess:{latitude:1,longitude:2}}:p)};
 const next=reduce(host,{type:'PLACE_PIN',playerId:'host',guess:host.truth!,now:4});
 const synced=mergeHostSnapshot(draft,toPublicSnapshot(next),'guest');
 assert.equal(synced.seq,next.seq);assert.deepEqual(synced.players[1].guess,{latitude:1,longitude:2}); assert.equal(synced.players[0].guess,undefined);
});
test('five complete online rounds reset guest lock and reject delayed actions',()=>{
 let host=room();let guest=createLobbyState();let time=4;
 for(let q=0;q<5;q++){
  if(host.phase==='round_intro')host=reduce(host,{type:'INTRO_DONE',now:time++});
  guest=mergeHostSnapshot(guest,toPublicSnapshot(host),'guest');
  assert.equal(guest.questionIndex,q);assert.equal(guest.players[1].locked,false);assert.equal(guest.players[1].guess,undefined);
  for(const id of ['guest','host']){host=reduce(host,{type:'PLACE_PIN',playerId:id,guess:host.truth!,now:time++});host=reduce(host,{type:'LOCK',playerId:id,now:time++});}
  guest=mergeHostSnapshot(guest,toPublicSnapshot(host),'guest');assert.equal(guest.phase,'round_reveal');assert.ok(guest.players.every(p=>p.roundScore!.roundScore>0));
  host=reduce(host,{type:'CONTINUE',now:time++});assert.equal(matchesQuestion(host,{roundStartedAtMs:host.roundStartedAtMs,questionIndex:q}),q===4);
 }
 guest=mergeHostSnapshot(guest,toPublicSnapshot(host),'guest');assert.equal(guest.phase,'final_reveal');assert.equal(guest.roundHistory.length,5);
 const old=toPublicSnapshot(host);host=reduce(host,{type:'REMATCH',seed:10,now:time++});guest=mergeHostSnapshot(guest,toPublicSnapshot(host),'guest');
 assert.equal(guest.seed,0);assert.equal(guest.roundHistory.length,0);assert.equal(mergeHostSnapshot(guest,old,'guest'),guest);
});
test('wire protocol rejects unknown messages, invalid coordinates, malformed snapshots and unscoped locks',()=>{
 assert.equal(isWireMessage({t:'anything'}),false);
 assert.equal(isWireMessage({t:'lock',lat:0,lng:0}),false);
 assert.equal(isWireMessage({t:'lock',lat:NaN,lng:0,seed:1,questionIndex:0}),false);
 assert.equal(isWireMessage({t:'lock',lat:0,lng:200,seed:1,questionIndex:0}),false);
 assert.equal(isWireMessage({t:'snapshot',state:{}}),false);
 assert.equal(isWireMessage({t:'snapshot',state:toPublicSnapshot(room()),sentAt:100}),true);
});
import {missesHistory, slimSnapshot} from './sync.ts';
function party(n:number){
 let s=reduce(createLobbyState(),{type:'CREATE_DUEL',playerId:'host',name:'Host',seed:11,roomCode:'PARTY9',matchLength:'escape',party:true,now:0});
 for(let i=1;i<n;i++)s=reduce(s,{type:'PLAYER_JOIN',playerId:`g${i}`,name:`G${i}`,now:i});
 return reduce(s,{type:'START_MATCH',now:50});
}
function playRound(s:ReturnType<typeof party>,t:number){
 if(s.phase==='round_intro')s=reduce(s,{type:'INTRO_DONE',now:t});
 for(const p of s.players){s=reduce(s,{type:'PLACE_PIN',playerId:p.id,guess:s.truth!,now:t+1000});s=reduce(s,{type:'LOCK',playerId:p.id,now:t+1000});}
 return s;
}
test('slim party snapshots carry one round record and rebuild the full history on the guest',()=>{
 let host=party(4);let guest=createLobbyState();
 for(let q=0;q<4;q++){
  host=playRound(host,1000+q*100000);
  const slim=slimSnapshot(toPublicSnapshot(host));
  assert.equal(slim.state.roundHistory.length,1);assert.equal(slim.historyBase,q);
  assert.equal(missesHistory(guest,slim),false);
  guest=mergeHostSnapshot(guest,slim.state,'g1',slim.historyBase);
  assert.deepEqual(guest.roundHistory,host.roundHistory);
  host=reduce(host,{type:'CONTINUE',now:2000+q*100000});
 }
});
test('a guest who missed a round, or holds another match, asks for a whole snapshot',()=>{
 let host=party(3);const late=createLobbyState();
 host=playRound(host,1000);host=reduce(host,{type:'CONTINUE',now:50000});host=playRound(host,100000);
 const slim=slimSnapshot(toPublicSnapshot(host));
 assert.equal(slim.historyBase,1);assert.equal(missesHistory(late,slim),true);
 const other={roundHistory:[{...host.roundHistory[0],locationId:'somewhere_else'}]};
 assert.equal(missesHistory(other,slim),true);
 const whole=toPublicSnapshot(host);
 assert.equal(mergeHostSnapshot(late,whole,'g1').roundHistory.length,2);
});
test('wire protocol knows beats and slim snapshots',()=>{
 assert.equal(isWireMessage({t:'beat',seq:4,sentAt:10}),true);
 assert.equal(isWireMessage({t:'beat',seq:-1,sentAt:10}),false);
 const slim=slimSnapshot(toPublicSnapshot(playRound(party(3),1000)));
 assert.equal(isWireMessage({t:'snapshot',sentAt:1,...slim}),true);
 assert.equal(isWireMessage({t:'snapshot',sentAt:1,state:slim.state,historyBase:-2}),false);
});
import {isNews, roomOrder, snapshotFor} from './sync.ts';
function duelAt(now:number,seed=9){
 let s=reduce(createLobbyState(),{type:'CREATE_DUEL',playerId:'host',name:'Host',seed,roomCode:'ABC234',matchLength:'escape',now});
 s=reduce(s,{type:'PLAYER_JOIN',playerId:'guest',name:'Guest',now:now+1});
 return s;
}
test('a room keeps its epoch through a rematch and a host reload; a new room under the same host gets a later one',()=>{
 let host=duelAt(1_000);
 assert.equal(host.epoch,1_000);assert.equal(toPublicSnapshot(host).epoch,1_000);
 host=reduce(host,{type:'START_MATCH',now:1_010});host=reduce(host,{type:'INTRO_DONE',now:1_020});
 for(const id of ['guest','host']){host=reduce(host,{type:'PLACE_PIN',playerId:id,guess:host.truth!,now:1_030});host=reduce(host,{type:'LOCK',playerId:id,now:1_031});}
 while(!['final_reveal','match_complete'].includes(host.phase)){
  host=reduce(host,{type:'CONTINUE',now:1_040});
  if(host.phase==='round_intro')host=reduce(host,{type:'INTRO_DONE',now:1_041});
  if(host.phase==='final_reveal'||host.phase==='match_complete')break;
  for(const id of ['guest','host']){host=reduce(host,{type:'PLACE_PIN',playerId:id,guess:host.truth!,now:1_050});host=reduce(host,{type:'LOCK',playerId:id,now:1_051});}
 }
 const again=reduce(host,{type:'REMATCH',seed:10,now:2_000});
 assert.equal(again.phase,'rematch_pending');assert.equal(again.epoch,1_000);
 assert.equal(reduce(createLobbyState(),{type:'HYDRATE',state:JSON.parse(JSON.stringify(host))}).epoch,1_000);
 assert.equal(duelAt(5_000).epoch,5_000);
});
test('a guest holding an old room takes the host\'s new room at once, and never goes back to the old one',()=>{
 // The old room, well into its match: seq 20 or so.
 let old=duelAt(1_000);old=reduce(old,{type:'START_MATCH',now:1_010});old=reduce(old,{type:'INTRO_DONE',now:1_020});
 for(let i=0;i<6;i++)old={...old,seq:old.seq+3};
 const guest=mergeHostSnapshot(createLobbyState(),toPublicSnapshot(old),'guest');
 assert.equal(guest.seq,old.seq);assert.equal(guest.phase,'round_active');
 // The host left, came back to the same code and opened a new room: seq starts again.
 const fresh=duelAt(60_000);
 assert.ok(fresh.seq<guest.seq);
 assert.equal(roomOrder(guest,toPublicSnapshot(fresh)),1);assert.equal(isNews(guest,toPublicSnapshot(fresh)),true);
 const moved=mergeHostSnapshot(guest,toPublicSnapshot(fresh),'guest');
 assert.equal(moved.phase,'waiting_for_players');assert.equal(moved.seq,fresh.seq);assert.equal(moved.epoch,60_000);
 // Old mail still on the relay is old news now, whatever its seq.
 const late={...toPublicSnapshot(old),seq:old.seq+50};
 assert.equal(roomOrder(moved,late),-1);assert.equal(isNews(moved,late),false);
 assert.equal(mergeHostSnapshot(moved,late,'guest'),moved);
 // Within the new room the usual order holds.
 const started=reduce(fresh,{type:'START_MATCH',now:60_010});
 const next=mergeHostSnapshot(moved,toPublicSnapshot(started),'guest');
 assert.equal(next.phase,'round_intro');
 assert.equal(mergeHostSnapshot(next,toPublicSnapshot(fresh),'guest'),next);
 // A slim snapshot from a newer room cannot borrow this page's records: ask for a whole one.
 assert.equal(missesHistory(guest,{historyBase:1,historyTail:'x',state:toPublicSnapshot(fresh)}),true);
 assert.equal(mergeHostSnapshot(guest,toPublicSnapshot(fresh),'guest',1),guest);
});
test('a snapshot from before rooms had an epoch is ordered by seq alone',()=>{
 const host=duelAt(1_000);
 const guest=mergeHostSnapshot(createLobbyState(),{...toPublicSnapshot(host),epoch:undefined},'guest');
 assert.equal(guest.epoch,undefined);
 const newer={...toPublicSnapshot(host),seq:host.seq+1};
 assert.equal(roomOrder(guest,newer),0);
 assert.equal(mergeHostSnapshot(guest,newer,'guest').seq,host.seq+1);
 assert.equal(mergeHostSnapshot(guest,{...newer,seq:host.seq},'guest'),guest);
});
test('the host\'s answer to a hello gives a reloaded guest its own locked pin, and nobody else\'s',()=>{
 let host=room();
 const pins={host:{latitude:10,longitude:20},guest:{latitude:-30,longitude:40}};
 for(const id of ['guest','host'] as const){host=reduce(host,{type:'PLACE_PIN',playerId:id,guess:pins[id],now:5});}
 host=reduce(host,{type:'LOCK',playerId:'guest',now:6});
 const reply=snapshotFor(toPublicSnapshot(host),host,'guest');
 assert.deepEqual(reply.players.find(p=>p.id==='guest')!.guess,pins.guest);
 assert.equal(reply.players.find(p=>p.id==='host')!.guess,undefined);
 assert.equal(toPublicSnapshot(host).players.find(p=>p.id==='guest')!.guess,undefined,'the room\'s broadcast still hides it');
 // The reloaded guest starts with nothing, takes the answer, and keeps its pin on later news.
 const back=mergeHostSnapshot(createLobbyState(),reply,'guest');
 assert.deepEqual(back.players.find(p=>p.id==='guest')!.guess,pins.guest);
 assert.equal(back.players.find(p=>p.id==='guest')!.locked,true);
 const later=reduce(host,{type:'PLAYER_JOIN',playerId:'guest',name:'Guest',now:7});
 assert.deepEqual(mergeHostSnapshot(back,toPublicSnapshot(later),'guest').players.find(p=>p.id==='guest')!.guess,pins.guest);
 // The room's broadcast reached the reloaded page first: the answer, at the same seq, still brings the pin.
 const first=mergeHostSnapshot(createLobbyState(),toPublicSnapshot(host),'guest');
 assert.equal(first.players.find(p=>p.id==='guest')!.guess,undefined);
 const fixed=mergeHostSnapshot(first,reply,'guest');
 assert.deepEqual(fixed.players.find(p=>p.id==='guest')!.guess,pins.guest);
 assert.equal(fixed.seq,first.seq);
 // A pin of its own is never replaced, and an answer for another place changes nothing.
 const own={...first,players:first.players.map(p=>p.id==='guest'?{...p,guess:{latitude:1,longitude:1}}:p)};
 assert.equal(mergeHostSnapshot(own,reply,'guest'),own);
 assert.equal(mergeHostSnapshot(first,{...reply,questionIndex:reply.questionIndex+1,seq:first.seq},'guest'),first);
 // Nothing to add after the reveal: the snapshot already shows every pin.
 const shown=snapshotFor(toPublicSnapshot({...host,revealed:true}),host,'guest');
 assert.deepEqual(shown,toPublicSnapshot({...host,revealed:true}));
});
test('wire protocol takes a room epoch only as a number',()=>{
 const snap=toPublicSnapshot(room());
 assert.equal(isWireMessage({t:'snapshot',state:snap,sentAt:1}),true);
 assert.equal(isWireMessage({t:'snapshot',state:{...snap,epoch:undefined},sentAt:1}),true);
 assert.equal(isWireMessage({t:'snapshot',state:{...snap,epoch:'soon'},sentAt:1}),false);
});
import {awaitsLateLock, CLOCK_WINDOW_MS, LATE_LOCK_GRACE_MS, lockTime, readHostClock, scenesPending} from './sync.ts';
test('a guest lock is timed by when it was pressed, kept within the round so far',()=>{
 // Pressed 6.7 s in, heard 22.4 s in (a frozen host tab): 6.7 s counts.
 assert.equal(lockTime(1000,7700,23400),7700);
 // Never before the clock started, never after the host heard it.
 assert.equal(lockTime(1000,400,23400),1000);
 assert.equal(lockTime(1000,99_000,23400),23400);
 // A lock that says nothing, or nonsense, is timed by its arrival.
 for(const bad of [undefined,null,NaN,Infinity,'7700']) assert.equal(lockTime(1000,bad,23400),23400);
 // No round under way: arrival, as before (the machine refuses it anyway).
 assert.equal(lockTime(undefined,7700,23400),23400);
});
test('the host holds time while someone still in the room has not locked',()=>{
 const p=(id:string,o:Partial<{kind:'human'|'bot';connected:boolean;locked:boolean}>={})=>({id,kind:'human' as const,connected:true,locked:false,...o});
 assert.equal(awaitsLateLock({players:[p('host'),p('g')]},'host'),true);
 assert.equal(awaitsLateLock({players:[p('host'),p('g',{connected:false})]},'host'),false);
 assert.equal(awaitsLateLock({players:[p('host',{locked:true}),p('grok',{kind:'bot'})]},'host'),false);
 // The host's own missing lock is not in flight.
 assert.equal(awaitsLateLock({players:[p('host'),p('g',{locked:true})]},'host'),false);
 assert.ok(LATE_LOCK_GRACE_MS>=1000&&LATE_LOCK_GRACE_MS<=2000);
});
test('the title card waits for every guest still here whose scene is not on screen',()=>{
 const players=[{id:'host',kind:'human' as const,connected:true},{id:'a',kind:'human' as const,connected:true},{id:'b',kind:'human' as const,connected:true},{id:'gone',kind:'human' as const,connected:false}];
 assert.deepEqual(scenesPending(players,'host',[]),['a','b']);
 assert.deepEqual(scenesPending(players,'host',['b']),['a']);
 assert.deepEqual(scenesPending(players,'host',['a','b']),[]);
});
test('wire protocol carries a lock time and a scene-ready word',()=>{
 assert.equal(isWireMessage({t:'lock',lat:0,lng:0,questionIndex:0,lockedAt:5}),true);
 assert.equal(isWireMessage({t:'lock',lat:0,lng:0,questionIndex:0}),true);
 assert.equal(isWireMessage({t:'lock',lat:0,lng:0,questionIndex:0,lockedAt:'5'}),false);
 assert.equal(isWireMessage({t:'scene-ready',questionIndex:2,src:'/locations/loc_42.jpg'}),true);
 assert.equal(isWireMessage({t:'scene-ready',questionIndex:2}),false);
 assert.equal(isWireMessage({t:'scene-ready',src:'/locations/loc_42.jpg'}),false);
});
test('a guest reads the host clock from the quickest recent trip',()=>{
 // The host's clock is 5 s ahead; trips of 1.8 s, 0.1 s and 1.2 s.
 let r=readHostClock([],1000+5000-1800,1000);
 assert.equal(r.offset,3200);
 r=readHostClock(r.readings,3500+5000-100,3500);
 assert.equal(r.offset,4900);
 r=readHostClock(r.readings,6000+5000-1200,6000);
 assert.equal(r.offset,4900);
 // Old readings go, so a host whose clock is set back 3 s is followed.
 const later=6000+CLOCK_WINDOW_MS;
 r=readHostClock(r.readings,later+2000-300,later);
 assert.equal(r.offset,1700);
 assert.equal(r.readings.length,1);
});
