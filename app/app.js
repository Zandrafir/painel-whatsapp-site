// Painel no celular: lê a nuvem da loja (Supabase) com o login de cada vendedor.
// Conversas são o espelho (só texto) que o PC com o WhatsApp Web envia; o que for escrito aqui
// entra numa fila e sai pelo PC da loja. Sem PC ligado, a mensagem espera (até 1 hora).
(function () {
  'use strict';
  const L = globalThis.PainelLib;
  const X = globalThis.PainelExtras;
  const SUPA = { url: 'https://bwxjvnuedrtrhpululnj.supabase.co', chave: 'sb_publishable_MTccfcQ8jwhThMPYCzgiLw_SKQYdpL7' };
  const API = localStorage.getItem('painelApiTeste') || SUPA.url; // só para testes automáticos
  const $ = (id) => document.getElementById(id);
  const el = (tag, at, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(at || {})) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v); }
    filhos.flat(Infinity).forEach((f) => f != null && f !== '' && f !== false && e.append(f));
    return e;
  };

  // ---------- sessão ----------
  let sessao = JSON.parse(localStorage.getItem('painelSessao') || 'null');
  const guardar = (s) => { sessao = s; if (s) localStorage.setItem('painelSessao', JSON.stringify(s)); else localStorage.removeItem('painelSessao'); };
  const comSessao = (s) => ({ access: s.access_token, refresh: s.refresh_token, expira: Date.now() + (Number(s.expires_in) || 3600) * 1000, user: s.user ? { id: s.user.id, email: s.user.email } : null });
  async function pedir(caminho, { metodo = 'GET', corpo, prefer, semToken } = {}) {
    const h = { apikey: SUPA.chave, 'Content-Type': 'application/json' };
    if (!semToken) { const t = await token(); if (t) h.Authorization = 'Bearer ' + t; }
    if (prefer) h.Prefer = prefer;
    const r = await fetch(API + caminho, { method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const txt = await r.text();
    let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { /* texto */ }
    if (r.status === 401 && !semToken) { guardar(null); telaLogin('Sua sessão expirou. Entre de novo.'); throw new Error('sessão expirada'); }
    if (!r.ok) throw new Error(traduzir(String((j && (j.msg || j.message || j.error_description || j.error)) || 'HTTP ' + r.status)));
    return j;
  }
  function traduzir(m) {
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Confirme o e-mail primeiro (veja a sua caixa de entrada).';
    if (/rate limit/i.test(m)) return 'Muitas tentativas. Espere alguns minutos.';
    if (/provider is not enabled/i.test(m)) return 'O login com Google ainda não foi ativado. Use e-mail e senha.';
    return m;
  }
  async function token() {
    if (!sessao) return null;
    if (Date.now() > sessao.expira - 60000) {
      const s = await pedir('/auth/v1/token?grant_type=refresh_token', { metodo: 'POST', corpo: { refresh_token: sessao.refresh }, semToken: true });
      guardar(Object.assign(comSessao(s), { user: sessao.user }));
    }
    return sessao.access;
  }

  // ---------- dados da loja ----------
  let loja = null, membros = [], cursor = 0;
  const regs = {}; // tipo:id -> dados
  let prefs = {};
  let aba = 'conversas', conversaAberta = null, filtroPed = 'aPagar', buscaConv = '', buscaPed = '';
  let conversas = [];
  const timers = [];

  async function carregarConta() {
    const c = await pedir('/rest/v1/rpc/minha_conta', { metodo: 'POST', corpo: {} });
    loja = c && c.loja && c.loja.ativa !== false ? c.loja : null;
    return c;
  }
  async function puxarRegistros() {
    for (let pag = 0; pag < 30; pag++) {
      const r = await pedir('/rest/v1/registros?select=tipo,id,dados,excluido,servidor_em&loja_id=eq.' + loja.id + '&servidor_em=gt.' + cursor + '&order=servidor_em.asc&limit=1000');
      for (const x of r) { const k = x.tipo + ':' + x.id; if (x.excluido) delete regs[k]; else regs[k] = x.dados; }
      if (r.length) cursor = r[r.length - 1].servidor_em;
      if (r.length < 1000) break;
    }
    prefs = (regs['config:preferencias'] || {}).valor || {};
    L.usarSegmento(prefs.segmento);
  }
  const lista = (tipo) => Object.entries(regs).filter(([k]) => k.startsWith(tipo + ':')).map(([, v]) => v);
  const lancs = () => lista('lancamento').filter((l) => !l.excluido);
  async function puxarConversas() { conversas = await pedir('/rest/v1/conversas?select=*&loja_id=eq.' + loja.id + '&order=t.desc&limit=300'); }
  async function puxarMembros() { membros = await pedir('/rest/v1/membros?select=user_id,nome,papel,email&loja_id=eq.' + loja.id); }

  // ---------- telas ----------
  function cabecalho(titulo, sub, voltar) {
    $('titulo').firstChild.textContent = titulo;
    $('sub').textContent = sub || '';
    $('voltar').hidden = !voltar;
    $('voltar').onclick = voltar || null;
    $('sair').hidden = !sessao || !!voltar; $('atualizar').hidden = !sessao || !!voltar;
  }
  function telaLogin(msg) {
    limparTimers();
    $('nav').hidden = true; $('rodape').replaceChildren();
    cabecalho('Painel no celular');
    const email = el('input', { type: 'email', id: 'email', autocomplete: 'username', inputmode: 'email' });
    const senha = el('input', { type: 'password', id: 'senha', autocomplete: 'current-password' });
    const erro = el('div', { class: 'erro', id: 'erroLogin' }, msg || '');
    const entrar = async () => {
      erro.textContent = 'Entrando…';
      try {
        const s = await pedir('/auth/v1/token?grant_type=password', { metodo: 'POST', corpo: { email: email.value.trim(), password: senha.value }, semToken: true });
        guardar(comSessao(s)); erro.textContent = ''; await iniciar();
      } catch (e) { erro.textContent = e.message; }
    };
    senha.addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
    $('tela').replaceChildren(el('div', { class: 'login' },
      el('img', { src: '../img/logo-192.png', alt: '' }), el('h2', null, 'Painel no celular'), el('p', null, 'Entre com a mesma conta da extensão.'),
      el('label', { for: 'email' }, 'E-mail'), email, el('label', { for: 'senha' }, 'Senha'), senha,
      el('button', { class: 'btn', id: 'entrar', onclick: entrar }, 'Entrar'),
      el('button', { class: 'btn sec', onclick: () => { location.href = API + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(location.origin + location.pathname); } }, 'Entrar com Google'),
      erro));
  }
  function limparTimers() { while (timers.length) clearInterval(timers.pop()); }

  function render() {
    limparTimers();
    $('nav').hidden = false;
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.aba === aba));
    $('rodape').replaceChildren();
    if (conversaAberta) return telaChat();
    cabecalho(loja.nome, { conversas: 'Conversas', numeros: 'Números', pedidos: 'Pedidos', agenda: 'Agenda' }[aba]);
    if (aba === 'conversas') telaConversas();
    if (aba === 'numeros') telaNumeros();
    if (aba === 'pedidos') telaPedidos();
    if (aba === 'agenda') telaAgenda();
  }

  const iniciais = (n) => (String(n || '?').replace(/[^A-Za-zÀ-ú ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('') || '#').toUpperCase();
  const hora = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  function quando(t) {
    const d = new Date(t * 1000), hoje = new Date(); const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
    if (d.toDateString() === hoje.toDateString()) return hora(t);
    if (d.toDateString() === ontem.toDateString()) return 'Ontem';
    return d.toLocaleDateString('pt-BR');
  }
  function infoCliente(chave) {
    const ct = regs['contato:' + chave] || null;
    const ls = lancs().filter((l) => l.chave === chave);
    const deve = ls.filter((l) => !l.pago && l.valor != null).reduce((a, l) => a + l.valor, 0);
    const etqs = ((ct && ct.etiquetas) || []).map((id) => (prefs.etiquetas || L.ETIQUETAS_PADRAO).find((e) => e.id === id)).filter(Boolean);
    return { ct, ls, deve, etqs, nome: (ct && ct.nomeSalvo) || null };
  }

  function telaConversas() {
    const busca = el('input', { class: 'busca', placeholder: '🔎 Buscar conversa', value: buscaConv, oninput: (e) => { buscaConv = e.target.value; desenhar(); } });
    const caixa = el('div', { class: 'lista' });
    function desenhar() {
      const q = buscaConv.trim().toLowerCase();
      const itens = conversas.filter((c) => !q || (infoCliente(c.chave).nome || c.nome || c.telefone || '').toLowerCase().includes(q) || (c.telefone || '').includes(q));
      caixa.replaceChildren(...(itens.length ? itens.map((c) => {
        const i = infoCliente(c.chave);
        return el('div', { class: 'linha', 'data-chave': c.chave, onclick: () => { conversaAberta = c; render(); } },
          el('div', { class: 'av' }, c.grupo ? '👥' : iniciais(i.nome || c.nome)),
          el('div', { class: 'meio' },
            el('div', { class: 'l1' }, el('b', null, i.nome || c.nome || '+' + c.telefone), el('small', null, c.t ? quando(c.t) : '')),
            el('div', { class: 'l2' }, el('span', { class: 'prev' }, (c.ultima_minha ? '✓ ' : '') + (c.ultima || '')),
              i.etqs.slice(0, 2).map((e) => el('span', { class: 'etq', style: 'background:' + e.cor }, e.nome)),
              i.deve > 0 ? el('span', { class: 'deve' }, 'deve ' + L.formatarValor(i.deve)) : '',
              c.nao_lidas > 0 ? el('span', { class: 'badge' }, String(c.nao_lidas)) : '')));
      }) : [el('div', { class: 'vazio' }, conversas.length ? 'Nada encontrado.' : 'Nenhuma conversa ainda. Elas aparecem aqui quando o PC da loja estiver com o WhatsApp Web aberto e a extensão ligada.')]));
    }
    desenhar();
    $('tela').replaceChildren(busca, caixa);
    timers.push(setInterval(async () => { try { await puxarConversas(); desenhar(); } catch (e) { /* tenta de novo */ } }, 20000));
  }

  async function telaChat() {
    const c = conversaAberta;
    const i = infoCliente(c.chave);
    cabecalho(i.nome || c.nome || '+' + c.telefone, c.grupo ? 'grupo' : (c.telefone ? '+' + c.telefone : ''), () => { conversaAberta = null; render(); });
    $('nav').hidden = true;
    const chat = el('div', { class: 'chat', id: 'chat' });
    const ficha = c.grupo ? null : el('div', { class: 'ficha' }, i.etqs.map((e) => el('span', { class: 'etq', style: 'background:' + e.cor }, e.nome)),
      i.ls.length ? el('span', null, i.ls.length + ' ' + (i.ls.length === 1 ? L.seg().item : L.seg().itens)) : '', i.deve > 0 ? el('span', { class: 'deve' }, 'deve ' + L.formatarValor(i.deve)) : '',
      i.ls[0] ? el('span', null, '· último: ', el('span', { class: 'placa' }, L.formatarPlaca(i.ls[0].placa)), ' ' + (L.STATUS[i.ls[0].status] || '')) : '');
    $('tela').replaceChildren(...[ficha, chat].filter(Boolean));
    let msgs = [], fila = [];
    async function puxar() {
      const [m, f] = await Promise.all([
        pedir('/rest/v1/mensagens?select=id,t,de_mim,tipo,texto&loja_id=eq.' + loja.id + '&chave=eq.' + encodeURIComponent(c.chave) + '&order=t.desc&limit=300'),
        pedir('/rest/v1/fila_envio?select=id,texto,estado,erro,criado_em,enviado_em,autor_nome&loja_id=eq.' + loja.id + '&chave=eq.' + encodeURIComponent(c.chave) + '&order=criado_em.desc&limit=20'),
      ]);
      msgs = m.sort((a, b) => a.t - b.t); fila = f.sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1));
    }
    function desenhar() {
      const fundo = $('tela').scrollHeight - $('tela').scrollTop - $('tela').clientHeight < 80;
      const filhos = [];
      let diaAnt = '';
      const rotMidia = { image: '📷 Foto', video: '🎥 Vídeo', audio: '🎵 Áudio', ptt: '🎤 Áudio', document: '📄 Documento', sticker: 'Figurinha', location: '📍 Localização', vcard: '👤 Contato' };
      for (const m of msgs) {
        const d = new Date(m.t * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
        if (d !== diaAnt) { filhos.push(el('div', { class: 'dia' }, d)); diaAnt = d; }
        const midia = m.tipo && m.tipo !== 'chat' ? el('i', null, (rotMidia[m.tipo] || '📎 Mídia') + (m.texto ? '\n' : '')) : '';
        filhos.push(el('div', { class: 'b' + (m.de_mim ? ' eu' : '') }, midia, m.texto || '', el('small', null, hora(m.t) + (m.de_mim ? ' ✓✓' : ''))));
      }
      // mensagens escritas aqui que ainda não apareceram no espelho
      const textosRecentes = new Set(msgs.filter((m) => m.de_mim).slice(-30).map((m) => m.texto));
      for (const f of fila) {
        if (f.estado === 'enviada' && textosRecentes.has(f.texto)) continue;
        if (f.estado === 'enviada' && Date.now() - Date.parse(f.enviado_em || f.criado_em) > 5 * 60000) continue;
        const est = { pendente: '⏳ aguardando o PC da loja', enviando: '⏳ enviando…', enviada: '✓ enviada', falhou: '✖ não saiu: ' + (f.erro || '') }[f.estado] || f.estado;
        filhos.push(el('div', { class: 'b eu', 'data-fila': f.id }, f.texto, el('small', { class: 'estado' }, est)));
      }
      if (!filhos.length) filhos.push(el('div', { class: 'vazio' }, 'Sem mensagens espelhadas desta conversa ainda.'));
      chat.replaceChildren(...filhos);
      if (fundo || !desenhar.feito) { $('tela').scrollTop = $('tela').scrollHeight; desenhar.feito = true; }
    }
    // caixa de mensagem
    const tx = el('textarea', { id: 'msg', rows: 1, placeholder: c.grupo ? 'Grupos: responda pelo WhatsApp' : 'Mensagem', disabled: c.grupo ? true : null, oninput: () => { tx.style.height = 'auto'; tx.style.height = Math.min(120, tx.scrollHeight) + 'px'; } });
    const enviar = async () => {
      const texto = tx.value.trim();
      if (!texto || c.grupo) return;
      tx.value = ''; tx.style.height = 'auto';
      try {
        const r = await pedir('/rest/v1/fila_envio', { metodo: 'POST', corpo: { loja_id: loja.id, chave: c.chave, texto, autor: sessao.user.id, autor_nome: (membros.find((m) => m.user_id === sessao.user.id) || {}).nome || sessao.user.email }, prefer: 'return=representation' });
        const novo = Array.isArray(r) ? r[0] : null;
        fila.push(novo || { id: 'tmp', texto, estado: 'pendente', criado_em: new Date().toISOString() });
        desenhar(); $('tela').scrollTop = $('tela').scrollHeight;
      } catch (e) { tx.value = texto; alertaChat('Não consegui enviar: ' + e.message); }
    };
    function alertaChat(t) { $('rodape').querySelector('.aviso-pc').textContent = t; }
    $('rodape').replaceChildren(el('div', { class: 'aviso-pc' }, c.grupo ? '' : 'Sai pelo PC da loja (precisa estar com o WhatsApp Web aberto).'),
      el('div', { class: 'rodape-chat' }, tx, el('button', { class: 'enviar', id: 'enviar', 'aria-label': 'Enviar', disabled: c.grupo ? true : null, onclick: enviar }, '➤')));
    tx.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); enviar(); } });
    try { await puxar(); } catch (e) { /* mostra vazio */ }
    desenhar();
    timers.push(setInterval(async () => { if (conversaAberta !== c) return; try { await puxar(); desenhar(); } catch (e) { /* tenta de novo */ } }, 5000));
  }

  function telaNumeros() {
    const ls = lancs();
    const n = L.numeros(ls);
    const rank = L.ranking(ls, membros);
    const max = Math.max(1, ...rank.map((r) => r.total));
    const card = (v, t) => el('div', { class: 'card' }, el('b', null, v), el('small', null, t));
    $('tela').replaceChildren(
      el('div', { class: 'cards' }, card(L.formatarValor(n.hoje.total), 'Hoje (' + n.hoje.qtd + ')'), card(L.formatarValor(n.mes.total), 'Este mês (' + n.mes.qtd + ')'),
        card(L.formatarValor(n.tudo.aReceber), 'A receber'), card(L.formatarValor(n.ticket), 'Ticket médio')),
      el('h3', null, 'Por etapa'), ...n.porStatus.map((s) => el('div', { class: 'item' }, el('div', { class: 't' }, el('span', null, s.nome), el('b', null, String(s.qtd))))),
      el('h3', null, 'Quem mais deve'), ...(n.devedores.length ? n.devedores.map((d) => el('div', { class: 'item' }, el('div', { class: 't' }, el('span', null, d.nome), el('b', null, L.formatarValor(d.deve))))) : [el('div', { class: 'vazio' }, 'Ninguém devendo. 🎉')]),
      el('h3', null, '🏆 Vendedores (30 dias)'), ...rank.map((r) => el('div', { class: 'item' }, el('div', { class: 't' }, el('span', null, r.nome), el('b', null, L.formatarValor(r.total))),
        el('div', { class: 'rank' }, el('div', { class: 'bar', style: 'width:' + Math.round((r.total / max) * 100) + '%' }), el('small', null, r.qtd + ' · recebido ' + L.formatarValor(r.recebido))))));
  }

  function telaPedidos() {
    const filtros = [['aPagar', 'A pagar'], ['producao', L.STATUS.producao], ['pronta', L.STATUS.pronta], ['todos', 'Todos']];
    const busca = el('input', { class: 'busca', placeholder: '🔎 ' + L.maiuscula(L.seg().item) + ' ou cliente', value: buscaPed, oninput: (e) => { buscaPed = e.target.value; desenhar(); } });
    const chips = el('div', { class: 'chips' });
    const caixa = el('div');
    function desenhar() {
      chips.replaceChildren(...filtros.map(([k, t]) => el('button', { class: 'chip' + (filtroPed === k ? ' on' : ''), onclick: () => { filtroPed = k; desenhar(); } }, t)));
      const q = buscaPed.trim().toLowerCase().replace(/[^a-z0-9à-ú ]/g, '');
      let ls = lancs().sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1));
      if (filtroPed === 'aPagar') ls = ls.filter((l) => !l.pago && l.valor != null);
      else if (filtroPed !== 'todos') ls = ls.filter((l) => l.status === filtroPed);
      if (q) ls = ls.filter((l) => String(l.placa || '').toLowerCase().includes(q.replace(/ /g, '')) || String(l.nomeConversa || '').toLowerCase().includes(q));
      caixa.replaceChildren(...(ls.length ? ls.slice(0, 200).map((l) => el('div', { class: 'item' },
        el('div', { class: 't' }, el('span', { class: 'placa' }, L.formatarPlaca(l.placa)), el('b', null, l.valor != null ? L.formatarValor(l.valor) : '—')),
        el('div', { class: 't' }, el('small', null, (l.nomeConversa || l.telefone || '—') + ' · ' + new Date(l.criadoEm).toLocaleDateString('pt-BR')),
          el('small', null, (L.STATUS[l.status] || l.status) + ' · ' + (l.pago ? '✓ pago' : 'a pagar'))))) : [el('div', { class: 'vazio' }, 'Nada aqui.')]));
    }
    desenhar();
    $('tela').replaceChildren(busca, chips, caixa);
  }

  function telaAgenda() {
    const itens = X.itensDaAgenda({ lembretes: lista('lembrete'), agendadas: lista('agendada'), compromissos: lista('compromisso') })
      .filter((x) => new Date(x.quando).getTime() > Date.now() - 864e5 && !(x.fonte === 'agendada' && x.feito));
    const porDia = X.porDia(itens);
    const icone = { evento: '📌', servico: '🛠', lembrete: '⏰', mensagem: '📅' };
    const dias = Object.keys(porDia).sort().slice(0, 30);
    $('tela').replaceChildren(...(dias.length ? dias.flatMap((k) => {
      const [a, m, d] = k.split('-').map(Number);
      return [el('h3', null, new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })),
        ...porDia[k].map((x) => el('div', { class: 'item' }, el('div', { class: 't' }, el('b', null, icone[x.tipo] + ' ' + new Date(x.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' ' + (x.fonte === 'compromisso' ? x.titulo : x.fonte === 'lembrete' ? 'Lembrete' : 'Mensagem agendada')),
          x.preco != null && x.preco !== '' ? el('span', null, L.formatarValor(Number(x.preco)) + (x.pago ? ' ✓' : '')) : ''),
          x.nome ? el('small', null, x.nome) : '', x.fonte !== 'compromisso' ? el('div', null, x.titulo) : x.notas ? el('div', null, x.notas) : '',
          x.fonte === 'compromisso' ? el('div', null, el('a', { href: X.linkGoogleAgenda(x), target: '_blank', rel: 'noopener' }, 'Adicionar ao Google Agenda')) : ''))];
    }) : [el('div', { class: 'vazio' }, 'Nada marcado para os próximos dias.')]));
  }

  // ---------- início ----------
  async function iniciar() {
    // volta do login com Google
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('access_token')) {
      guardar({ access: h.get('access_token'), refresh: h.get('refresh_token'), expira: Date.now() + (Number(h.get('expires_in')) || 3600) * 1000, user: null });
      history.replaceState(null, '', location.pathname);
      const u = await pedir('/auth/v1/user'); sessao.user = { id: u.id, email: u.email }; guardar(sessao);
    } else if (h.get('error')) { history.replaceState(null, '', location.pathname); return telaLogin(traduzir(h.get('error_description') || h.get('error'))); }
    if (!sessao) return telaLogin();
    $('tela').replaceChildren(el('div', { class: 'vazio' }, 'Carregando…'));
    try {
      await carregarConta();
      if (!loja) { cabecalho('Painel no celular'); $('sair').hidden = false; $('tela').replaceChildren(el('div', { class: 'vazio' }, 'Sua conta (' + sessao.user.email + ') ainda não está em nenhuma loja. Peça o código da loja ao dono e entre pela extensão no PC.')); return; }
      await Promise.all([puxarRegistros(), puxarConversas(), puxarMembros()]);
      render();
      setInterval(async () => { if (!sessao || !loja) return; try { await puxarRegistros(); if (!conversaAberta && aba !== 'conversas') render(); } catch (e) { /* tenta de novo */ } }, 60000);
    } catch (e) { if (sessao) $('tela').replaceChildren(el('div', { class: 'vazio' }, 'Não consegui carregar: ' + e.message)); }
  }
  document.querySelectorAll('#nav button').forEach((b) => b.addEventListener('click', () => { aba = b.dataset.aba; conversaAberta = null; render(); $('tela').scrollTop = 0; }));
  $('sair').addEventListener('click', async () => { try { await pedir('/auth/v1/logout', { metodo: 'POST' }); } catch (e) { /* já saiu */ } guardar(null); loja = null; telaLogin(); });
  $('atualizar').addEventListener('click', async () => { try { await Promise.all([puxarRegistros(), puxarConversas()]); render(); } catch (e) { /* sem rede */ } });
  iniciar();
})();
