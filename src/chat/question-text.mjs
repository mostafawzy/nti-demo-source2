export const containsArabic=s=>/\p{Script=Arabic}/u.test(s);
export const normalized=s=>s.normalize('NFKC').replace(/[\u064b-\u065f\u0670]/gu,'').replace(/[أإآ]/g,'ا').replace(/[ىي]/g,'ي').toLowerCase();
export const compact=s=>normalized(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const has=(s,target)=>` ${s} `.includes(` ${compact(target)} `);
