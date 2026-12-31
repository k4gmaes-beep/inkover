/* AI tools Blotward watches. Used by the extension, its generated manifest and the dashboard. */
(() => {
  const TOOLS = {
    chatgpt: { name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'] },
    claude: { name: 'Claude', hosts: ['claude.ai'] },
    gemini: { name: 'Gemini', hosts: ['gemini.google.com', 'aistudio.google.com'] },
    copilot: { name: 'Microsoft Copilot', hosts: ['copilot.microsoft.com', 'm365.cloud.microsoft'] },
    perplexity: { name: 'Perplexity', hosts: ['www.perplexity.ai', 'perplexity.ai'] },
    deepseek: { name: 'DeepSeek', hosts: ['chat.deepseek.com'] },
    grok: { name: 'Grok', hosts: ['grok.com'] },
    mistral: { name: 'Mistral', hosts: ['chat.mistral.ai'] },
    meta: { name: 'Meta AI', hosts: ['www.meta.ai', 'meta.ai'] },
    poe: { name: 'Poe', hosts: ['poe.com'] },
    huggingchat: { name: 'HuggingChat', hosts: ['huggingface.co'] },
    notebooklm: { name: 'NotebookLM', hosts: ['notebooklm.google.com'] },
    quillbot: { name: 'QuillBot', hosts: ['quillbot.com'] },
    jasper: { name: 'Jasper', hosts: ['app.jasper.ai'] },
    lovable: { name: 'Lovable', hosts: ['lovable.dev'] },
    v0: { name: 'v0', hosts: ['v0.app', 'v0.dev'] },
  };
  const byHost = Object.fromEntries(Object.entries(TOOLS).flatMap(([key, t]) => t.hosts.map((h) => [h, key])));
  globalThis.BlotwardTools = { TOOLS, forHost: (host) => byHost[host] || null };
})();
