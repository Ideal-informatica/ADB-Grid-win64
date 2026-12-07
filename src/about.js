'use strict';
// Dados da aba Sobre (reutilizável em outros projetos): edite só ABOUT e CONTACTS.
const ABOUT = {
  brand: 'Ideal Informática',
  developer: 'Ismael Pereira',
  role: 'Desenvolvedor de programas, aplicativos e soluções tecnológicas.',
  intro: 'A Ideal Informática desenvolve soluções tecnológicas, programas e aplicativos com foco em inovação, qualidade, praticidade e tecnologia.',
};
// Canais oficiais (só estes; o dono autoriza cada novo). `id` escolhe o ícone em renderer/about.js.
const CONTACTS = [
  { id: 'telegram', label: 'Telegram', url: 'https://t.me/idealinformatica' },
  { id: 'github', label: 'GitHub', url: 'https://github.com/Ideal-informatica' },
  { id: 'telegram', label: 'Telegram Sources', url: 'https://t.me/IdealinformaticaSources' },
  { id: 'github', label: 'ADB Grid no GitHub', url: 'https://github.com/Ideal-informatica/ADB-Grid-win64' },
];

// Só abre links seguros no navegador/cliente padrão (nunca file:, javascript: etc.).
function safeUrl(u) {
  if (typeof u !== 'string') return null;
  const s = u.trim();
  if (!/^(https:\/\/|mailto:|tel:)/i.test(s) || /[\s<>"]/.test(s)) return null;
  return s;
}

function aboutData() {
  return { ...ABOUT, contacts: CONTACTS.filter((c) => safeUrl(c.url)) };
}

module.exports = { ABOUT, CONTACTS, safeUrl, aboutData };
