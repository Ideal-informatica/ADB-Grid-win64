'use strict';
// Aba Sobre: dados vêm de src/about.js (via IPC); links abrem fora do app por api.aboutOpen.
// Os SVG abaixo são constantes do código (nunca texto vindo do aparelho), por isso podem usar innerHTML.
const AB_ICONS = {
  telegram: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>',
  github: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>',
};
const AB_LOGO = '<svg class="ab-logo" viewBox="0 0 96 96" role="img" aria-label="Ideal Informática"><defs><linearGradient id="abg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2d7bff"/><stop offset="1" stop-color="#2ee59d"/></linearGradient></defs><rect x="22" y="22" width="52" height="52" rx="12" fill="#10141a" stroke="url(#abg)" stroke-width="3"/><g stroke="url(#abg)" stroke-width="3" stroke-linecap="round"><path d="M36 22V8M48 22V8M60 22V8M36 74v14M48 74v14M60 74v14M22 36H8M22 48H8M22 60H8M74 36h14M74 48h14M74 60h14"/></g><path d="M40 36h16M48 36v24M40 60h16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>';

function aboutLink(c) {
  const a = h('a', { class: 'ab-link', href: c.url, title: 'Abrir ' + c.label });
  a.setAttribute('aria-label', `${c.label}: ${c.url}`);
  const ico = h('span'); ico.innerHTML = AB_ICONS[c.id] || '';
  a.append(ico, h('span', {}, h('b', { textContent: c.label }), h('small', { textContent: c.url })));
  a.addEventListener('click', (ev) => { ev.preventDefault(); api.aboutOpen(c.url); });
  return a;
}

async function aboutActivate() {
  const d = await api.aboutInfo();
  const root = document.getElementById('abRoot');
  root.textContent = '';
  const logo = h('div'); logo.innerHTML = AB_LOGO;
  const hero = h('div', { class: 'ab-hero' }, logo,
    h('p', { class: 'ab-brand', textContent: d.brand }),
    h('h1', { class: 'ab-title', textContent: 'Sobre o Desenvolvedor' }),
    h('h2', { class: 'ab-name', textContent: d.developer }),
    h('p', { class: 'ab-role', textContent: d.role }),
    h('p', { class: 'ab-intro', textContent: d.intro }));
  const sec = h('div', { class: 'ab-sec' }, h('h2', { textContent: 'Entre em contato' }), h('div', { class: 'ab-links' }, ...d.contacts.map(aboutLink)));
  const foot = h('div', { class: 'ab-foot' },
    h('div', { textContent: `© ${new Date().getFullYear()} ${d.brand}. Todos os direitos reservados.` }),
    h('div', { textContent: `Desenvolvido por ${d.developer}.` }),
    h('div', { class: 'ab-ver', textContent: `${d.app} v${d.version} · Electron ${d.electron}` }));
  root.append(hero, sec, foot);
}
