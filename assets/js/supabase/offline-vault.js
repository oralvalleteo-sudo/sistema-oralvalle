/* Device-local encrypted clinic data. No Supabase credentials are stored here. */
(function (global) {
  'use strict';
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const random = size => crypto.getRandomValues(new Uint8Array(size));
  async function prefix(email) {
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify([location.origin, email.trim().toLowerCase()])));
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') + ':';
  }
  const scope = async (email, clinic) => await prefix(email) + clinic;
  const context = (id, version) => encoder.encode(JSON.stringify(['nexodent-offline-v1', id, version]));

  async function derive(secret, salt) {
    const digits = secret.replace(/[\s-]/g, '');
    // Preserve the original derivation for previously configured copies.
    const code = /^[0-9a-f]{32}$/i.test(secret) ? secret.toLowerCase()
      : /^\d{20}$/.test(digits) ? 'nexodent-num-v1:' + digits : null;
    if (!code) throw new Error('Código offline inválido.');
    const material = await crypto.subtle.importKey('raw', encoder.encode(code), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  function connect() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('nexodent-offline', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('clinics');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
    });
  }

  async function transaction(mode, action) {
    const database = await connect();
    try {
      return await new Promise((resolve, reject) => {
        const tx = database.transaction('clinics', mode);
        let value;
        tx.oncomplete = () => resolve(value);
        tx.onabort = () => reject(value instanceof Error ? value : tx.error);
        action(tx.objectStore('clinics'), result => { value = result; }, () => tx.abort());
      });
    } finally { database.close(); }
  }

  const read = id => transaction('readonly', (store, done) => {
    const request = store.get(id);
    request.onsuccess = () => done(request.result);
  });

  function handle(id, key, salt, record, version) {
    let queue = Promise.resolve();
    let closed = false;
    return {
      get record() { return record; },
      close() { closed = true; record = null; },
      async export() {
        const stored = await read(id);
        const binary = value => Array.from(new Uint8Array(value));
        return JSON.stringify({ format: 'nexodent-offline-v1', id, version: stored.version,
          salt: binary(stored.salt), iv: binary(stored.iv), ciphertext: binary(stored.ciphertext) });
      },
      write(change) {
        const next = queue.then(async () => {
          if (closed) throw new Error('Acesso offline bloqueado.');
          const candidate = change(record);
          const revision = version + 1;
          const iv = random(12);
          const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context(id, revision) },
            key, encoder.encode(JSON.stringify(candidate)));
          if (closed) throw new Error('Acesso offline bloqueado.');
          await transaction('readwrite', (store, done, abort) => {
            const request = store.get(id);
            request.onsuccess = () => {
              if ((request.result?.version || 0) !== version) {
                done(new Error('Outra aba alterou a cópia offline. Feche a outra aba e abra novamente.'));
                abort();
                return;
              }
              store.put({ salt, iv, ciphertext, version: revision }, id);
            };
          });
          version = revision;
          if (!closed) record = candidate;
          return candidate;
        });
        queue = next.catch(() => {});
        return next;
      },
    };
  }

  async function create(email, clinic, secret, record) {
    const id = await scope(email, clinic);
    const salt = random(16);
    const vault = handle(id, await derive(secret, salt), salt, null, 0);
    await vault.write(() => record);
    navigator.storage?.persist?.().catch(() => {});
    return vault;
  }

  async function replaceLostCode(email, clinic, secret, record) {
    const id = await scope(email, clinic);
    const previous = await read(id);
    if (!previous) throw new Error('A cópia anterior não foi encontrada neste aparelho.');
    const salt = random(16);
    const key = await derive(secret, salt);
    const version = previous.version + 1;
    const iv = random(12);
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context(id, version) },
      key, encoder.encode(JSON.stringify(record)));
    const archiveId = 'archive:' + id + ':' + previous.version;
    await transaction('readwrite', (store, done, abort) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result?.version !== previous.version) {
          done(new Error('Outra aba alterou a cópia offline. Feche a outra aba e tente novamente.'));
          abort();
          return;
        }
        const device = store.get('device:' + id);
        device.onsuccess = () => {
          store.add({ id, record: request.result, device: device.result }, archiveId);
          store.put({ salt, iv, ciphertext, version }, id);
          store.delete('device:' + id);
        };
      };
    });
    return handle(id, key, salt, record, version);
  }

  async function open(email, clinic, secret) {
    const id = await scope(email, clinic);
    const stored = await read(id);
    if (!stored) throw new Error('Acesso offline indisponível para esta conta e clínica.');
    const key = await derive(secret, stored.salt);
    let record;
    try {
      const result = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv, additionalData: context(id, stored.version) }, key, stored.ciphertext);
      record = JSON.parse(decoder.decode(result));
    } catch (_) { throw new Error('Código offline inválido ou cópia danificada.'); }
    return handle(id, key, stored.salt, record, stored.version);
  }

  function deviceAvailable() {
    return Boolean(global.isSecureContext && global.PublicKeyCredential && navigator.credentials?.create && navigator.credentials?.get);
  }

  function prfResult(credential) {
    const result = credential?.getClientExtensionResults().prf?.results?.first;
    if (result?.byteLength !== 32) return null;
    return result;
  }

  async function deviceAssertion(credentialId, salt) {
    const credential = await navigator.credentials.get({ publicKey: {
      challenge: random(32), timeout: 60000, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: credentialId, transports: ['internal'] }],
      extensions: { prf: { eval: { first: salt } } },
    } });
    const flags = credential?.response?.authenticatorData && new Uint8Array(credential.response.authenticatorData)[32];
    const actual = credential?.rawId && new Uint8Array(credential.rawId);
    const expected = new Uint8Array(credentialId);
    if (!actual || actual.length !== expected.length || !expected.every((byte, index) => byte === actual[index]) ||
        (flags & 5) !== 5) throw new Error('Confirme a autenticação do aparelho para continuar.');
    const result = prfResult(credential);
    if (!result) throw new Error('Este navegador não oferece desbloqueio offline por Face ID, digital ou PIN. Use o código offline.');
    return result;
  }

  const deviceContext = (id, credentialId) => encoder.encode(JSON.stringify([
    'nexodent-offline-device-v1', id, Array.from(new Uint8Array(credentialId)),
  ]));

  async function enableDevice(email, clinic, secret, actor) {
    if (!deviceAvailable()) throw new Error('A autenticação do aparelho não está disponível neste navegador.');
    const id = await scope(email, clinic);
    const vault = await open(email, clinic, secret);
    try {
      if (vault.record.member.id !== actor || vault.record.expires <= Date.now())
        throw new Error('Entre na sua conta e renove a cópia offline antes de configurar o aparelho.');
    } finally { vault.close(); }

    const salt = random(32);
    const userId = await crypto.subtle.digest('SHA-256', encoder.encode(id + ':' + actor));
    const registration = await navigator.credentials.create({ publicKey: {
      challenge: random(32), timeout: 60000, attestation: 'none',
      rp: { name: 'NexoDent offline' },
      user: { id: userId, name: email, displayName: 'NexoDent offline' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: salt } } },
    } });
    if (!registration?.rawId || registration.getClientExtensionResults().prf?.enabled === false)
      throw new Error('Este aparelho não oferece desbloqueio offline protegido. Use o código offline.');

    const credentialId = registration.rawId;
    const result = prfResult(registration) || await deviceAssertion(credentialId, salt);
    const key = await crypto.subtle.importKey('raw', result, 'AES-GCM', false, ['encrypt']);
    const iv = random(12);
    const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: deviceContext(id, credentialId) },
      key, encoder.encode(secret));
    await transaction('readwrite', store => store.put({ credentialId, salt, iv, wrapped }, 'device:' + id));
  }

  async function openWithDevice(email, clinic) {
    if (!deviceAvailable()) throw new Error('A autenticação do aparelho não está disponível. Use o código offline.');
    const id = await scope(email, clinic);
    const device = await read('device:' + id);
    if (!device) throw new Error('Configure Face ID, digital ou PIN em Meu acesso. Neste momento, use o código offline.');
    const result = await deviceAssertion(device.credentialId, device.salt);
    const key = await crypto.subtle.importKey('raw', result, 'AES-GCM', false, ['decrypt']);
    const secret = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: device.iv, additionalData: deviceContext(id, device.credentialId),
    }, key, device.wrapped);
    return open(email, clinic, decoder.decode(secret));
  }

  global.NexoOfflineVault = Object.freeze({
    create, open, replaceLostCode, deviceAvailable, enableDevice, openWithDevice,
    async clinic(email, configured) {
      if (configured) return configured;
      const keyPrefix = await prefix(email);
      const keys = await transaction('readonly', (store, done) => {
        const request = store.getAllKeys(IDBKeyRange.bound(keyPrefix, keyPrefix + '\uffff'));
        request.onsuccess = () => done(request.result);
      });
      if (keys.length !== 1) throw new Error('Abra o endereço da clínica que foi configurado para acesso offline.');
      return keys[0].slice(keyPrefix.length);
    },
    exists: async (email, clinic) => Boolean(await read(await scope(email, clinic))),
    code() {
      let digits = '';
      while (digits.length < 20) {
        for (const byte of random(24)) {
          if (byte < 250) digits += String(byte % 10);
        }
      }
      return digits.slice(0, 20).match(/.{4}/g).join('-');
    },
  });
})(window);
