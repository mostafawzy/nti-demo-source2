import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('../dist/ask-nti-widget.js', import.meta.url), 'utf8');
const widgetMarkup = readFileSync(new URL('../src/widget.mjs', import.meta.url), 'utf8');
test('fixed chat suggestions and input labels are Arabic',()=>{
  for(const text of ['إيه البرامج والمسارات التدريبية المتاحة؟','إيه الفرق بين HireReady - Upskilling - Creativa؟','إيه شروط التقديم في برامج HireReady؟','مقرات المعهد','اكتب سؤالك هنا'])assert.ok(widgetMarkup.includes(text),text);
  assert.equal((widgetMarkup.match(/data-nti-control=/g)||[]).length,1);
  for(const text of ['Browse programs and tracks','What tracks does HireReady offer?',
    'How do I sign in or sign up?','Are any tracks open for registration?','إيه مسارات HireReady؟','هل التقديم مفتوح حاليًا في أي مسار؟'])assert.ok(!widgetMarkup.includes(text),text);
});

const track = 'dey-hireready/306/track-5130da982fa9e751c363';
const buttons = [
  { title:'Entry requirements', id:track, question:'What are the entry requirements?' },
  { title:'Course content', id:track, question:'What does this track cover?' },
  { title:'Back to tracks', id:'dey-hireready/306' }
];

class Node {
  constructor(tag='div') {
    this.tagName=tag.toUpperCase();
    this.children=[];
    this.value='';
    this.classList={ add(){}, remove(){}, toggle(){} };
  }
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  addEventListener(){}
  setAttribute(){}
  remove(){}
  get childElementCount(){return this.children.length;}
  focus(){}
}

function harness(responses, initial) {
  const nodes=new Map();
  const get=id=>nodes.get(id) || (nodes.set(id,new Node()),nodes.get(id));
  const panel=get('nti-chat-preview'), form=get('nti-chat-form');
  const input=new Node('input'), send=new Node('button'), body=new Node();
  panel.querySelector=()=>body;
  const initialBrowse = new Node('button');
  initialBrowse.textContent='إيه البرامج والمسارات التدريبية المتاحة؟';
  initialBrowse.dataset={ntiControl:'browse',ntiChoice:'dey-hireready'};
  panel.querySelectorAll=()=>[initialBrowse];
  form.querySelector=s=>s==='input'?input:send;
  const storage=new Map(initial), requests=[];
  runInNewContext(script,{
    document:{getElementById:get,createTextNode:textContent=>({textContent}),createElement:t=>new Node(t)},
    sessionStorage:{getItem:id=>storage.get(id)??null,setItem:(id,value)=>storage.set(id,value)},
    location:{search:'',origin:'https://preview.example'},
    window:{},navigator:{language:'en'},URL,URLSearchParams,TextDecoder,AbortController,
    fetch:async (_,o)=>{requests.push(JSON.parse(o.body));const r=responses.shift();if(!r)throw new Error('Extra request');return r},
    clearTimeout,setTimeout,matchMedia:()=>({matches:false})
  });
  const history=get('nti-chat-history');
  const choices=()=>history.children.at(-1)?.children.find(x=>x.className==='nti-chat-choices')?.children.map(x=>x.textContent)??[];
  const snapshot=()=>JSON.parse(storage.get('ask-nti-session-v2'));
  const ask=async text=>{
    input.value=text;
    form.onsubmit({preventDefault(){}});
    for(let i=0;i<20;i++){
      const row=snapshot().turns.at(-1);
      if(row?.question===text && row.answer)return;
      await new Promise(resolve=>setImmediate(resolve));
    }
    throw new Error('Widget did not complete the response');
  };
  const clickChoice=async title=>history.children.at(-1).children.find(x=>x.className==='nti-chat-choices').children.find(x=>x.textContent===title).onclick();
  return {ask,choices,requests,snapshot,lastReply:()=>history.children.at(-1),startBrowse:()=>initialBrowse.onclick(),clickChoice};
}

for(const q of ['اين يقع مقر كرياتيفا المنوفية','هل الكورسات بفلوس','كورس pcb موجود في منح ايه']){
 test('track choices do not leak into: '+q,async()=>{
   const a=harness([
     Response.json({answer:'Agentic AI Developer',selection:track,choices:buttons}),
     Response.json({answer:'Unrelated reply',sources:[]}),
     Response.json({answer:'Next question',selection:''})
   ]);
   await a.startBrowse();
   assert.equal(a.choices().join('|'),'Entry requirements|Course content|Back to tracks');
   await a.ask(q);
   assert.equal(a.requests[0].browseTracks,true);
   assert.equal(a.requests[1].browseTracks,false);
   assert.equal(a.requests[1].selection,track);
   assert.equal(a.choices().length,0);
   assert.equal(a.snapshot().selection,'');
   await a.ask('another question');
   assert.equal(a.requests[2].selection,'');
 });
}

test('explicit controls on a same-track reply are not removed',async()=>{
 const a=harness([
   Response.json({answer:'I017',selection:track,choices:buttons}),
   Response.json({answer:'Course overview',selection:track,choices:buttons})
 ]);
 await a.startBrowse();
 await a.clickChoice('Course content');
 assert.equal(a.requests[1].browseTracks,true);
 assert.equal(a.choices().length,3);
 assert.equal(a.snapshot().selection,track);
});

test('streaming unrelated reply clears context and does not treat model deltas as buttons',async()=>{
 const a=harness([
   Response.json({answer:'I017',selection:track,choices:buttons}),
   new Response('data: {"choices":[{"delta":{"content":"Unrelated streaming reply"}}]}\n\ndata: [DONE]\n\n',
     {headers:{'Content-Type':'text/event-stream'}})
 ]);
 await a.startBrowse();
 await a.ask('Unrelated');
 assert.equal(a.choices().length,0);
 assert.equal(a.snapshot().selection,'');
 assert.equal(a.snapshot().turns.at(-1).answer,'Unrelated streaming reply');
});

test('upgrading existing sessions preserves messages without copying old controls',()=>{
 const a=harness([], [['ask-nti-session-v1',JSON.stringify({selection:track,turns:[
   {question:'Old message',answer:'Old reply',sources:[{title:'Source',url:'/source'}],choices:buttons}
 ]})]]);
 assert.equal(a.choices().length,0);
 assert.equal(a.snapshot().selection,'');
 assert.equal(a.snapshot().turns[0].answer,'Old reply');
 assert.equal(a.snapshot().turns[0].sources[0].title,'Source');
});

test('typed track question shows its popup link without track controls',async()=>{
 const a=harness([
   Response.json({answer:'I017 details',selection:track,choices:buttons,sources:[{title:'Details',url:'/dey/courses4m.php?catID=306#track-5517'}]})
 ]);
 await a.ask('What does I017 cover?');
 assert.equal(a.requests[0].browseTracks,false);
 assert.equal(a.choices().length,0);
 assert.match(a.snapshot().turns[0].sources[0].url,/#track-5517$/);
});

test('track names render once as links in their own program groups and survive reload',async()=>{
 const suffixes=['/dey/coursescr.php?catID=403#track-8211','/summertraining/modulesSumm.php?catID=506#track-9030'];
 const a=harness([Response.json({
   answer:'AI tracks',sources:suffixes.map(url=>({title:'AI for Business',url})),
   trackList:{intro:'دي مسارات الذكاء الاصطناعي',note:'التقديم حسب كل مسار.',groups:[
     {name:'Creativa',tracks:[{title:'AI for Business',url:suffixes[0]}]},
     {name:'Summer Training',tracks:[{title:'AI for Business',url:suffixes[1]}]}
   ]}
 })]);
 await a.ask('كورسات AI');
 for (const b of [a,harness([], [['ask-nti-session-v2',JSON.stringify(a.snapshot())]])]){
   const reply=b.lastReply();
   assert.equal(reply.children.filter(n=>n.className==='nti-chat-source-links').length,0);
   const groups=reply.children.filter(n=>n.className==='nti-chat-track-list');
   assert.deepEqual(groups.map(n=>n.children[0].children[0].href),suffixes.map(s=>'https://preview.example'+s));
   assert.deepEqual(b.choices(),[]);
 }
});

test('typed ambiguous user reply renders clarification choices and sends their verified control',async()=>{
 const a=harness([
   Response.json({answer:'Which program?',choices:[
     {id:track,title:'HireReady',kind:'clarification',control:'registration',question:'Is it open?'}
   ]}),
   Response.json({answer:'Status unknown'})
 ]);
 await a.ask('Is it open?');
 assert.deepEqual(a.choices(),['HireReady']);
 await a.clickChoice('HireReady');
 assert.equal(a.requests[1].control,'registration');
 assert.equal(a.requests[1].selection,track);
 assert.equal(a.requests[1].browseTracks,false);
 assert.deepEqual(a.choices(),[]);
});

test('a greeting clears stored routing context and choice labels are not user messages',async()=>{
 const choice={title:'Upskilling · Network Security',id:track,question:'التقديم مفتوح؟',control:'registration',kind:'clarification'};
 const w=harness([
   Response.json({answer:'أي برنامج؟',choices:[choice]}),
   Response.json({answer:'الكتالوج بيقول مغلق',selection:track}),
   Response.json({answer:'أهلاً!',historyBoundary:true,selection:''}),
   Response.json({answer:'أهلاً بيك!',historyBoundary:true,selection:''})
 ]);
 await w.ask('هل network security مفتوح');
 await w.clickChoice(choice.title);
 await w.ask('اهلا');
 await w.ask('اهلا');
 assert.deepEqual(w.requests[2].recentUserTurns,['هل network security مفتوح']);
 assert.deepEqual(w.requests[3].recentUserTurns,[]);
 assert.equal(w.requests[3].selection,'');
});

test('programme Markdown links render as safe inline anchors without duplicate source links',async()=>{
 const official='https://www.nti.sci.eg/dey/HireReady.html';
 const a=harness([Response.json({
   answer:'- [HireReady]('+official+') — الخريجين خلال آخر 5 سنوات\n- [External](https://example.com/path) — not trusted',
   sources:[{title:'HireReady',url:official},{title:'External',url:'https://example.com/path'}]
 })]);
 await a.ask('البرامج الخاصة بالخريجين');
 const reply=a.lastReply();
 const lists=reply.children.filter(node=>node.tagName==='UL');
 assert.equal(lists.length,1);
 const anchors=lists[0].children.flatMap(item=>item.children.filter(node=>node.tagName==='A'));
 assert.equal(anchors.length,1);
 assert.equal(anchors[0].href,official);
 assert.equal(anchors[0].children.map(node=>node.textContent).join(''),'HireReady');
 assert.equal(reply.children.filter(node=>node.className==='nti-chat-source-links').length,0);
});


test('Arabic reply bubbles use automatic RTL direction and consistent link colors',()=>{
 assert.match(script,/reply\.dir = 'auto'/);
 const css=readFileSync(new URL('../dist/ask-nti-chat-hd.css',import.meta.url),'utf8');
 assert.match(css,/nti-chat-inline-track,\.nti-chat-preview \.nti-chat-inline-link \{ color: #075599/);
 assert.match(css,/nti-chat-reply ul,\.nti-chat-preview \.nti-chat-reply ol\{list-style-position:outside;padding-inline-start:1\.5em/);
 assert.doesNotMatch(css,/nti-chat-reply\{[^}]*direction:inherit/);
 assert.match(script,/list\.dir = \/\[\\u0590-\\u08ff\]\/u\.test\(item\[3\]\) \? 'rtl' : 'ltr'/);
});
test('official inline links suppress equivalent preview-host source links',async()=>{
 const official='https://www.nti.sci.eg/dey/HireReady.html';
 const preview='https://preview.example/dey/HireReady.html';
 const a=harness([Response.json({
   answer:'- [HireReady]('+official+') — graduates',
   sources:[{title:'HireReady',url:preview}]
 })]);
 await a.ask('Graduate programs');
 const reply=a.lastReply();
 assert.equal(reply.children.filter(node=>node.className==='nti-chat-source-links').length,0);
 const list=reply.children.find(node=>node.tagName==='UL');
 const anchor=list.children[0].children.find(node=>node.tagName==='A');
 assert.equal(anchor.href,official);
});
