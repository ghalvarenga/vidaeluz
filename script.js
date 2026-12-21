// Instituto Espírita Vida é Luz — interações do site

// Header ganha fundo ao rolar
const header = document.getElementById('header');
const aoRolar = () => header.classList.toggle('rolou', window.scrollY > 40);
window.addEventListener('scroll', aoRolar, { passive: true });
aoRolar();

// Menu mobile
const menuBtn = document.getElementById('menuBtn');
const nav = document.getElementById('nav');
menuBtn.addEventListener('click', () => {
  const aberto = nav.classList.toggle('aberto');
  menuBtn.setAttribute('aria-expanded', aberto);
});
nav.querySelectorAll('a').forEach(a =>
  a.addEventListener('click', () => nav.classList.remove('aberto'))
);

// Destaca no menu a seção visível
const secoes = document.querySelectorAll('section[id]');
const links = nav.querySelectorAll('a');
const observadorMenu = new IntersectionObserver(entradas => {
  entradas.forEach(e => {
    if (e.isIntersecting) {
      links.forEach(l => l.classList.toggle('ativo', l.getAttribute('href') === '#' + e.target.id));
    }
  });
}, { rootMargin: '-40% 0px -55% 0px' });
secoes.forEach(s => observadorMenu.observe(s));

// Animação de entrada dos blocos
const alvos = document.querySelectorAll('.card, .sobre-grid > *, .linha-h, .contato-grid > *');
alvos.forEach(el => el.classList.add('revelar'));
const observadorRevelar = new IntersectionObserver(entradas => {
  entradas.forEach(e => {
    if (e.isIntersecting) {
      e.target.classList.add('visivel');
      observadorRevelar.unobserve(e.target);
    }
  });
}, { threshold: 0.15 });
alvos.forEach(el => observadorRevelar.observe(el));

// // Formulário de contato (demonstração — conecte ao seu backend/e-mail)
// const form = document.getElementById('formContato');
// form.addEventListener('submit', ev => {
//   ev.preventDefault();
//   document.getElementById('formOk').hidden = false;
//   form.reset();
// });navigator.serviceWorker.register

// Ano atual no rodapé
document.getElementById('ano').textContent = new Date().getFullYear();
