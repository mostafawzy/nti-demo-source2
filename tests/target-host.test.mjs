import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isMainTeamRag,usesTeamRag} from '../src/chat/providers/team-rag.mjs';
const req=(host)=>new Request('https://'+host+'/api/ask');
test('private migration config enables only its named production host',()=>{
 const env={TEAM_RAG_MODE:'cloud-native',NTI_TEAM_RAG_MAIN:'enabled',NTI_TEAM_RAG_MAIN_HOST:'nti-demo-source2.pages.dev'};
 assert.equal(isMainTeamRag(req('nti-demo-source2.pages.dev'),env),true);
 assert.equal(usesTeamRag(req('nti-demo-source2.pages.dev'),env),true);
 assert.equal(isMainTeamRag(req('nti-sci-eg.pages.dev'),env),false);
 assert.equal(usesTeamRag(req('unrelated.pages.dev'),env),false);
 assert.equal(usesTeamRag(req('43383261.nti-demo-source2.pages.dev'),env),true);
 assert.equal(usesTeamRag(req('fix-live-rag-topic-routing.nti-demo-source2.pages.dev'),env),true);
 assert.equal(usesTeamRag(req('evil-nti-demo-source2.pages.dev.evil.test'),env),false);
 assert.equal(usesTeamRag(req('nti-demo-source2.pages.dev'),{...env,NTI_TEAM_RAG_MAIN:''}),false);
});
