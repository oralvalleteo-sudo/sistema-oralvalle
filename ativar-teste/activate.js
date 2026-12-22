(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const message = text => { $('message').textContent = text; };
  const terms = window.NexoLegalAcceptance;
  $('account-terms').hidden = !terms?.active();
  let busy = false;

  async function run(action) {
    if (busy) return;
    busy = $('register').disabled = $('enter').disabled = true;
    $('continue').hidden = true;
    message('Verificando acesso…');
    try {
      await action();
    } catch (e) {
      message(e.message || 'Não foi possível concluir. Tente novamente.');
    } finally {
      $('senha').value = '';
      busy = $('register').disabled = $('enter').disabled = false;
    }
  }

  async function activate() {
    const result = await OralCloud.request('/rest/v1/rpc/nexodent_activate_approved_trial', {
      method: 'POST', body: {}
    });
    if (result?.ok !== true || !result.clinic_id) throw Error('Não foi possível confirmar a ativação.');
    message(result.already_activated
      ? 'Esta clínica já foi ativada. O prazo original continua valendo.'
      : 'Teste ativado! Seu teste gratuito de 7 dias começou agora.');
    $('continue').hidden = false;
  }

  $('register').onclick = () => run(async () => {
    const name = $('nome').value.trim();
    if (!name || !$('email').value.trim() || !$('email').checkValidity()) throw Error('Informe nome e e-mail válidos.');
    if ($('senha').value.length < 8) throw Error('A senha precisa ter pelo menos 8 caracteres.');
    if (!terms || !window.NexoLegalConfig?.accountTerms) throw Error('Não foi possível verificar os termos. Recarregue a página.');
    await OralCloud.signup(name, $('email').value.trim(), $('senha').value, terms.metadata($('accepted').checked));
    message('Cadastro enviado. Confirme seu e-mail e volte aqui para entrar e ativar o teste.');
  });
  $('enter').onclick = () => run(async () => {
    await OralCloud.login($('email').value.trim(), $('senha').value, false);
    await activate();
  });
  run(async () => {
    if (await OralCloud.restoreSession()) await activate();
    else message('');
  });
})();
