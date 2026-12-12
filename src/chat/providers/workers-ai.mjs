export function generateWithGemma(ai, {messages, maxTokens, streaming}) {
  return ai.run('@cf/google/gemma-4-26b-a4b-it', {
    messages,
    chat_template_kwargs: {enable_thinking: false},
    max_tokens: maxTokens,
    ...(streaming ? {stream: true} : {})
  });
}
