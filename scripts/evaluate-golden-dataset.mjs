#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {parseGoldenDataset,evaluateGoldenTraces} from '../src/chat/reliability/golden-evaluation.mjs';

const [datasetPath,tracePath]=process.argv.slice(2);
if(!datasetPath){
  process.stderr.write('Usage: node scripts/evaluate-golden-dataset.mjs <dataset.jsonl> [traces.jsonl]\n');
  process.exit(2);
}
const dataset=parseGoldenDataset(readFileSync(datasetPath,'utf8'));
const traces=tracePath?readFileSync(tracePath,'utf8').split(/\r?\n/u).filter(Boolean).map(line=>JSON.parse(line)):[];
const report=evaluateGoldenTraces(dataset,traces);
const summary={total:report.total,traces:report.traces,matched:report.matched,unmatched:report.unmatched,
  meanRecallAt10:report.meanRecallAtK,zeroRecall:report.zeroRecall,
  behaviorMeasured:report.behaviorMeasured,behaviorAccuracy:report.behaviorAccuracy};
process.stdout.write(JSON.stringify(summary,null,2)+'\n');
if(traces.length){
  for(const row of report.rows.filter(item=>item.matched&&item.missing.length))
    process.stdout.write(JSON.stringify({id:row.id,missingChunks:row.missing,recallAt10:row.recallAtK})+'\n');
}
