import {claimSchema,generationMessages,validateClaims,verificationMessages,verifiedTranslations} from './evidence.mjs';

const bytes=new TextEncoder();
export function modelRunner(env,model,trace){
  return async (kind,messages,maxTokens,schema)=>{
    trace.calls[kind]++;
    const inputBytes=bytes.encode(JSON.stringify(messages)).length;
    trace.modelInputs??=[];
    const safeText=value=>String(value??'').replace(/[^\s@]+@[^\s@]+\.[^\s@]+/gu,'[email]').replace(/[\p{Nd}][\p{Nd}\s()-]{8,25}[\p{Nd}]/gu,'[number]').slice(0,10000);
    if(trace.modelInputs.length<8)trace.modelInputs.push({stage:kind,messages:messages.slice(0,3).map(message=>({role:message.role,content:safeText(typeof message.content==='string'?message.content:JSON.stringify(message.content))}))});
    if(kind==='generation')trace.composeBytes=(trace.composeBytes??0)+inputBytes;
    const t=performance.now();
    let timer;
    try{
      const res=await Promise.race([
        model(env.AI,trace.model,messages,maxTokens,schema),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(
          new Error(kind+' stage timed out'),{code:'MODEL_STAGE_TIMEOUT',stage:kind})),12000);})
      ]);
      const format={stage:kind,inputBytes,maxTokens,schema:!!schema,...res.format};
      trace.format.push(format);
      if(res.usage)trace.usage.push({stage:kind,...res.usage});
      if(kind==='generation'){
        const payload=res.payload;
        const claims=Array.isArray(payload?.claims)?payload.claims:[];
        trace.generationOutputs??=[];
        if(trace.generationOutputs.length<4)trace.generationOutputs.push({
          shape:payload===null?'null':Array.isArray(payload)?'array':typeof payload,
          keys:payload&&typeof payload==='object'&&!Array.isArray(payload)?Object.keys(payload).slice(0,8):[],
          status:typeof payload?.status==='string'?payload.status:null,
          claimCount:claims.length,
          claims:claims.slice(0,8).map(item=>({
            source:typeof item?.source==='string'?item.source:Array.isArray(item)?String(item[0]??'').slice(0,12):null,
            text:safeText(typeof item?.text==='string'?item.text:Array.isArray(item)?item[1]:'').slice(0,420),
            quote:safeText(typeof item?.quote==='string'?item.quote:'').slice(0,420)
          }))
        });
      }
      if(format.finish==='length')throw Object.assign(Error('Incomplete model response'),{truncated:true});
      return res.payload;
    }finally{
      clearTimeout(timer);
      const key=kind+'_ms';
      trace.stages[key]=(trace.stages[key]??0)+Math.round(performance.now()-t);
    }
  };
}

// Initial composition and scoped repair must follow exactly the same evidence policy.
export function composer({run,trace,budget,diag,tool,lang,strict}){
  return async (question,rows,followUp=false)=>{
    if(!rows.length)return {accepted:[],failures:['no_cards'],verified:0,pendingCount:0};
    const messages=generationMessages(question,rows,lang,tool,{followUp,strict});
    let raw;
    try{
      raw=await run('generation',messages,budget.generation(rows),strict?claimSchema(rows,tool):undefined);
    }catch(error){
      if(!error.truncated)throw error;
      return {accepted:[],failures:['output_truncated'],verified:0,pendingCount:0};
    }
    const start=performance.now();
    const result=validateClaims(raw,rows,{tool,lang});
    trace.stages.local_validation_ms+=Math.round(performance.now()-start);
    const pending=result.pending??[];
    let verified=[];
    if(pending.length){
      try{
        const verdict=await run('verification',verificationMessages(question,pending),budget.verification(pending));
        verified=verifiedTranslations(verdict,pending);
      }catch(error){
        diag.verificationFailure=error.truncated?'output_truncated':'provider_error';
      }
    }
    result.accepted.push(...verified);
    return {...result,verified:verified.length,pendingCount:pending.length};
  };
}
