function topo() {
	window.scrollTo(0, 0);
	const content = document.querySelector('.ov-content');
	if (content) content.scrollTop = 0;
}

// Guarda somente o contexto de navegação desta aba (nunca dados clínicos).
const OV_NAV_KEY = 'oralvalle:navigation:v1';
function ovSaveNavigation() {
  if (LOCKED || !ME) return;
  try {
    const state = { h: view.h, clinicId: window.OralCloud?.clinicId || null, userId: ME.id || null };
    sessionStorage.setItem(OV_NAV_KEY, JSON.stringify(state));
  } catch (_) {}
}
function ovRestoreNavigation() {
  // Agenda por padrão; links explícitos para Comunicação abrem a aba interna, sem restaurar paciente anterior.
  view.id = null;
  view.h = new URLSearchParams(location.search).get('tab') === 'chat' ? 'chat' : 'ag';
  q = '';
}
window.addEventListener('pagehide', ovSaveNavigation);
function render() {
	applyTheme();
	if (LOCKED) return;
	sanitizeView();
	if (!view.id && view.h==='hof' && window.NexoHof?.keepFrame()) return;
	// Não conservar o último nome quando sair da lista de pacientes.
	if (view.id || view.h !== 'pac') q = '';

	const sidebar = document.querySelector('.ov-sidebar');
	const content = document.querySelector('.ov-content');
	const patientTabs = content?.querySelector('[data-patient-tab-scroller]');
	const previousPatientTabs = patientTabs ? {key:patientTabs.dataset.patientKey,left:patientTabs.scrollLeft} : null;
	const sidebarScroll = sidebar ? sidebar.scrollTop : 0;
	const contentScroll = content ? content.scrollTop : 0;
	const pageScroll = window.scrollY;
	const odontogram = content?.querySelector('iframe[data-patient-id]');
	const odontogramHeight = odontogram?.style.height;
	const body = view.id
		? `<div class="ov-content-inner ov-patient-wrap">${patient()}</div>`
		: home();

	$('app').innerHTML = ovShell(body, view.id ? 'pac' : (view.h || 'pac'));
	initSig();
	initEvolSig();
	removerConfirmacaoAutomatica();
	fmtMoney(document);

	// A reconstrução da tela não deve perder a posição de leitura.
	const nextSidebar = document.querySelector('.ov-sidebar');
	const nextContent = document.querySelector('.ov-content');
	if (nextSidebar) nextSidebar.scrollTop = sidebarScroll;
	const nextOdontogram = nextContent?.querySelector('iframe[data-patient-id]');
	if (odontogramHeight && nextOdontogram?.dataset.patientId === odontogram.dataset.patientId) {
		nextOdontogram.style.setProperty('height', odontogramHeight, 'important');
	}
	if (nextContent) nextContent.scrollTop = contentScroll;
	if (window.scrollY !== pageScroll) window.scrollTo(0, pageScroll);
	applyRO();
	if (typeof nexoPatientTabsSync === 'function') nexoPatientTabsSync(previousPatientTabs);
	ovSaveNavigation();
}

window.NexoOpenCommunication = function(){
  if(LOCKED||!ME)return false;
  view.h='chat';view.id=null;render();topo();return true;
};

// O clique na notificação usa a navegação normal (incluindo permissões).
navigator.serviceWorker?.addEventListener('message',event=>{
  if(event.data?.type!=='nexodent:open-agenda')return;
  if(LOCKED||!ME){
    // Se precisar autenticar, a restauração abre a Agenda, sem dados clínicos no URL.
    try{const url=new URL(location.href);url.searchParams.set('tab','ag');history.replaceState(history.state,'',url)}catch(_){}
    return;
  }
  document.querySelector('[data-act="nav"][data-t="ag"]')?.click();
});

// Este arquivo é carregado por último: todas as telas e ações já estão disponíveis.
if (!window.OralCloud?.enabled) load();
authBoot();

avsTickStart();
setTimeout(avsCheck, 2500);
document.addEventListener('visibilitychange', () => {
	if (!document.hidden) avsCheck();
});
window.addEventListener('focus', avsCheck);

// A limpeza da navegação ocorre uma única vez em render();
// Não observar todo o prontuário: mutações frequentes podem bloquear a interface.

if (window.claude && claude.use) {
	claude.use('downloads').then((downloads) => {
		dl = downloads || null;
		if (dl && view.h === 'bk' && !view.id) render();
	}).catch(() => {});
}
// Navegação móvel: usa delegação para sobreviver aos renders da aplicação.
document.addEventListener('click', function(e) {
  const toggle=e.target.closest('.ov-mobile-menu');
  const nav=document.getElementById('oral-mobile-nav');
  if(toggle && nav){
    const opened=nav.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(opened));
    toggle.innerHTML=opened?'✕ <span>Fechar</span>':'☰ <span>Menu</span>';
    return;
  }
  if(nav && nav.classList.contains('is-open') && (e.target.closest('.ov-mobile-nav .ov-nav-btn') || !e.target.closest('.ov-mobile-nav'))){
    nav.classList.remove('is-open');
    const btn=document.querySelector('.ov-mobile-menu');
    if(btn){btn.setAttribute('aria-expanded','false');btn.innerHTML='☰ <span>Menu</span>';}
  }
});
