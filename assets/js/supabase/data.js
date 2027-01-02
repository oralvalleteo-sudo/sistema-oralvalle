/* Classic script. Authentication and HTTP transport belong to OralCloud, not this adapter. */
(function (global) {
  'use strict';
  const roots = { p: 'patients', ag: 'appointments', dt: 'dentists', pr: 'procedures',
    mt: 'materials', vd: 'sales', cp: 'commission_payments', lem: 'reminders' };
  const children = {
    patients: { anam: ['patient_anamneses', 'object'], odo: ['patient_odontograms', 'value'],
      olog: ['odontogram_history', 'array'], evol: ['patient_evolutions', 'array'],
      dplan: ['dental_plans', 'array'], orcs: ['budgets', 'array'], trat: ['treatments', 'array'],
      arquivos: ['patient_files', 'array'], sign: ['patient_files', 'value'],
      signDate: ['patient_files', 'value'], signTermo: ['patient_files', 'value'],
      evolSign: ['patient_files', 'value'], evolSignDate: ['patient_files', 'value'] },
    patient_anamneses: { c: ['patient_conditions', 'map'] },
    budgets: { itens: ['budget_items', 'array'] }, treatments: { mats: ['treatment_materials', 'array'] },
    procedures: { mats: ['procedure_materials', 'array'] },
    sales: { pg: ['receipts', 'array'], plano: ['installments', 'array'] }
  };
  const tables = [...new Set(['clinic_settings', 'document_models', ...Object.values(roots),
    ...Object.values(children).flatMap(fields => Object.values(fields).map(x => x[0]))])];
  // Histórico e estruturas clínicas de cada paciente são lidos ao abrir o prontuário.
  // Os dados permanecem no banco e nunca são considerados apagados só por não estarem em memória.
  const deferredPatientTables = new Set(['patient_anamneses', 'patient_conditions', 'patient_odontograms',
    'odontogram_history', 'patient_evolutions', 'dental_plans',
    'treatments', 'treatment_materials']);
  // Propostas/orçamentos alimentam telas que listam todos os pacientes (ex.: Propostas).
  // São pequenas (~2 MB no total) e por isso voltam a ser lidas na abertura do sistema.
  const eagerPatientTables = new Set(['budgets', 'budget_items']);
  let state = null;
  let pending = Promise.resolve();
  const fileSlots = Object.keys(children.patients).filter(slot => children.patients[slot][0] === 'patient_files');
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const copy = value => JSON.parse(JSON.stringify(value));
  const canonical = value => JSON.stringify(value, function (_, v) {
    if (!object(v)) return v;
    return Object.keys(v).sort().reduce((out, key) => {
      Object.defineProperty(out, key, { value: v[key], enumerable: true }); return out;
    }, {});
  });
  const fail = (code, message) => Object.assign(new Error(message), { code });
  function cloud() {
    const c = global.OralCloud;
    if (!c || !c.enabled || typeof c.request !== 'function' || !c.clinicId)
      throw fail('CLOUD_NOT_READY', 'Selecione uma clínica autenticada antes de acessar os dados.');
    return c;
  }
  function put(target, key, value) {
    // Preserve even imported keys such as __proto__ without prototype mutation.
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  }
  function flatten(snapshot) {
    if (!object(snapshot)) throw fail('INVALID_SNAPSHOT', 'O banco precisa ser um objeto JSON.');
    const rows = new Map();
    function emit(table, id, parent, slot, position, kind, dados) {
      const key = table + ':' + id;
      if (rows.has(key)) throw fail('DUPLICATE_ID', 'Identificador duplicado em ' + table + '.');
      rows.set(key, { table, id, row: { parent_id: parent, slot, position, kind, dados } });
    }
    function entity(table, value, id, parent, slot, position) {
      const fields = children[table] || {};
      const dados = object(value) ? {} : value;
      if (object(value)) Object.keys(value).forEach(key => {
        if (!own(fields, key)) put(dados, key, value[key]);
      });
      emit(table, id, parent, slot, position, object(value) ? 'object' : 'value', dados);
      if (object(value)) Object.keys(fields).forEach(key => {
        if (own(value, key)) node(fields[key][0], fields[key][1], value[key], id, key);
      });
    }
    function node(table, type, value, parent, slot) {
      const id = JSON.stringify([parent, slot]);
      if (type === 'array' && Array.isArray(value)) {
        emit(table, id, parent, slot, -1, 'array', null);
        value.forEach((item, position) => {
          const identity = object(item) && own(item, 'id') ? ['id', item.id] : ['position', position];
          entity(table, item, JSON.stringify([parent, slot, identity]), parent, slot, position);
        });
      } else if (type === 'map' && object(value)) {
        emit(table, id, parent, slot, -1, 'map', null);
        Object.keys(value).forEach((key, position) =>
          emit(table, JSON.stringify([parent, slot, ['key', key]]), parent, slot, position,
            'entry', { key, value: value[key] }));
      } else if (type === 'object' && object(value)) {
        entity(table, value, id, parent, slot, 0);
      } else emit(table, id, parent, slot, -1, 'value', value);
    }
    Object.keys(snapshot).forEach(key => {
      if (own(roots, key)) node(roots[key], 'array', snapshot[key], null, key);
      else if (key === 'rxm') node('document_models', 'map', snapshot[key], null, key);
      else emit('clinic_settings', JSON.stringify([null, key]), null, key, 0, 'value', snapshot[key]);
    });
    return rows;
  }
  function inflate(payload) {
    const buckets = new Map();
    tables.forEach(table => {
      const list = payload.tables[table] || [];
      if (!Array.isArray(list)) throw fail('INVALID_RESPONSE', 'Resposta relacional inválida.');
      list.forEach(row => {
        const key = JSON.stringify([table, row.parent_id, row.slot]);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(row);
      });
    });
    function node(table, parent, slot) {
      const list = buckets.get(JSON.stringify([table, parent, slot]));
      if (!list) return { present: false };
      const marker = list.find(row => row.position === -1);
      if (marker && marker.kind === 'array') return { present: true, value: list
        .filter(row => row.position >= 0).sort((a, b) => a.position - b.position).map(row => entity(table, row)) };
      if (marker && marker.kind === 'map') {
        const value = {};
        list.filter(row => row.kind === 'entry').sort((a, b) => a.position - b.position)
          .forEach(row => put(value, row.dados.key, row.dados.value));
        return { present: true, value };
      }
      return { present: true, value: entity(table, marker || list[0]) };
    }
    function entity(table, row) {
      const value = copy(row.dados);
      if (row.kind === 'object' && object(value)) Object.entries(children[table] || {}).forEach(([slot, spec]) => {
        const child = node(spec[0], row.id, slot);
        if (child.present) put(value, slot, child.value);
      });
      return value;
    }
    const result = {};
    Object.entries(roots).forEach(([key, table]) => {
      const value = node(table, null, key); if (value.present) put(result, key, value.value);
    });
    const models = node('document_models', null, 'rxm');
    if (models.present) put(result, 'rxm', models.value);
    (payload.tables.clinic_settings || []).forEach(row => put(result, row.slot, row.dados));
    return result;
  }
  function enqueue(work) {
    const next = pending.then(work);
    pending = next.catch(() => {});
    return next;
  }
  function snapshot(value) {
    const projected = { ...value };
    if (Array.isArray(value.p)) projected.p = value.p.map(patient => {
      const fields = { ...patient };
      fileSlots.forEach(slot => { delete fields[slot]; });
      return fields;
    });
    return copy(projected);
  }
  function loaded(clinic) {
    if (!state || state.clinic !== clinic || cloud().clinicId !== clinic)
      throw fail('LOAD_REQUIRED', 'Carregue esta clínica antes de continuar.');
    return state;
  }
  async function rpc(name, body) {
    return cloud().request('/rest/v1/rpc/' + name, { method: 'POST', body });
  }
  // Optional server-owned top-level reference. Never trust a reference inside
  // client-writable dados. Inline files and signed documents retain old behavior.
  async function hydrateExternalAttachment(row, clinic, checkContext) {
    if (!own(row, 'external_attachment')) return row;
    const ref = row.external_attachment;
    const invalid = () => fail('ATTACHMENT_INVALID', 'Anexo privado não pôde ser verificado. Nenhum arquivo parcial foi aceito.');
    const hex = /^[0-9a-f]{64}$/;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const prefix = /^data:(image\/(jpeg|png|gif|webp)|application\/pdf|text\/plain)(;filename=[a-zA-Z0-9_.-]+)?;base64$/i;
    if (!object(ref) || !object(row.dados) || row.slot !== 'arquivos' || row.kind !== 'object' ||
        own(row.dados, 'data') || row.dados.assinaturaTipo || row.dados.sha256 ||
        /assinad/i.test(String(row.dados.categoria || '')) || !uuid.test(clinic) ||
        ref.version !== 1 || typeof ref.sha256 !== 'string' || ref.sha256.length !== 64 || !hex.test(ref.sha256) ||
        !Number.isInteger(ref.bytes) || ref.bytes < 1 || ref.bytes > 10485760 ||
        typeof ref.original_prefix !== 'string' || ref.original_prefix.trim() !== ref.original_prefix || !prefix.test(ref.original_prefix) ||
        typeof ref.object_path !== 'string' || typeof row.id !== 'string' ||
        (row.dados.photoSha256 && String(row.dados.photoSha256).toLowerCase() !== ref.sha256) ||
        !global.crypto?.subtle || typeof cloud().downloadPatientAttachment !== 'function') throw invalid();
    const digest = async value => Array.from(new Uint8Array(await global.crypto.subtle.digest('SHA-256', value)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    const identity = await digest(new TextEncoder().encode(row.id));
    checkContext();
    if (ref.object_path !== clinic + '/' + identity + '/' + ref.sha256) throw invalid();
    const bytes = await cloud().downloadPatientAttachment(clinic, ref.object_path, ref.bytes);
    checkContext();
    if (!(bytes instanceof Uint8Array) || bytes.length !== ref.bytes || await digest(bytes) !== ref.sha256) throw invalid();
    checkContext();
    let binary = '';
    for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    const restored = { ...row, dados: { ...row.dados, data: ref.original_prefix + ',' + btoa(binary) } };
    delete restored.external_attachment;
    return restored;
  }
  async function rowChunks(clinic, revision, table, id, checkContext = () => {}) {
    const context = captureReadContext();
    const externalProtocol = table === 'patient_files' &&
      state?.clinic === clinic && state.attachmentReadProtocol === 1;
    const endpoint = externalProtocol ? 'clinic_row_chunk_external_v1' : 'clinic_row_chunk';
    let offset = 0;
    let bytes = 0;
    const parts = [];
    do {
      checkContext();
      const part = await rpc(endpoint, { p_clinic: clinic, p_revision: revision,
        p_table: table, p_id: id, p_offset: offset });
      checkContext();
      if (part.revision !== revision || typeof part.text !== 'string' ||
        (part.next !== null && (!Number.isInteger(part.next) || part.next <= offset)))
        throw fail('INVALID_RESPONSE', 'Bloco de dados inválido.');
      bytes += part.text.length * 2;
      if (bytes > 67108864) throw fail('ROW_TOO_LARGE', 'Registro excede o limite seguro de leitura no navegador. Solicite extração administrativa sem remover o original.');
      parts.push(part.text);
      offset = part.next;
    } while (offset !== null);
    const row = JSON.parse(parts.join(''));
    if (row.id !== id) throw fail('INVALID_RESPONSE', 'Identidade do registro inválida.');
    if (table === 'patient_files' && own(row, 'external_attachment')) {
      if (!externalProtocol) throw fail('ATTACHMENT_INVALID', 'Protocolo de anexo externo não negociado.');
      return hydrateExternalAttachment(row, clinic, () => { context.check(); checkContext(); });
    }
    return row;
  }
  async function pages(name, body, revision, table, checkContext = () => {}) {
    const rows = [];
    let cursor = null;
    do {
      checkContext();
      const page = await rpc(name, { ...body, p_after: cursor });
      checkContext();
      if (page.revision !== revision || !Array.isArray(page.rows) ||
        (page.next !== null && (typeof page.next !== 'string' || page.next === cursor)))
        throw fail('INVALID_RESPONSE', 'Página de dados inválida.');
      for (const row of page.rows) rows.push(row.chunked ? await rowChunks(body.p_clinic, revision, table, row.id, checkContext) : row);
      cursor = page.next;
    } while (cursor !== null);
    return rows;
  }
  // Read independent tables concurrently, but cap in-flight RPCs to avoid
  // flooding Supabase on slower connections or larger clinics.
  async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    async function runWorker() {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runWorker));
    return results;
  }

  function captureReadContext() {
    const c = cloud(), clinic = c.clinicId, user = c.session?.user?.id, epoch = fileListEpoch;
    return { clinic, check() {
      if (epoch !== fileListEpoch || cloud().clinicId !== clinic || cloud().session?.user?.id !== user)
        throw fail('CLINIC_CHANGED', 'A clínica ou conta mudou durante a leitura.');
    } };
  }
  async function load({ full = false } = {}) {
    const { clinic, check } = captureReadContext();
    return enqueue(async () => {
      check();
      if (!full) state = null;
      const payload = await rpc('clinic_load_start', { p_clinic: clinic });
      check();
      if (payload?.protocol !== 2 || !object(payload.access) || typeof payload.revision !== 'string')
        throw fail('INVALID_RESPONSE', 'Protocolo de leitura indisponível. Aplique a migration de leitura paginada.');
      const attachmentReadProtocol = payload.attachment_read_protocol === 1 ? 1 : 0;
      payload.tables = {};
      const readableTables = tables.filter(name => name !== 'patient_files' && (full || !deferredPatientTables.has(name)));
      await mapWithConcurrency(readableTables, 4, async table => {
        const rows = payload.access[table]?.read
          ? await pages('clinic_load_page', { p_clinic: clinic,
              p_revision: payload.revision, p_table: table }, payload.revision, table, check)
          : [];
        payload.tables[table] = rows;
      });
      check();
      const final = await rpc('clinic_load_start', { p_clinic: clinic });
      check();
      if (final.revision !== payload.revision || (final.attachment_read_protocol === 1 ? 1 : 0) !== attachmentReadProtocol) throw fail('40001', 'A clínica mudou durante a leitura. Tente carregar novamente.');
      if (cloud().clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou durante a leitura.');
      if (!payload || !object(payload.tables) || !object(payload.access) || typeof payload.revision !== 'string')
        throw fail('INVALID_RESPONSE', 'Resposta da clínica inválida.');
      const data = inflate(payload);
      // Capture BEFORE the caller runs migrate(): inserted defaults must remain real changes.
      // Detached JSON is essential: migrate mutates cl/hc/anam maps in place.
      const patients = new Map((payload.tables.patients || []).filter(row => row.kind === 'object')
        .map(row => [JSON.stringify(row.dados.id), row.id]));
      state = { clinic, full, attachmentReadProtocol, revision: payload.revision, baseline: flatten(snapshot(data)), access: payload.access,
        patients, loadedPatientRoots: new Set(full ? patients.values() : []) };
      return data;
    });
  }
  function rowOwners(rows, currentState) {
    const byId = new Map();
    rows.forEach(value => byId.set(value.id, value));
    const rootIds = new Set(currentState.patients.values());
    if (currentState.full) {
      rows.forEach(value => {
        if (value.table === 'patients' && value.row.kind === 'object') rootIds.add(value.id);
      });
    }
    const cache = new Map();
    function owner(value) {
      if (cache.has(value.id)) return cache.get(value.id);
      let id = value.id, parent = value.row.parent_id;
      if (rootIds.has(id)) { cache.set(value.id, id); return id; }
      const seen = new Set([id]);
      while (parent && !seen.has(parent)) {
        if (rootIds.has(parent)) { cache.set(value.id, parent); return parent; }
        seen.add(parent);
        const ancestor = byId.get(parent);
        parent = ancestor ? ancestor.row.parent_id : null;
      }
      cache.set(value.id, null);
      return null;
    }
    return owner;
  }
  function deferredRowAllowed(value, ownerOf, currentState) {
    if (!deferredPatientTables.has(value.table)) return true;
    const owner = ownerOf(value);
    return !!owner && (currentState.full || currentState.loadedPatientRoots.has(owner));
  }

  function patientLoaded(patientId) {
    if (!state) return false;
    const rootId = state.patients.get(JSON.stringify(patientId));
    return state.full || !!rootId && state.loadedPatientRoots.has(rootId);
  }

  // O servidor devolve só a linha do paciente aberto, sem a linha "marcadora" da lista.
  // Nesse caso inflate() monta o paciente como objeto único em vez de lista de um item.
  function firstPatient(result) {
    const p = result && result.p;
    return Array.isArray(p) ? (p[0] || null) : (object(p) ? p : null);
  }

  // Index references to existing baseline rows, not a duplicate clinical cache.
  // Weak keys avoid retaining old clinics and checkpoints. Every in-place baseline
  // mutation must invalidate the index; replacement Maps naturally start fresh.
  const patientBaselineIndexes = new WeakMap();
  function indexedPatientRows(current, rootId) {
    let index = patientBaselineIndexes.get(current.baseline);
    if (!index) {
      index = new Map();
      const ownerOf = rowOwners([...current.baseline.values()], current);
      current.baseline.forEach(value => {
        if (!deferredPatientTables.has(value.table) && !eagerPatientTables.has(value.table)) return;
        const owner = ownerOf(value);
        if (!owner) return;
        if (!index.has(owner)) index.set(owner, []);
        index.get(owner).push(value);
      });
      patientBaselineIndexes.set(current.baseline, index);
    }
    return index.get(rootId) || [];
  }
  async function loadPatient(patientId) {
    const { clinic, check } = captureReadContext();
    return enqueue(async () => {
      check();
      const current = loaded(clinic);
      const rootId = current.patients.get(JSON.stringify(patientId));
      if (!rootId) throw fail('INVALID_PATIENT', 'Salve o paciente antes de abrir o prontuário completo.');
      if (current.loadedPatientRoots.has(rootId)) {
        const payload = { tables: Object.fromEntries(tables.map(table => [table, []])) };
        const root = current.baseline.get('patients:' + rootId);
        if (!root) throw fail('INVALID_PATIENT', 'O cadastro do paciente não está disponível.');
        payload.tables.patients.push({ id: root.id, ...root.row });
        for (const value of indexedPatientRows(current, rootId)) {
          payload.tables[value.table].push({ id: value.id, ...value.row });
        }
        check();
        return firstPatient(inflate(payload));
      }
      const response = await rpc('clinic_patient_details', { p_clinic: clinic, p_revision: current.revision, p_patient: rootId });
      check();
      if (loaded(clinic) !== current) throw fail('40001', 'Os dados mudaram durante a leitura do prontuário.');
      if (!response || response.revision !== current.revision || !object(response.tables))
        throw fail('INVALID_RESPONSE', 'Resposta do prontuário inválida.');
      const payload = { tables: Object.fromEntries(tables.map(table => [table, []])) };
      const root = current.baseline.get('patients:' + rootId);
      if (!root) throw fail('INVALID_PATIENT', 'O cadastro do paciente não está disponível.');
      payload.tables.patients.push({ id: root.id, ...root.row });
      Object.entries(response.tables).forEach(([table, list]) => {
        if (!tables.includes(table) || !Array.isArray(list)) return;
        payload.tables[table] = list.map(row => ({ ...row }));
      });
      const patient = firstPatient(inflate(payload));
      if (!patient) throw fail('INVALID_RESPONSE', 'Não foi possível reconstruir o prontuário.');
      // Registra o baseline apenas para este paciente. Outros prontuários continuam fora da memória.
      const patientRows = flatten(snapshot({ p: [patient] }));
      patientBaselineIndexes.delete(current.baseline);
      patientRows.forEach((value, key) => {
        if (value.table !== 'patients' && deferredPatientTables.has(value.table)) current.baseline.set(key, value);
      });
      current.loadedPatientRoots.add(rootId);
      return patient;
    });
  }

  // Only explicit appends to these five collections can use the new RPC.
  const appendTables = new Set(['patients','appointments','sales','receipts','patient_evolutions']);
  const collectionKey = (table,row) => JSON.stringify([table,row.parent_id,row.slot]);
  function independentAppendKeys(changes,baseline,current) {
    const groups=new Map(), max=new Map();
    baseline.forEach(v=>{
      if(!appendTables.has(v.table))return;
      const group=collectionKey(v.table,v.row);
      max.set(group,Math.max(max.get(group)??-1,v.row.position));
    });
    for(const change of changes){
      if(!appendTables.has(change.table))continue;
      const key=change.table+':'+change.id;
      const row=(current.get(key)||baseline.get(key))?.row;
      if(!row)continue;
      const group=collectionKey(change.table,row);
      if(!groups.has(group))groups.set(group,[]);
      groups.get(group).push({key,row,change});
    }
    const result=[];
    for(const [group,list] of groups){
      if(list.some(v=>baseline.has(v.key)||v.change.delete||
        !(v.row.kind==='object'&&own(v.row.dados,'id') || v.row.kind==='array'&&v.row.position===-1)))continue;
      const objects=list.filter(v=>v.row.kind==='object').sort((a,b)=>a.row.position-b.row.position);
      const start=(max.get(group)??-1)+1;
      if(objects.every((v,i)=>v.row.position===start+i))result.push(...objects.map(v=>v.key));
    }
    return result;
  }
  async function save(snapshot, operationId) {
    // Capture synchronously: subsequent edits to the caller's db must not alter this save.
    const captured = global.OralCloudData.snapshot(snapshot);
    const clinic = cloud().clinicId, user = cloud().session?.user?.id, epoch = fileListEpoch;
    return enqueue(async () => {
      const c = cloud();
      if (!state || state.clinic !== clinic || c.clinicId !== clinic || c.session?.user?.id!==user || epoch!==fileListEpoch)
        throw fail('LOAD_REQUIRED', 'Carregue esta clínica antes de salvar.');
      const current = flatten(captured), changes = [], expectedRows = {};
      const currentRows = [...current.values()];
      const ownerOf = rowOwners(currentRows, state);
      const reminderBaseline = new Map();
      const positionOverrides = {...(state.positionOverrides||{})};
      const affectedGroups=new Set(Object.keys(positionOverrides).map(key=>state.baseline.get(key)).filter(Boolean).map(v=>collectionKey(v.table,v.row)));
      function changed(value, deletion, before) {
        const access = state.access[value.table];
        // No hidden baseline rows exist here. Server also checks per-slot permissions.
        if (!access || !access.read) {
          if (!deletion) throw fail('CLOUD_PERMISSION_DENIED', 'Dados não acessíveis: ' + value.table);
          return;
        }
        if (!access.admin && !access.write?.[value.row.slot])
          throw fail('CLOUD_PERMISSION_DENIED', 'Sem permissão de edição: ' + value.table + '/' + value.row.slot);
        if (value.table === 'reminders' && value.row.slot === 'lem' &&
          (value.row.kind === 'object' || !deletion && value.row.kind === 'array')) {
          reminderBaseline.set(value.id, before?.row.dados ?? null);
        }
        const token=value.table+':'+value.id, override=positionOverrides[token];
        if(before&&!deletion&&before.row.position!==value.row.position&&affectedGroups.has(collectionKey(value.table,before.row)))
          throw fail('40001','CLOUD_CONFLICT: Sincronize a lista antes de reordenar registros.');
        const outgoing=Number.isInteger(override)&&!deletion
          ? {...value,row:{...value.row,position:override}}:value;
        changes.push(deletion ? { table: value.table, id: value.id, delete: true } : outgoing);
        // O servidor compara somente as linhas que esta gravação pretende alterar.
        // Assim, mudanças em outros pacientes/registros não bloqueiam este salvamento.
        expectedRows[token] = before ? (Number.isInteger(override)?{...before.row,position:override}:before.row) : null;
      }
      current.forEach((value, key) => {
        if (!deferredRowAllowed(value, ownerOf, state)) return;
        const before = state.baseline.get(key);
        if (before && value.table === 'reminders' && value.row.kind === 'object' &&
          before.row.kind === 'object' && own(value.row.dados,'id') && canonical(before.row.dados) === canonical(value.row.dados)) return;
        if (!before || canonical(before.row) !== canonical(value.row)) changed(value, false, before);
      });
      state.baseline.forEach((value, key) => { if (!current.has(key)) changed(value, true, value); });
      if (changes.length > 50000)
        throw fail('IMPORT_TOO_LARGE', 'Importação excede 50.000 alterações por transação. Não divida automaticamente: solicite uma importação administrativa para manter as relações.');
      // Keep a rebased session on its old revision until normal sync reloads remote data.
      if (!changes.length && state.awaitingRemoteSync) return state.revision;
      const writeBody = { p_clinic: clinic, p_revision: state.revision, p_changes: changes };
      const appendKeys=operationId?[]:independentAppendKeys(changes,state.baseline,current);
      let result;
      try {
        if (operationId) {
          // Escritas offline continuam usando recibos idempotentes e a proteção estrita.
          result = await rpc('clinic_apply_offline', { ...writeBody, p_operation: operationId });
        } else if (!changes.length || reminderBaseline.size === changes.length) {
          // No-op valida a revisão global. Lembretes já possuem RPC independente legado.
          result = await rpc('clinic_apply', writeBody);
        } else {
          try {
            if(appendKeys.length){
              try{
                result=await rpc('clinic_apply_concurrent_append',{...writeBody,p_expected:expectedRows,p_append_keys:appendKeys});
              }catch(error){
                if(error.code!=='PGRST202')throw error;
              }
            }
            if(!result)result = await rpc('clinic_apply_concurrent', { ...writeBody, p_expected: expectedRows });
          } catch (error) {
            // Compatibilidade durante a implantação: sem a migration nova, mantém o
            // salvamento antigo (com conflito global seguro, sem sobrescrita).
            if (error.code !== 'PGRST202') throw error;
            result = await rpc('clinic_apply', writeBody);
          }
        }
      } catch (error) {
        const conflict = error.code === '40001' || /CLOUD_CONFLICT/i.test(error.message);
        if (operationId || !conflict || !changes.length || reminderBaseline.size !== changes.length || cloud().clinicId !== clinic) throw error;
        try {
          result = await rpc('clinic_apply_independent_reminders', {
            ...writeBody, p_expected: Object.fromEntries(reminderBaseline)
          });
        } catch (reminderError) {
          if (reminderError.code === 'PGRST202') throw error;
          throw reminderError;
        }
      }
      if (!result || typeof result.revision !== 'string') throw fail('INVALID_RESPONSE', 'Revisão inválida.');
      if (cloud().clinicId !== clinic || cloud().session?.user?.id!==user || epoch!==fileListEpoch)
        throw fail('CLINIC_CHANGED','A clínica ou conta mudou durante a gravação.');
      if(result.positions!==undefined){
        if(!Array.isArray(result.positions))throw fail('INVALID_RESPONSE','Posições da gravação inválidas.');
        const allowed=new Set(appendKeys),seen=new Set();
        for(const v of result.positions){
          const key=v?.table+':'+v?.id, local=current.get(key)?.row;
          if(!allowed.has(key)||seen.has(key)||!local||!Number.isInteger(v.position)||v.position<0||v.position>2147483647)
            throw fail('INVALID_RESPONSE','Posição da gravação inválida.');
          seen.add(key);
          if(v.position===local.position)delete positionOverrides[key];else positionOverrides[key]=v.position;
        }
      }
      for(const key of Object.keys(positionOverrides))if(!current.has(key)&&!deferredPatientTables.has(state.baseline.get(key)?.table))delete positionOverrides[key];
      // Mantém o baseline parcial: registros clínicos de pacientes ainda não abertos não são apagados.
      const baseline = new Map(state.baseline);
      const baselineOwnerOf = rowOwners([...state.baseline.values()], state);
      baseline.forEach((value, key) => {
        if (current.has(key)) return;
        if (!deferredPatientTables.has(value.table) || deferredRowAllowed(value, baselineOwnerOf, state)) baseline.delete(key);
      });
      current.forEach((value, key) => { if (deferredRowAllowed(value, ownerOf, state) || !deferredPatientTables.has(value.table)) baseline.set(key, value); });
      const awaitingRemoteSync = result.rebased === true;
      for(const key of Object.keys(positionOverrides))if(!baseline.has(key))delete positionOverrides[key];
      state = { ...state, revision: awaitingRemoteSync ? state.revision : result.revision, baseline, awaitingRemoteSync, positionOverrides };
      state.patients = new Map([...current.values()].filter(value => value.table === 'patients' && value.row.kind === 'object')
        .map(value => [JSON.stringify(value.row.dados.id), state.patients.get(JSON.stringify(value.row.dados.id)) || value.id]));
      return state.revision;
    });
  }
  function prepareDefaults(snapshot) {
    if (!state) throw fail('LOAD_REQUIRED', 'Carregue a clínica antes de preparar os dados.');
    // migrate() cria campos vazios para telas ocultas. Eles não são registros remotos novos.
    flatten(global.OralCloudData.snapshot(snapshot)).forEach((value, key) => {
      const access = state.access[value.table];
      const editable = access && (access.admin || access.write?.[value.row.slot]);
      if (!editable) {
        patientBaselineIndexes.delete(state.baseline);
        state.baseline.set(key, value);
      }
    });
  }
  // Galerias e Documentos podem solicitar a mesma lista simultaneamente.
  // Compartilha somente a leitura em curso, nunca cache persistente ou leitura
  // anterior a uma gravação enfileirada. Cada consumidor recebe sua própria cópia.
  const fileLists = new Map();
  let fileListEpoch = 0;
  async function files(patientId) {
    const c = cloud(), clinic = c.clinicId, user = c.session?.user?.id;
    const epoch = fileListEpoch, key = JSON.stringify([clinic, user, patientId]);
    const checkContext = () => {
      if (epoch !== fileListEpoch || cloud().clinicId !== clinic || cloud().session?.user?.id !== user)
        throw fail('CLINIC_CHANGED', 'A clínica ou conta mudou durante a leitura dos arquivos.');
    };
    let entry = fileLists.get(key);
    if (!entry || entry.barrier !== pending) {
      const task = enqueue(async () => {
        checkContext();
        const current = loaded(clinic), revision = current.revision;
        const parent = current.patients.get(JSON.stringify(patientId));
        if (!parent) throw fail('INVALID_PATIENT', 'Salve o paciente antes de acessar os arquivos.');
        const rows = await pages('clinic_files_page', { p_clinic: clinic, p_revision: revision,
          p_patient: parent }, revision, 'patient_files');
        checkContext();
        if (loaded(clinic) !== current || current.revision !== revision)
          throw fail('40001', 'Os dados mudaram durante a leitura dos arquivos.');
        return rows;
      });
      entry = { task, barrier: pending };
      fileLists.set(key, entry);
    }
    try {
      const rows = await entry.task;
      checkContext();
      return copy(rows);
    } finally {
      if (fileLists.get(key) === entry) fileLists.delete(key);
    }
  }
  let activeFileReads = 0;
  const waitingFileReads = [];
  // Agrupa somente downloads simultâneos do mesmo paciente/arquivo na mesma
  // sessão e fila de gravação. Não mantém uma cópia persistente do original.
  const fileDownloads = new Map();
  async function file(patientId, rowId) {
    const clinic = cloud().clinicId, user = cloud().session?.user?.id, epoch = fileListEpoch;
    const barrier = pending, key = JSON.stringify([clinic, user, patientId, rowId]);
    const checkContext = () => {
      if (epoch !== fileListEpoch || cloud().clinicId !== clinic || cloud().session?.user?.id !== user)
        throw fail('CLINIC_CHANGED', 'A clínica ou conta mudou durante a leitura.');
    };
    let entry = fileDownloads.get(key);
    if (!entry || entry.barrier !== barrier) {
      const task = (async () => {
        if (activeFileReads >= 3) await new Promise(resolve => waitingFileReads.push(resolve));
        else activeFileReads++;
        try {
          await pending;
          checkContext();
          const current = loaded(clinic), revision = current.revision;
          const parent = current.patients.get(JSON.stringify(patientId));
          if (!parent) throw fail('INVALID_PATIENT', 'Salve o paciente antes de acessar os arquivos.');
          const row = await rowChunks(clinic, revision, 'patient_files', rowId, checkContext);
          checkContext();
          if (loaded(clinic) !== current || current.revision !== revision)
            throw fail('40001', 'Os dados mudaram durante a leitura. Abra a fotografia novamente.');
          if (row.parent_id !== parent)
            throw fail('INVALID_RESPONSE', 'Arquivo não pertence ao paciente.');
          return row;
        } finally {
          const next = waitingFileReads.shift();
          if (next) next(); else activeFileReads--;
        }
      })();
      entry = { task, barrier };
      fileDownloads.set(key, entry);
    }
    try {
      const row = await entry.task;
      checkContext();
      // Cópias independentes evitam que um consumidor altere os dados de outro.
      return typeof global.structuredClone === 'function' ? global.structuredClone(row) : copy(row);
    } finally {
      if (fileDownloads.get(key) === entry) fileDownloads.delete(key);
    }
  }
  async function changeFile(patientId, operation, data) {
    const captured = copy(data);
    const clinic = cloud().clinicId;
    return enqueue(async () => {
      const current = loaded(clinic);
      const parent = current.patients.get(JSON.stringify(patientId));
      if (!parent) throw fail('INVALID_PATIENT', 'Salve e recarregue o paciente antes de anexar arquivos.');
      if (operation === 'append') {
        captured.row_id = JSON.stringify([parent, 'arquivos', ['id', captured.file.id]]);
        captured.marker_id = JSON.stringify([parent, 'arquivos']);
      } else if (operation === 'signature') {
        captured.ids = Object.fromEntries(Object.keys(captured.values).map(slot => [slot, JSON.stringify([parent, slot])]));
      }
      const result = await rpc('clinic_file_apply', { p_clinic: clinic, p_revision: current.revision,
        p_patient: parent, p_operation: operation, p_data: captured });
      loaded(clinic);
      if (typeof result.revision !== 'string') throw fail('INVALID_RESPONSE', 'Revisão de arquivo inválida.');
      current.revision = result.revision;
      return result.revision;
    });
  }
  async function fullData(current, captured) {
      const clinic = current.clinic;
      let bytes = JSON.stringify(captured).length * 2;
      if (bytes > 67108864) throw fail('EXPORT_TOO_LARGE', 'Backup grande exige exportação administrativa completa do banco e do Storage. Nenhum arquivo parcial foi gerado.');
      const payload = { tables: { patients: [] } };
      for (const patient of captured.p || []) {
        const parent = current.patients.get(JSON.stringify(patient.id));
        if (!parent) continue;
        const descriptors = await pages('clinic_files_page', { p_clinic: clinic, p_revision: current.revision,
          p_patient: parent }, current.revision, 'patient_files');
        payload.tables.patients = [{ id: parent, parent_id: null, slot: 'p', position: 0, kind: 'object', dados: {} }];
        payload.tables.patient_files = [];
        for (const descriptor of descriptors) {
          const row = await rowChunks(clinic, current.revision, 'patient_files', descriptor.id);
          bytes += JSON.stringify(row).length * 2;
          if (bytes > 67108864) throw fail('EXPORT_TOO_LARGE', 'Backup excede o limite seguro de memória. Use o backup administrativo completo do banco e do Storage. Nenhum backup parcial foi gerado.');
          payload.tables.patient_files.push(row);
        }
        payload.tables.patients.unshift({ id: 'export-patients', parent_id: null, slot: 'p', position: -1, kind: 'array', dados: null });
        const restored = inflate(payload).p;
        if (restored?.[0]) Object.assign(patient, restored[0]);
      }
      const final = await rpc('clinic_load_start', { p_clinic: clinic });
      if (final.revision !== current.revision || (final.attachment_read_protocol === 1 ? 1 : 0) !== (current.attachmentReadProtocol || 0)) throw fail('40001', 'A clínica mudou durante o backup. Repita sem gravações simultâneas.');
      loaded(clinic);
      return captured;
  }
  // Exportação progressiva: não mantém todos os anexos na memória.
  async function exportToWritable(value, writable, progress) {
    const captured = snapshot(value);
    const clinic = cloud().clinicId;
    return enqueue(async () => {
      const current = loaded(clinic);
      const revision = current.revision;
      const encoder = new TextEncoder();
      let bytes = 0;
      async function write(text) {
        const part = encoder.encode(text);
        await writable.write(part);
        bytes += part.byteLength;
      }
      await write('{"app":"consultorio","v":2,"exp":' + JSON.stringify(new Date().toISOString()) + ',"data":{');
      let firstKey = true;
      for (const [key, val] of Object.entries(captured)) {
        if (!firstKey) await write(',');
        firstKey = false;
        await write(JSON.stringify(key) + ':');
        if (key !== 'p' || !Array.isArray(val)) { await write(JSON.stringify(val)); continue; }
        await write('[');
        for (let i = 0; i < val.length; i++) {
          if (i) await write(',');
          const patient = { ...val[i] };
          const parent = current.patients.get(JSON.stringify(patient.id));
          if (parent) {
            const descriptors = await pages('clinic_files_page', {
              p_clinic: clinic, p_revision: revision, p_patient: parent
            }, revision, 'patient_files');
            const payload = { tables: { patients: [
              { id: 'export-patients', parent_id: null, slot: 'p', position: -1, kind: 'array', dados: null },
              { id: parent, parent_id: null, slot: 'p', position: 0, kind: 'object', dados: {} }
            ], patient_files: [] } };
            for (const descriptor of descriptors) {
              const row = await rowChunks(clinic, revision, 'patient_files', descriptor.id);
              payload.tables.patient_files.push(row);
            }
            const restored = inflate(payload).p;
            if (restored?.[0]) Object.assign(patient, restored[0]);
          }
          await write(JSON.stringify(patient));
          if (typeof progress === 'function') progress(i + 1, val.length, bytes);
        }
        await write(']');
      }
      const final = await rpc('clinic_load_start', { p_clinic: clinic });
      if (final.revision !== revision || (final.attachment_read_protocol === 1 ? 1 : 0) !== (current.attachmentReadProtocol || 0)) throw fail('40001', 'Dados alterados durante o backup. Tente novamente sem gravações simultâneas.');
      loaded(clinic);
      await write('}}');
      return bytes;
    });
  }
  async function exportData(value) {
    const captured = snapshot(value);
    const clinic = cloud().clinicId;
    return enqueue(async () => {
      const current = loaded(clinic);
      return fullData(current, captured);
    });
  }
  async function restoreData(value) {
    const captured = copy(value);
    const clinic = cloud().clinicId;
    return enqueue(async () => {
      const current = loaded(clinic);
      if (!current.access.patients?.admin) throw fail('42501', 'Restaurar a clínica exige administrador.');
      const payload = { tables: {} };
      current.baseline.forEach(value => {
        (payload.tables[value.table] ||= []).push({ id: value.id, ...value.row });
      });
      const complete = await fullData(current, inflate(payload));
      const before = flatten(complete), after = flatten(captured), changes = [];
      after.forEach((value, key) => { if (!before.has(key) || canonical(before.get(key).row) !== canonical(value.row)) changes.push(value); });
      before.forEach((value, key) => { if (!after.has(key)) changes.push({ table: value.table, id: value.id, delete: true }); });
      if (changes.length > 50000 || JSON.stringify(changes).length * 2 > 5242880)
        throw fail('RESTORE_TOO_LARGE', 'Restauração grande exige importação administrativa em janela de manutenção, com backup verificado. Nada foi alterado.');
      try {
        return await rpc('clinic_apply', { p_clinic: clinic, p_revision: current.revision, p_changes: changes });
      } finally { state = null; }
    });
  }
  // Leitura filtrada/paginada no servidor. As telas podem solicitar apenas o
  // conjunto necessário, sem baixar a tabela inteira. O cursor é opaco e está
  // vinculado à revisão do banco para impedir mistura de versões diferentes.
  async function queryPage(options = {}) {
    const clinic = cloud().clinicId;
    return enqueue(async () => {
      const current = loaded(clinic);
      const table = String(options.table || '');
      if (!tables.includes(table) || table === 'patient_files')
        throw fail('INVALID_QUERY_TABLE', 'Tabela não permitida para consulta paginada.');
      if (!current.access[table]?.read)
        return { rows: [], next: null, revision: current.revision };
      const result = await rpc('clinic_query_page', {
        p_clinic: clinic,
        p_revision: current.revision,
        p_table: table,
        p_after: options.after || null,
        p_query: options.query || null,
        p_from: options.from || null,
        p_to: options.to || null,
        p_parent: options.parent || null,
        p_limit: Math.min(100, Math.max(1, Number(options.limit) || 50))
      });
      loaded(clinic);
      if (!result || result.revision !== current.revision || !Array.isArray(result.rows) ||
          (result.next !== null && typeof result.next !== 'string'))
        throw fail('INVALID_RESPONSE', 'Resposta de consulta paginada inválida.');
      return { rows: result.rows, next: result.next, revision: result.revision };
    });
  }
  async function searchPatients(query, options = {}) {
    return queryPage({ ...options, table: 'patients', query, limit: options.limit || 50 });
  }
  async function appointmentsForRange(from, to, options = {}) {
    return queryPage({ ...options, table: 'appointments', from, to, limit: options.limit || 100 });
  }
  async function salesForPeriod(from, to, options = {}) {
    return queryPage({ ...options, table: 'sales', from, to, limit: options.limit || 100 });
  }
  // O polling precisa apenas da revisão; o login e a recarga continuam
  // a obter a matriz completa de acesso de clinic_load_start.
  let revisionFallback = null;
  async function revisionStatus() {
    const c = cloud(), clinic = c.clinicId, user = c.session?.user?.id, epoch = fileListEpoch;
    const key = JSON.stringify([clinic, user, epoch]);
    const check = () => {
      if (epoch !== fileListEpoch || cloud().clinicId !== clinic || cloud().session?.user?.id !== user)
        throw fail('CLINIC_CHANGED', 'A clínica ou conta mudou durante a sincronização.');
    };
    let result;
    if (revisionFallback !== key) {
      try {
        result = await rpc('clinic_revision_status', { p_clinic: clinic });
      } catch (error) {
        check();
        // Compatibilidade de publicação: somente função ausente no cache da API.
        // Negação, sessão inválida, timeout e demais falhas não têm fallback.
        if (error?.code !== 'PGRST202') throw error;
        revisionFallback = key;
      }
    }
    if (revisionFallback === key && result === undefined) {
      result = await rpc('clinic_load_start', { p_clinic: clinic });
    }
    check();
    if (typeof result?.revision !== 'string' || !/^\d+$/.test(result.revision))
      throw fail('INVALID_RESPONSE', 'Revisão de sincronização inválida.');
    return { revision: result.revision };
  }
  function currentRevision() { return state?.revision || null; }
  function checkpoint() {
    const current = loaded(cloud().clinicId);
    return copy({ ...current, baseline: [...current.baseline], patients: [...current.patients],
      loadedPatientRoots: [...current.loadedPatientRoots] });
  }

  function restoreCheckpoint(value) {
    if (cloud().clinicId !== value.clinic) throw fail('CLINIC_CHANGED', 'A cópia pertence a outra clínica.');
    state = { ...copy(value), baseline: new Map(copy(value.baseline)), patients: new Map(value.patients),
      loadedPatientRoots: new Set(value.loadedPatientRoots) };
  }

  function reset() { state = null; fileListEpoch++; fileLists.clear(); fileDownloads.clear(); revisionFallback = null; }
  async function members() {
    const c = cloud(), clinic = c.clinicId;
    const result = await c.request('/rest/v1/rpc/clinic_members_list', { method: 'POST', body: { p_clinic: clinic } });
    if (cloud().clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou durante a leitura de membros.');
    return result;
  }
  async function pendingUsers() {
    const c = cloud(), clinic = c.clinicId;
    const result = await c.request('/rest/v1/rpc/clinic_pending_users', {
      method: 'POST', body: { p_clinic: clinic },
    });
    if (cloud().clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou durante a leitura de solicitações.');
    if (!Array.isArray(result)) throw fail('INVALID_RESPONSE', 'Lista de solicitações inválida.');
    return result;
  }
  async function decideUser(userId, approve) {
    if (typeof approve !== 'boolean') throw fail('INVALID_ACCESS_DECISION', 'Informe aprovar ou rejeitar.');
    const clinic = cloud().clinicId;
    return enqueue(async () => {
      const c = cloud();
      if (c.clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou antes da aprovação.');
      const result = await c.request('/rest/v1/rpc/clinic_decide_user', {
        method: 'POST', body: { p_clinic: clinic, p_user_id: userId, p_approve: approve },
      });
      state = null;
      if (cloud().clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou durante a aprovação.');
      return result;
    });
  }
  async function updateMember(userId, patch) {
    if (!object(patch) || Object.keys(patch).some(key => !['perms', 'active'].includes(key)))
      throw fail('INVALID_MEMBER_PATCH', 'Somente perms e active podem ser alterados.');
    const clinic = cloud().clinicId, captured = copy(patch);
    return enqueue(async () => {
      const c = cloud();
      if (c.clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou antes da alteração de membros.');
      const result = await c.request('/rest/v1/rpc/clinic_update_member', { method: 'POST', body: {
        p_clinic: clinic, p_user_id: userId, p_patch: captured
      } });
      // Membership changes affect the readable baseline. A new load is mandatory.
      state = null;
      if (cloud().clinicId !== clinic) throw fail('CLINIC_CHANGED', 'A clínica mudou durante a alteração de membros.');
      return result;
    });
  }
  global.OralCloudData = Object.freeze({ load, loadPatient, patientLoaded, save, prepareDefaults, members, updateMember, pendingUsers, decideUser,
    snapshot, files, file, changeFile, exportData, exportToWritable, restoreData, queryPage, searchPatients,
    appointmentsForRange, salesForPeriod, currentRevision, revisionStatus, checkpoint, restoreCheckpoint, reset });
})(window);
