export async function readJsonBody(request,maxBytes=6144){
  const reader=request.body?.getReader();
  const decoder=new TextDecoder();
  let text='',size=0;
  while(reader){
    const next=await reader.read();
    if(next.done)break;
    size+=next.value.byteLength;
    if(size>maxBytes){
      await reader.cancel();
      return {status:413};
    }
    text+=decoder.decode(next.value,{stream:true});
  }
  try{return {body:JSON.parse(text+decoder.decode())};}
  catch{return {status:400};}
}

export function withDeadline(promise,remainingMs){
  if(!Number.isFinite(remainingMs)||remainingMs<=0){
    return Promise.reject(Object.assign(new Error('Request deadline exceeded'),{code:'REQUEST_DEADLINE_EXCEEDED'}));
  }
  let timer;
  return Promise.race([
    promise,
    new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Object.assign(new Error('Request deadline exceeded'),{code:'REQUEST_DEADLINE_EXCEEDED'})),remainingMs);
    })
  ]).finally(()=>clearTimeout(timer));
}
