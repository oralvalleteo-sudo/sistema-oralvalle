(function (global) {
  'use strict';
  const config = global.OralCloudConfig;
  const sessionKey = 'oralvalle_cloud_session';
  let session = null;
  let keep = false;
  let refreshing = null;
  let recovery = false;
  let sessionEpoch = 0;
  let requiredActor = null;

  function storeSession(value, persistent) {
    if (value && !value.expires_at) value.expires_at = Math.floor(Date.now() / 1000) + Number(value.expires_in || 3600);
    sessionEpoch++;
    session = value;
    keep = persistent;
    localStorage.removeItem(sessionKey);
    sessionStorage.removeItem(sessionKey);
    if (value) (keep ? localStorage : sessionStorage).setItem(sessionKey, JSON.stringify(value));
  }

  async function send(path, options = {}, token) {
    // Prefer controla o retorno do PostgREST; nunca permite substituir credenciais.
    const preference = Object.entries(options.headers || {}).find(([key]) => key.toLowerCase() === 'prefer')?.[1];
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 20000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(config.url + path, {
        method: options.method || 'GET',
        headers: {
          ...(preference ? { Prefer: String(preference) } : {}),
          apikey: config.publishableKey,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        cache: 'no-store',
        signal: controller.signal,
      });
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (_) {}
      if (!response.ok) {
        const error = new Error(data?.message || data?.msg || data?.error_description || (typeof data?.error === 'string' ? data.error : '') || 'Falha na conexão com Supabase.');
        error.code = data?.code || data?.error_code || String(response.status);
        error.status = response.status;
        error.details = data?.details;
        error.hint = data?.hint;
        throw error;
      }
      return data;
    } catch (error) {
      if (error?.name === 'AbortError') {
        const timeoutError = new Error('O Supabase demorou mais de ' + Math.round(timeoutMs / 1000) + ' segundos para responder. A gravação não foi confirmada. Atualize a lista antes de tentar novamente.');
        timeoutError.code = 'REQUEST_TIMEOUT';
        timeoutError.status = 408;
        throw timeoutError;
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function refresh() {
    if (!session?.refresh_token) throw new Error('Entre novamente para acessar a clínica.');
    const epoch = sessionEpoch;
    if (!refreshing || refreshing.epoch !== epoch) {
      const job = send('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', body: { refresh_token: session.refresh_token },
      }).then(data => {
        if (sessionEpoch !== epoch) throw new Error('A sessão mudou durante a renovação.');
        storeSession(data, keep); return data;
      }).finally(() => { if (refreshing === job) refreshing = null; });
      job.epoch = epoch; refreshing = job;
    }
    return refreshing;
  }

  async function request(path, options = {}) {
    if (!session) throw new Error('Sessão Supabase não iniciada.');
    if (!session.expires_at || session.expires_at * 1000 < Date.now() + 60000) await refresh();
    if (requiredActor && session.user?.id !== requiredActor && path !== '/auth/v1/user')
      throw Object.assign(new Error('Sessão de outra conta.'), { status: 403 });
    return send(path, options, session.access_token);
  }

  // Private binary read used only for a verified server-side patient-file reference.
  // Fixed bucket/path grammar, bounded stream, no redirect or browser cache.
  async function downloadPatientAttachment(clinic, path, size) {
    const invalid = () => Object.assign(new Error('Não foi possível verificar o anexo privado.'), { code: 'ATTACHMENT_INVALID' });
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    if (typeof clinic !== 'string' || clinic.length !== 36 || !uuid.test(clinic) ||
        typeof path !== 'string' || path.length !== 166 ||
        !/^[0-9a-f-]{36}\/[0-9a-f]{64}\/[0-9a-f]{64}$/.test(path) ||
        !path.startsWith(clinic + '/') || !Number.isInteger(size) || size < 1 || size > 10485760 ||
        !session?.user?.id || cloud.clinicId !== clinic) throw invalid();
    const actor = session.user.id;
    if (!session.expires_at || session.expires_at * 1000 < Date.now() + 60000) await refresh();
    if (session?.user?.id !== actor || cloud.clinicId !== clinic ||
        (requiredActor && requiredActor !== actor)) throw invalid();
    const epoch = sessionEpoch;
    const check = () => {
      if (sessionEpoch !== epoch || session?.user?.id !== actor || cloud.clinicId !== clinic ||
          (requiredActor && requiredActor !== actor)) throw invalid();
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    let reader;
    try {
      const response = await fetch(config.url + '/storage/v1/object/authenticated/nexodent-patient-files/' + path, {
        method: 'GET', headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + session.access_token },
        cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      check();
      if (!response.ok || !response.body?.getReader) throw invalid();
      const length = response.headers.get('Content-Length');
      if (length !== null && Number(length) !== size) throw invalid();
      const result = new Uint8Array(size);
      reader = response.body.getReader();
      let offset = 0;
      while (true) {
        const part = await reader.read();
        check();
        if (part.done) break;
        if (!(part.value instanceof Uint8Array) || offset + part.value.length > size) throw invalid();
        result.set(part.value, offset);
        offset += part.value.length;
      }
      if (offset !== size) throw invalid();
      return result;
    } catch (_) {
      controller.abort();
      throw invalid();
    } finally {
      clearTimeout(timer);
      if (reader) reader.releaseLock();
    }
  }

  async function restoreSession() {
    // Confirmação de convite e recuperação usam o endereço HTTPS configurado no painel.
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (fragment.has('access_token') && fragment.has('refresh_token')) {
      recovery = fragment.get('type') === 'recovery' || fragment.get('type') === 'invite';
      storeSession({ access_token: fragment.get('access_token'), refresh_token: fragment.get('refresh_token'),
        expires_at: Math.floor(Date.now() / 1000) + Number(fragment.get('expires_in') || 3600) }, false);
      history.replaceState(null, '', location.pathname + location.search);
    } else {
      const saved = sessionStorage.getItem(sessionKey) || localStorage.getItem(sessionKey);
      if (!saved) return null;
      keep = !sessionStorage.getItem(sessionKey);
      try { session = JSON.parse(saved); } catch (_) { storeSession(null, false); return null; }
    }
    try {
      const user = await request('/auth/v1/user');
      if(!session || (session.user?.id && session.user.id!==user.id))throw new Error('A sessão mudou durante a verificação.');
      session.user=user;
      (keep ? localStorage : sessionStorage).setItem(sessionKey,JSON.stringify(session));
      return { user, keep, recovery };
    } catch (error) {
      // Falha de rede não deve eliminar uma sessão recuperável.
      if (error.status === 400 || error.status === 401) storeSession(null, false);
      throw error;
    }
  }

  async function login(email, password, persistent) {
    const epoch=++sessionEpoch;
    const data = await send('/auth/v1/token?grant_type=password', {
      method: 'POST', body: { email, password },
    });
    if(sessionEpoch!==epoch)throw new Error('Uma nova tentativa de acesso foi iniciada.');
    storeSession(data, persistent);
    return data.user;
  }

  async function signup(nome, email, password, legalAcceptance) {
    if(legalAcceptance){
      const docs=await send('/rest/v1/rpc/nexodent_legal_catalog',{method:'POST',body:{}});
      if(!Array.isArray(docs)||!docs.some(doc=>doc.document===legalAcceptance.document&&doc.version===legalAcceptance.version&&doc.sha256===legalAcceptance.sha256&&doc.scope==='account'))throw new Error('Os termos ainda não estão disponíveis no servidor. O cadastro não foi enviado.');
    }
    const redirect = /^https?:$/.test(location.protocol)
      ? '?redirect_to=' + encodeURIComponent(location.origin + location.pathname + location.search)
      : '';
    // O nome é apenas informação de perfil, nunca autorização ou vínculo com a clínica.
    await send('/auth/v1/signup' + redirect, {
      method: 'POST', body: { email, password, data: { nome, ...(legalAcceptance?{legal_acceptance:legalAcceptance}:{}) } },
    });
  }

  async function logout() {
    const token=session?.access_token;
    storeSession(null,false);cloud.clinicId=null;recovery=false;
    if(typeof window.dispatchEvent==='function'&&typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('nexodent:signed-out'));
    if(token)await send('/auth/v1/logout?scope=local',{method:'POST',body:{}},token);
  }

  async function recover(email) {
    if (!/^https?:$/.test(location.protocol)) throw new Error('Abra a versão hospedada para recuperar a senha por e-mail.');
    const redirect = location.origin + location.pathname;
    await send('/auth/v1/recover?redirect_to=' + encodeURIComponent(redirect), { method: 'POST', body: { email } });
  }

  async function password(value) {
    await request('/auth/v1/user', { method: 'PUT', body: { password: value } });
    recovery = false;
  }

  const cloud = global.OralCloud = {
    enabled: Boolean(config?.enabled), clinicId: null, request, login, signup, logout,
    restoreSession, recover, password, config, downloadPatientAttachment,
    bindActor(userId) { requiredActor = userId; },
    get session() { return session; },
    get keep() { return keep; },
  };
})(window);
