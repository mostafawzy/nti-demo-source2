/**
 * Request-local evidence ledger.
 *
 * Normalizes evidence returned by independent tools while preserving provenance.
 * Conflict detection is deliberately metadata-driven: only facts carrying an
 * explicit stable factKey/fact_key and normalized value are compared. Similar
 * wording alone is not enough to declare two official sources contradictory.
 */
const first = (...values) => values.find(value => value !== undefined && value !== null && value !== '');
const normalizeValue = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase();

function evidenceFrom(observations) {
  const items = [];
  for (const observation of observations ?? []) {
    if (!['tool_result','retrieval_result'].includes(observation?.type)) continue;
    const value = observation.value;
    // Prioritize the independent original-query lane so a noisy or
    // incorrectly selected structured tool cannot crowd it out of the ledger.
    const comparison=value?.independent_retrieval?.comparison;
    const suspectToolEvidence=comparison?.task_mismatch===true||comparison?.scope_mismatch===true||
      comparison?.status==='possible_tool_misroute';
    const evidenceItems=[
      ...(value?.independent_retrieval?.evidence ?? []).map(item=>({item,path:'independent_original_query'})),
      ...(!suspectToolEvidence?(value?.evidence ?? []).map(item=>({item,path:observation.name??'tool'})):[ ])
    ];
    for (const entry of evidenceItems) {
      const item=entry.item;
      if (!item || typeof item.text !== 'string' || !item.text.trim()) continue;
      const url = first(item.source?.url, item.url);
      if (typeof url !== 'string' || !url.trim()) continue;
      items.push({
        ...item,
        id: first(item.id, item.chunk_id, item.source_id),
        chunk_id: first(item.chunk_id, item.id, item.source_id),
        title: first(item.title, item.source?.title, 'NTI official source'),
        source: {
          ...(item.source ?? {}),
          title: first(item.source?.title, item.title, 'NTI official source'),
          url
        },
        sourceType: first(item.sourceType, item.source_type, item.source?.type, 'official_web'),
        evidenceType: first(item.evidenceType, item.evidence_type, 'retrieved_chunk'),
        entityScope: first(item.entityScope, item.entity_scope, null),
        factType: first(item.factType, item.fact_type, null),
        retrievalPath: first(item.retrievalPath, item.retrieval_path, entry.path)
      });
    }
  }
  return items;
}

export function buildEvidenceLedger(observations, { maxEvidence = 36 } = {}) {
  const unique = new Map();
  for (const item of evidenceFrom(observations)) {
    const key = item.chunk_id ?? JSON.stringify([item.source.url, item.title, item.text]);
    if (!unique.has(key)) unique.set(key, item);
    if (unique.size >= maxEvidence) break;
  }
  const evidence = [...unique.values()];
  const facts = new Map();
  for (const item of evidence) {
    const factKey = first(item.factKey, item.fact_key);
    const value = first(item.factValue, item.fact_value, item.value);
    if (!factKey || value === undefined || value === null) continue;
    const key = String(factKey).trim();
    const normalized = normalizeValue(value);
    if (!key || !normalized) continue;
    const group = facts.get(key) ?? new Map();
    const entry = group.get(normalized) ?? { value, evidence: [] };
    entry.evidence.push({
      id: item.id ?? item.chunk_id,
      title: item.title,
      url: item.source.url,
      quote: item.text.slice(0, 500)
    });
    group.set(normalized, entry);
    facts.set(key, group);
  }
  const conflicts = [];
  for (const [factKey, values] of facts) {
    if (values.size < 2) continue;
    conflicts.push({
      factKey,
      values: [...values.values()]
    });
  }
  return Object.freeze({
    evidence,
    conflicts,
    summary: Object.freeze({
      evidenceCount: evidence.length,
      sourceCount: new Set(evidence.map(item => item.source.url)).size,
      conflictCount: conflicts.length,
      sourceTypes: [...new Set(evidence.map(item => item.sourceType))],
      evidenceTypes: [...new Set(evidence.map(item => item.evidenceType))]
    })
  });
}
