import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {corpus} from '../src/chat/baseline/cloudflare.mjs';
import {Retriever} from '../src/chat/baseline/retrieval.mjs';

const raw=gunzipSync(readFileSync(new URL('../integration/seed/corpus.json.gz',import.meta.url))).toString('utf8');
const base=await corpus({get:async()=>raw});
const retriever=new Retriever({payloads:base.payloads});

async function source(question,urlPart,contains){
  const {hits}=await retriever.retrieve(question,{top_k:12,auto_filters:false,mode:'sparse'});
  return hits.find(hit=>String(hit.url??'').includes(urlPart)&&contains(String(hit.text??'')));
}

test('official site evidence covers operational details users ask about',async()=>{
  const cases=[
    ['HireReady attendance percentage 75%','/dey/HireReady.html',text=>/75%/.test(text)],
    ['HireReady free transportation from anywhere in Cairo','/dey/HireReady.html',text=>/transportation \(free of charge\)/i.test(text)],
    ['HireReady monthly allowance financial incentives','/dey/HireReady.html',text=>/monthly allowance/i.test(text)],
    ['evening Upskilling course duration 12 hours per week','/dey/specialized_programs.html',text=>/12 hours per week/i.test(text)],
    ['Wazeefa-Tech hiring rate 95 percent','/wazeefa.html',text=>/hiring rate of this initiative is 95%/i.test(text)],
    ['Cisco Networking Academy CNAP started 2001','/vendor_academies.html',text=>/since 2001/i.test(text)],
    ['NTI Huawei Egyptian Talents Academy enrollment terms','/eta/',text=>/Enrollment Requirements/i.test(text)],
    ['HireReady previous scholarship benefit once','/dey/HireReady.html',text=>/only benefit.*once/i.test(text)],
    ['CIT Career Launch 6.5 hours daily','/dey/CareerLaunch.html',text=>/6\.5 working hours per day/i.test(text)],
    ['NTI Mansoura and Qena branch addresses','/contact_us.html',text=>/Mansoura/i.test(text)&&/Qena/i.test(text)],
    ['NTI engineering postgraduate diploma 30 credit hours','/dip/',text=>/30 credit hours/i.test(text)],
    ['شهادة إنهاء الخدمة العسكرية للذكور في وظيفة تك','WazefaTech.pdf',text=>/شهادة إنهاء الخدمة العسكرية للذكور/u.test(text)]
  ];
  for(const [question,urlPart,contains] of cases){
    const hit=await source(question,urlPart,contains);
    assert.ok(hit,question);
  }
});
