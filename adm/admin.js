import { supabase } from './supabase.js';

const $ = (selector) => document.querySelector(selector);
const loginView = $('#loginView');
const appView = $('#appView');
const loginForm = $('#loginForm');
const loginMessage = $('#loginMessage');
const submitButton = $('#submitButton');
const buttonLabel = $('.button-label');
const passwordInput = $('#password');
let currentProfile = null;

function showLoginMessage(text, type = '') {
  loginMessage.textContent = text;
  loginMessage.className = `message ${type}`.trim();
}
function setLoading(value) {
  submitButton.disabled = value;
  buttonLabel.textContent = value ? 'Verificando...' : 'Entrar';
}
async function validateAdministrator(user) {
  const { data: profile, error } = await supabase
    .from('profiles').select('nome, role, ativo')
    .eq('user_id', user.id).maybeSingle();
  if (error) {
    console.error('Erro ao consultar perfil:', error);
    throw new Error(`Erro ao consultar perfil: ${error.message}`);
  }
  if (!profile || profile.role !== 'administrador' || profile.ativo !== true) {
    await supabase.auth.signOut();
    throw new Error('Esta conta não possui autorização para acessar o painel.');
  }
  return profile;
}
function openDashboard(profile) {
  currentProfile = profile;
  loginView.hidden = true;
  appView.hidden = false;
  $('#userName').textContent = profile.nome || 'Administrador';
  $('#todayLabel').textContent = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  }).format(new Date());
  loadOverview();
}
function openLogin(message = '') {
  appView.hidden = true;
  loginView.hidden = false;
  if (message) showLoginMessage(message, 'error');
}
async function loadOverview() {
  $('#dataMessage').textContent = 'Atualizando indicadores...';
  const results = await Promise.all([
    supabase.from('pacientes').select('id', { count: 'exact', head: true }),
    supabase.from('atendimentos').select('id', { count: 'exact', head: true }).eq('status', 'agendado'),
    supabase.from('atendimentos').select('id', { count: 'exact', head: true }).eq('status', 'realizado')
  ]);
  const failed = results.find(result => result.error);
  if (failed) {
    console.error('Erro ao carregar indicadores:', failed.error);
    $('#dataMessage').textContent = 'Não foi possível carregar os indicadores. Verifique as permissões das tabelas.';
    return;
  }
  $('#patientCount').textContent = results[0].count ?? 0;
  $('#scheduledCount').textContent = results[1].count ?? 0;
  $('#completedCount').textContent = results[2].count ?? 0;
  $('#dataMessage').textContent = 'Indicadores atualizados com os dados disponíveis no sistema.';
}
const pages = {
  overview: { title: 'Visão geral', description: 'Acompanhe os principais dados do instituto.' },
  patients: { title: 'Pacientes', description: 'Cadastro e consulta de pacientes.', symbol: '♙' },
  appointments: { title: 'Atendimentos', description: 'Organização dos atendimentos do instituto.', symbol: '▦' },
  records: { title: 'Prontuários', description: 'Registros e histórico dos pacientes.', symbol: '▤' },
  audit: { title: 'Auditoria', description: 'Histórico de ações realizadas no sistema.', symbol: '◷' }
};
function navigate(page) {
  const item = pages[page] || pages.overview;
  document.querySelectorAll('.nav-item[data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === page);
  });
  $('#breadcrumbTitle').textContent = item.title;
  $('#pageTitle').textContent = item.title;
  $('#pageDescription').textContent = item.description;
  $('#overviewPage').hidden = page !== 'overview';
  $('#placeholderPage').hidden = page === 'overview';
  if (page !== 'overview') {
    $('#placeholderTitle').textContent = item.title;
    $('#placeholderText').textContent = `A área de ${item.title.toLowerCase()} será implementada em uma próxima etapa.`;
    $('#placeholderSymbol').textContent = item.symbol;
  }
  document.body.classList.remove('mobile-menu-open');
}
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  showLoginMessage('');
  const email = $('#email').value.trim();
  const password = passwordInput.value;
  if (!email || !password) return showLoginMessage('Informe seu e-mail e sua senha.', 'error');
  setLoading(true);
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error('E-mail ou senha inválidos.');
    const profile = await validateAdministrator(data.user);
    openDashboard(profile);
  } catch (error) {
    showLoginMessage(error.message || 'Não foi possível entrar. Tente novamente.', 'error');
  } finally {
    setLoading(false);
  }
});
$('#togglePassword').addEventListener('click', () => {
  const showing = passwordInput.type === 'text';
  passwordInput.type = showing ? 'password' : 'text';
  $('#togglePassword').textContent = showing ? 'Mostrar' : 'Ocultar';
});
$('#collapseButton').addEventListener('click', () => {
  document.body.classList.toggle('sidebar-collapsed');
  const collapsed = document.body.classList.contains('sidebar-collapsed');
  $('#collapseButton').setAttribute('aria-label', collapsed ? 'Expandir menu' : 'Recolher menu');
  $('#collapseButton').title = collapsed ? 'Expandir menu' : 'Recolher menu';
});
$('#mobileMenuButton').addEventListener('click', () => document.body.classList.add('mobile-menu-open'));
$('#mobileShade').addEventListener('click', () => document.body.classList.remove('mobile-menu-open'));
document.querySelectorAll('.nav-item[data-page]').forEach(button => {
  button.addEventListener('click', () => navigate(button.dataset.page));
});
$('#logoutButton').addEventListener('click', async () => {
  await supabase.auth.signOut();
  currentProfile = null;
  openLogin('Você saiu do painel.');
});
supabase.auth.onAuthStateChange(async (event, session) => {
  if (event === 'SIGNED_OUT') {
    currentProfile = null;
    openLogin();
  }
});
const { data: sessionData } = await supabase.auth.getSession();
if (sessionData.session?.user) {
  try {
    const profile = await validateAdministrator(sessionData.session.user);
    openDashboard(profile);
  } catch (error) {
    console.error('Falha ao restaurar sessão:', error);
    openLogin(error.message || 'Sua sessão não possui autorização administrativa.');
  }
}
