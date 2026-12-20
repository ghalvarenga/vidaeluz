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
let currentUser = null;
let selectedPhoto = null;
let currentPhotoUrl = null;

function showLoginMessage(text, type = '') {
  loginMessage.textContent = text;
  loginMessage.className = `message ${type}`.trim();
}
function setLoading(value) {
  submitButton.disabled = value;
  buttonLabel.textContent = value ? 'Verificando...' : 'Entrar';
}
function showFormMessage(selector, text, type = '') {
  const element = $(selector);
  element.textContent = text;
  element.className = `form-message ${type}`.trim();
}
async function validateAdministrator(user) {
  const { data: profile, error } = await supabase
    .from('profiles').select('user_id, nome, telefone, foto_path, role, ativo')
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
function initials(name) {
  return (name || 'A').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'A';
}
async function refreshAvatar() {
  const image = $('#userAvatar');
  const fallback = $('#userAvatarFallback');
  const accountImage = $('#accountPhotoPreview');
  const accountFallback = $('#accountPhotoFallback');
  const initial = initials(currentProfile?.nome);
  fallback.textContent = initial;
  accountFallback.textContent = initial;
  image.hidden = true;
  fallback.hidden = false;
  accountImage.hidden = true;
  accountFallback.hidden = false;
  if (!currentProfile?.foto_path) return;
  const { data, error } = await supabase.storage.from('profiles-fotos')
    .createSignedUrl(currentProfile.foto_path, 3600);
  if (error || !data?.signedUrl) {
    console.warn('Não foi possível carregar a foto do perfil:', error);
    return;
  }
  currentPhotoUrl = data.signedUrl;
  image.src = data.signedUrl;
  image.hidden = false;
  fallback.hidden = true;
  accountImage.src = data.signedUrl;
  accountImage.hidden = false;
  accountFallback.hidden = true;
}
function openDashboard(profile, user) {
  currentProfile = profile;
  currentUser = user;
  loginView.hidden = true;
  appView.hidden = false;
  $('#userName').textContent = profile.nome || 'Administrador';
  $('#todayLabel').textContent = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  }).format(new Date());
  refreshAvatar();
  loadOverview();
}
function openLogin(message = '') {
  appView.hidden = true;
  loginView.hidden = false;
  $('#userDropdown').hidden = true;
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
function openModal(id) {
  $(id).hidden = false;
  $('#userDropdown').hidden = true;
  $('#userMenuButton').setAttribute('aria-expanded', 'false');
}
function closeModal(id) {
  $(id).hidden = true;
}
function openAccountModal() {
  const parts = (currentProfile?.nome || '').trim().split(/\s+/).filter(Boolean);
  $('#accountFirstName').value = parts.shift() || '';
  $('#accountLastName').value = parts.join(' ');
  $('#accountPhone').value = currentProfile?.telefone || '';
  $('#accountEmail').value = currentUser?.email || '';
  $('#profilePhoto').value = '';
  selectedPhoto = null;
  showFormMessage('#accountMessage', '');
  refreshAvatar();
  openModal('#accountModal');
}
function validateImage(file) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) throw new Error('Escolha uma imagem JPG, PNG ou WEBP.');
  if (file.size > 5 * 1024 * 1024) throw new Error('A foto deve ter no máximo 5 MB.');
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
    openDashboard(profile, data.user);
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
$('#userMenuButton').addEventListener('click', () => {
  const dropdown = $('#userDropdown');
  dropdown.hidden = !dropdown.hidden;
  $('#userMenuButton').setAttribute('aria-expanded', String(!dropdown.hidden));
});
document.addEventListener('click', event => {
  if (!event.target.closest('.user-area')) {
    $('#userDropdown').hidden = true;
    $('#userMenuButton').setAttribute('aria-expanded', 'false');
  }
});
$('#myAccountButton').addEventListener('click', openAccountModal);
$('#changePasswordButton').addEventListener('click', () => {
  $('#passwordForm').reset();
  showFormMessage('#passwordMessage', '');
  openModal('#passwordModal');
});
document.querySelectorAll('[data-close-modal]').forEach(button => {
  button.addEventListener('click', () => closeModal(`#${button.dataset.closeModal}`));
});
document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) closeModal(`#${backdrop.id}`);
  });
});
$('#profilePhoto').addEventListener('change', event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    validateImage(file);
    selectedPhoto = file;
    const preview = URL.createObjectURL(file);
    $('#accountPhotoPreview').src = preview;
    $('#accountPhotoPreview').hidden = false;
    $('#accountPhotoFallback').hidden = true;
  } catch (error) {
    selectedPhoto = null;
    event.target.value = '';
    showFormMessage('#accountMessage', error.message, 'error');
  }
});
$('#accountForm').addEventListener('submit', async event => {
  event.preventDefault();
  const firstName = $('#accountFirstName').value.trim();
  const lastName = $('#accountLastName').value.trim();
  const phone = $('#accountPhone').value.trim();
  if (!firstName || !lastName) return showFormMessage('#accountMessage', 'Informe nome e sobrenome.', 'error');
  const saveButton = $('#saveAccountButton');
  saveButton.disabled = true;
  saveButton.textContent = 'Salvando...';
  try {
    let photoPath = currentProfile.foto_path || null;
    if (selectedPhoto) {
      const extension = selectedPhoto.type === 'image/png' ? 'png' : selectedPhoto.type === 'image/webp' ? 'webp' : 'jpg';
      photoPath = `${currentUser.id}/avatar.${extension}`;
      const { error: uploadError } = await supabase.storage.from('profiles-fotos').upload(photoPath, selectedPhoto, {
        upsert: true, contentType: selectedPhoto.type, cacheControl: '3600'
      });
      if (uploadError) throw uploadError;
    }
    const fullName = `${firstName} ${lastName}`.trim();
    const { data, error } = await supabase.from('profiles').update({
      nome: fullName, telefone: phone || null, foto_path: photoPath
    }).eq('user_id', currentUser.id)
      .select('user_id, nome, telefone, foto_path, role, ativo').single();
    if (error) throw error;
    currentProfile = data;
    $('#userName').textContent = fullName;
    await refreshAvatar();
    closeModal('#accountModal');
  } catch (error) {
    console.error('Erro ao salvar conta:', error);
    showFormMessage('#accountMessage', error.message || 'Não foi possível salvar suas informações.', 'error');
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Salvar alterações';
  }
});
$('#passwordForm').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('#newPassword').value;
  const confirmation = $('#confirmPassword').value;
  if (password.length < 8) return showFormMessage('#passwordMessage', 'A senha deve ter pelo menos 8 caracteres.', 'error');
  if (password !== confirmation) return showFormMessage('#passwordMessage', 'As senhas informadas não são iguais.', 'error');
  const button = $('#savePasswordButton');
  button.disabled = true;
  button.textContent = 'Atualizando...';
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    $('#passwordForm').reset();
    showFormMessage('#passwordMessage', 'Senha alterada com sucesso.');
  } catch (error) {
    showFormMessage('#passwordMessage', error.message || 'Não foi possível alterar a senha.', 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Atualizar senha';
  }
});
async function logout() {
  await supabase.auth.signOut();
  currentProfile = null;
  currentUser = null;
  openLogin('Você saiu do painel.');
}
$('#logoutButton').addEventListener('click', logout);
$('#dropdownLogoutButton').addEventListener('click', logout);
supabase.auth.onAuthStateChange(async (event) => {
  if (event === 'SIGNED_OUT') {
    currentProfile = null;
    currentUser = null;
    openLogin();
  }
});
const { data: sessionData } = await supabase.auth.getSession();
if (sessionData.session?.user) {
  try {
    const profile = await validateAdministrator(sessionData.session.user);
    openDashboard(profile, sessionData.session.user);
  } catch (error) {
    console.error('Falha ao restaurar sessão:', error);
    openLogin(error.message || 'Sua sessão não possui autorização administrativa.');
  }
}
