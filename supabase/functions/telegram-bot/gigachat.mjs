import { trustedRoot } from './gigachat-ca.mjs';

const oauthUrl = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
const chatUrl = 'https://api.giga.chat/v1/chat/completions';
let tlsClient;

function sberFetch(url, options) {
  // Extend trust for these two fixed destinations only.
  tlsClient ??= Deno.createHttpClient({ caCerts: [trustedRoot] });
  return fetch(url, { ...options, client: tlsClient });
}

// A deployment probe for both TLS handshakes, including the OAuth port.
// HEAD sends no token and never starts a generation.
export async function probeGigaChat() {
  async function status(url) {
    try {
      const response = await sberFetch(url, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(10000) });
      return response.status;
    } catch {
      return null;
    }
  }
  const [oauth, api] = await Promise.all([status(oauthUrl), status(chatUrl)]);
  return { oauth, api };
}

async function checkedJson(response, stage) {
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('gigachat_' + stage + '_' + response.status);
  }
  try {
    return await response.json();
  } catch {
    throw Error('gigachat_invalid_response');
  }
}

function readObject(choice) {
  if (choice?.finish_reason !== 'stop' || typeof choice.message?.content !== 'string') {
    throw Error('gigachat_incomplete');
  }
  const content = choice.message.content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(content);
  let value;
  try {
    value = JSON.parse(fenced ? fenced[1] : content);
  } catch {
    throw Error('gigachat_invalid_object');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('gigachat_invalid_object');
  return value;
}

export function createGigaChat({ key, scope = 'GIGACHAT_API_PERS', model = 'GigaChat-2', send = sberFetch, now = Date.now }) {
  let token;
  let refreshing;

  async function issueToken() {
    const response = await send(oauthUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Basic ' + key, RqUID: crypto.randomUUID(),
        Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ scope }).toString(),
    });
    const data = await checkedJson(response, 'oauth');
    const expiry = Number(data?.expires_at);
    const expires = expiry < 1e12 ? expiry * 1000 : expiry;
    if (!data?.access_token || typeof data.access_token !== 'string' || !Number.isFinite(expires) || expires <= now()) {
      throw Error('gigachat_invalid_token');
    }
    token = { value: data.access_token, expires };
    return token;
  }

  function accessToken() {
    if (token && token.expires > now() + 60000) return token;
    refreshing ??= issueToken().finally(() => { refreshing = undefined; });
    return refreshing;
  }

  return async function complete(system, input) {
    const body = JSON.stringify({
      model, temperature: 0, max_tokens: 2200, stream: false,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: JSON.stringify(input) },
      ],
    });
    for (let attempt = 0; ; attempt++) {
      const current = await accessToken();
      const response = await send(chatUrl, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(40000),
        headers: { Authorization: 'Bearer ' + current.value, 'Content-Type': 'application/json', Accept: 'application/json' },
        body,
      });
      if (response.status === 401 && attempt === 0) {
        await response.body?.cancel();
        if (token === current) token = undefined;
        continue;
      }
      const data = await checkedJson(response, 'chat');
      return readObject(data?.choices?.[0]);
    }
  };
}
