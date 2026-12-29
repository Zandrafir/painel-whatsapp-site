// PlacarCRM no celular: lê a nuvem da loja (Supabase) com o login de cada vendedor.
// Conversas são o espelho (só texto) que o PC com o WhatsApp Web envia; o que for escrito aqui
// entra numa fila e sai pelo PC da loja. Sem PC ligado, a mensagem espera (até 1 hora).
(function () {
  'use strict';
  const L = globalThis.PainelLib;
  const X = globalThis.PainelExtras;
  const SUPA = { url: 'https://bwxjvnuedrtrhpululnj.supabase.co', chave: 'sb_publishable_MTccfcQ8jwhThMPYCzgiLw_SKQYdpL7' };
  const API = localStorage.getItem('painelApiTeste') || SUPA.url; // só para testes automáticos
  const U = globalThis.PainelUI, el = U.h;
  const $ = (id) => document.getElementById(id);
  const mod = (id) => L.temModulo(id);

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
    if (r.status === 401 && !semToken) { acabou(); throw new Error('sessão expirada'); }
    if (!r.ok) throw Object.assign(new Error(traduzir(String((j && (j.msg || j.message || j.error_description || j.error)) || (j && j.erro) || 'HTTP ' + r.status))), { status: r.status });
    return j;
  }
  function traduzir(m) {
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Confirme o e-mail primeiro (veja a sua caixa de entrada).';
    if (/rate limit/i.test(m)) return 'Muitas tentativas. Espere alguns minutos.';
    if (/provider is not enabled/i.test(m)) return 'O login com Google ainda não foi ativado. Use e-mail e senha.';
    return m;
  }
  // o acesso terminou (removido ou vencido): limpa tudo e volta para a tela de entrar, nunca deixa a tela parada
  function acabou() { guardar(null); loja = null; conversaAberta = null; for (const k of Object.keys(regs)) delete regs[k]; cursor = 0; conversas = []; telaLogin('Seu acesso terminou. Entre de novo.'); }
  let renovando = null;
  async function token() {
    if (!sessao) return null;
    if (Date.now() <= sessao.expira - 60000) return sessao.access;
    if (!renovando) renovando = (async () => {
      const antes = sessao;
      try {
        const s = await pedir('/auth/v1/token?grant_type=refresh_token', { metodo: 'POST', corpo: { refresh_token: antes.refresh }, semToken: true });
        if (sessao === antes) guardar(Object.assign(comSessao(s), { user: antes.user }));
        return s.access_token;
      } catch (e) {
        // outra aba do navegador já renovou? usa a dela
        const g = JSON.parse(localStorage.getItem('painelSessao') || 'null');
        if (g && g.refresh !== antes.refresh) { sessao = g; return g.access; }
        if ([400, 401, 403, 404].includes(e.status)) acabou();
        throw e;
      }
    })().finally(() => { renovando = null; });
    return renovando;
  }

  // ---------- dados da loja ----------
  let loja = null, membros = [], cursor = 0;
  const regs = {}; // tipo:id -> dados
  let prefs = {};
  let aba = 'conversas', conversaAberta = null, buscaConv = '', buscaPed = '', filtroPl = '', fichaAberta = false;
  let conversas = [];
  const timers = [];

  async function carregarConta() {
    const c = await pedir('/rest/v1/rpc/minha_conta', { metodo: 'POST', corpo: {} });
    loja = c && c.loja && c.loja.ativa !== false ? c.loja : null; L.usarLoja(loja);
    return c;
  }
  async function puxarRegistros() {
    for (let pag = 0; pag < 30; pag++) {
      const r = await pedir('/rest/v1/registros?select=tipo,id,dados,excluido,servidor_em&loja_id=eq.' + loja.id + '&servidor_em=gt.' + cursor + '&order=servidor_em.asc&limit=1000');
      for (const x of r) { const k = x.tipo + ':' + x.id; if (x.excluido) delete regs[k]; else regs[k] = x.tipo === 'contato' ? Object.assign({ chave: x.id }, x.dados) : x.dados; }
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
  const ABAS = () => [['conversas', 'Conversas', 'chat'], ['placas', L.maiuscula(L.seg().itens), 'placa'], mod('relatorios') && ['numeros', 'Números', 'grafico'], mod('agenda') && ['agenda', 'Agenda', 'agenda']].filter(Boolean);
  function cabecalho(titulo, voltar) {
    $('topo').hidden = false;
    $('topo').replaceChildren(...[voltar && el('button', { class: 'ico', id: 'voltar', 'aria-label': 'Voltar', onclick: voltar }, U.icone('volta', 22)), el('h1', { class: voltar ? 'menor' : '' }, titulo),
      !voltar && el('button', { class: 'ico', id: 'conta', 'aria-label': 'Conta', onclick: telaConta }, U.icone('pessoa', 22))].filter(Boolean));
  }
  function menuBaixo(mostra) {
    $('nav').hidden = !mostra;
    if (mostra) $('nav').replaceChildren(...ABAS().map(([k, t, i]) => el('button', { 'data-aba': k, class: aba === k ? 'on' : '', 'aria-current': aba === k ? 'page' : null, onclick: () => { aba = k; conversaAberta = null; render(); $('tela').scrollTop = 0; } }, U.icone(i, 22), t)));
  }
  function telaConta() {
    limparTimers(); cabecalho('Conta', () => render()); menuBaixo(false);
    const eu = membros.find((m) => m.user_id === sessao.user.id) || {};
    $('tela').replaceChildren(el('div', { class: 'pagina' }, el('div', null, el('b', { class: 'grande' }, eu.nome || 'Você'), el('p', { class: 'cinza' }, loja ? 'Loja ' + loja.nome : '')),
      el('button', { class: 'b2 largo', id: 'atualizar', onclick: async (e) => { const b = e.currentTarget; b.textContent = 'Atualizando…'; try { await Promise.all([puxarRegistros(), puxarConversas()]); render(); } catch (x) { b.textContent = 'Sem internet. Tentar de novo'; } } }, 'Atualizar agora'),
      el('button', { class: 'b2 largo', id: 'sair', onclick: sair }, 'Sair deste celular')));
  }
  async function sair() {
    try { await pedir('/auth/v1/logout?scope=local', { metodo: 'POST' }); } catch (e) { /* já saiu */ }
    guardar(null); loja = null; conversaAberta = null; conversas = []; cursor = 0; for (const k of Object.keys(regs)) delete regs[k]; telaLogin();
  }
  function telaLogin(msg, dono) {
    limparTimers(); menuBaixo(false); $('rodape').replaceChildren(); $('topo').hidden = true;
    const campo = (rot, at) => { const i = el('input', Object.assign({ class: 'in' }, at)); return [i, el('label', { class: 'campo', for: at.id }, rot, i)]; };
    const erro = el('p', { class: 'erro', id: 'erroLogin', role: 'status' }, msg || '');
    const tentar = (f) => async (e) => { e.preventDefault(); erro.textContent = 'Entrando…'; try { guardar(comSessao(await f())); erro.textContent = ''; await iniciar(); } catch (x) { erro.textContent = x.message === 'Failed to fetch' ? 'Sem internet. Tente de novo.' : x.message; } };
    let corpo;
    if (dono) {
      const [email, c1] = campo('E-mail', { type: 'email', id: 'email', autocomplete: 'username', inputmode: 'email' }), [senha, c2] = campo('Senha', { type: 'password', id: 'senha', autocomplete: 'current-password' });
      corpo = el('form', { onsubmit: tentar(() => pedir('/auth/v1/token?grant_type=password', { metodo: 'POST', corpo: { email: email.value.trim(), password: senha.value }, semToken: true })) }, el('h1', null, 'Entrar como dono'),
        el('button', { class: 'b2', type: 'button', onclick: () => { location.href = API + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(location.origin + location.pathname); } }, 'Entrar com Google'), c1, c2, el('button', { class: 'b1', id: 'entrar', type: 'submit' }, 'Entrar'), erro,
        el('button', { class: 'txt-b', type: 'button', onclick: () => telaLogin() }, 'Voltar para nome e código'));
    } else {
      const [nome, c1] = campo('Seu nome', { id: 'nome', autocomplete: 'name', maxlength: 60 }), [cod, c2] = campo('Código da loja', { id: 'codigo', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 16, placeholder: 'Peça ao dono da loja' });
      corpo = el('form', { onsubmit: tentar(async () => {
        if (nome.value.trim().length < 2 || !cod.value.trim()) throw new Error('Preencha o seu nome e o código da loja.');
        return pedir('/functions/v1/entrar-equipe', { metodo: 'POST', corpo: { nome: nome.value.trim(), codigo: cod.value, aparelho: L.nomeAparelho(navigator.userAgent, true) }, semToken: true });
      }) }, el('h1', null, 'Entrar na loja'), c1, c2, el('button', { class: 'b1', id: 'entrar', type: 'submit' }, 'Entrar'), erro,
        el('p', { class: 'cinza' }, 'Só na primeira vez em cada aparelho. É o dono da loja? ', el('button', { class: 'txt-b', id: 'souDono', type: 'button', onclick: () => telaLogin('', true) }, 'Entre com Google ou e-mail')));
    }
    $('tela').replaceChildren(el('div', { class: 'login' }, el('div', { class: 'login-topo' }, U.marca(34)), corpo));
  }
  function limparTimers() { while (timers.length) clearInterval(timers.pop()); }

  function render() {
    limparTimers();
    $('rodape').replaceChildren();
    if (conversaAberta) return telaChat();
    if (!ABAS().some(([k]) => k === aba)) aba = 'conversas';
    menuBaixo(true); cabecalho(ABAS().find(([k]) => k === aba)[1]);
    ({ conversas: telaConversas, placas: telaPlacas, numeros: telaNumeros, agenda: telaAgenda })[aba]();
  }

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
    const etqs = mod('placasweb') ? [] : ((ct && ct.etiquetas) || []).map((id) => (prefs.etiquetas || L.ETIQUETAS_PADRAO).find((e) => e.id === id)).filter(Boolean);
    const itens = L.placasDoCliente(ls, ct);
    return { ct, ls, deve, etqs, itens, p: L.placaPrincipal(itens), nome: (ct && ct.nomeSalvo) || null };
  }

  const texto = (st) => L.STATUS[st] || 'Documento lido';
  function telaConversas() {
    const busca = el('input', { class: 'busca', placeholder: 'Buscar ' + L.seg().item + ' ou cliente', 'aria-label': 'Buscar', type: 'search', value: buscaConv, oninput: (e) => { buscaConv = e.target.value; desenhar(); } });
    const caixa = el('div');
    function desenhar() {
      const q = buscaConv.trim().toLowerCase();
      const itens = conversas.filter((c) => { if (!q) return true; const i = infoCliente(c.chave); return (i.nome || c.nome || '').toLowerCase().includes(q) || (c.telefone || '').includes(q) || i.itens.some((x) => String(x.placa).toLowerCase().includes(q.replace(/[^a-z0-9]/g, '') || q)); });
      caixa.replaceChildren(...(itens.length ? itens.map((c) => {
        const i = infoCliente(c.chave);
        return el('button', { class: 'linha', 'data-chave': c.chave, onclick: () => { conversaAberta = c; fichaAberta = false; render(); } },
          el('span', { class: 'av' }, U.iniciais(i.nome || c.nome)),
          el('span', { class: 'meio' },
            el('span', { class: 'l1' }, el('span', { class: 'nm' }, i.nome || c.nome || '+' + c.telefone), el('span', { class: 'tm' }, c.t ? quando(c.t) : '')),
            el('span', { class: 'l2' }, i.p && !c.grupo ? [U.placa(i.p.placa, 16), el('span', { class: 'sit ' + (i.p.status || 'lida') }, texto(i.p.status)), el('span', { class: 'espaco' })] : el('span', { class: 'prev' }, (c.ultima_minha ? 'Você: ' : '') + (c.ultima || '')),
              i.etqs.slice(0, 2).map((e) => el('span', { class: 'mini-etq', style: 'background:' + e.cor }, e.nome)),
              c.nao_lidas > 0 ? el('span', { class: 'badge-n' }, String(c.nao_lidas)) : '')));
      }) : [el('div', { class: 'vazio' }, conversas.length ? 'Nada encontrado.' : 'Nenhuma conversa ainda. Elas aparecem aqui quando o computador da loja estiver com o WhatsApp Web aberto.')]));
    }
    desenhar();
    $('tela').replaceChildren(el('div', { class: 'cx-b' }, busca), caixa);
    timers.push(setInterval(async () => { try { await puxarConversas(); desenhar(); } catch (e) { /* tenta de novo */ } }, 20000));
  }

  function blocoPlaca(x) {
    const f = x.ficha || {}, campo = (r, v) => v && el('div', { class: 'fc-linha' }, el('span', { class: 'fc-rot' }, r), el('span', { class: 'val' }, v),
      el('button', { class: 'ico', 'aria-label': 'Copiar ' + r, onclick: (e) => { const b = e.currentTarget; navigator.clipboard.writeText(r === 'CPF/CNPJ' ? v.replace(/\D/g, '') : v).then(() => { b.replaceChildren(U.icone('check', 18)); setTimeout(() => b.replaceChildren(U.icone('copiar', 18)), 1200); }); } }, U.icone('copiar', 18)));
    return el('div', { class: 'bloco-pl' }, el('div', { class: 'bp-t' }, U.placa(x.placa, 20), el('span', { class: 'cinza' }, 'Chegou ' + U.quando(x.chegou).toLowerCase()), el('span', { class: 'espaco' }), el('span', { class: 'sit ' + (x.status || 'lida') }, texto(x.status))),
      x.lanc && x.lanc.valor != null ? el('div', { class: 'cinza' }, L.formatarValor(x.lanc.valor) + (x.lanc.pago ? ', pago' : ', a pagar')) : '',
      campo('Nome', f.nome), campo('CPF/CNPJ', f.doc), campo('Renavam', f.renavam), campo('Chassi', f.chassi));
  }

  async function telaChat() {
    const c = conversaAberta;
    const i = infoCliente(c.chave);
    cabecalho(i.nome || c.nome || '+' + c.telefone, () => { conversaAberta = null; render(); });
    menuBaixo(false);
    const chat = el('div', { class: 'chat', id: 'chat' });
    const temFicha = !c.grupo && (i.itens.length || (i.ct && i.ct.notas));
    const faixa = el('div', { class: 'ficha' }), painel = el('div', { class: 'ficha-aberta', id: 'ficha' });
    const desenharFicha = () => {
      faixa.replaceChildren(...[i.p ? U.placa(i.p.placa, 24) : el('span', { class: 'cinza' }, 'Sem ' + L.seg().item), i.p && el('span', { class: 'sit ' + (i.p.status || 'lida') }, texto(i.p.status)), el('span', { class: 'espaco' }),
        el('button', { class: 'txt-b', id: 'verFicha', 'aria-expanded': String(fichaAberta), onclick: () => { fichaAberta = !fichaAberta; desenharFicha(); } }, fichaAberta ? 'Fechar ficha' : 'Ver ficha')].filter(Boolean));
      painel.hidden = !fichaAberta;
      if (fichaAberta) painel.replaceChildren(...i.itens.slice(0, 20).map(blocoPlaca), i.ct && i.ct.notas ? el('div', { class: 'bloco-pl' }, el('b', null, 'Anotações'), el('p', { class: 'nota' }, i.ct.notas)) : '');
    };
    if (temFicha) desenharFicha();
    $('tela').replaceChildren(...[temFicha && el('div', { class: 'gruda' }, faixa, painel), chat].filter(Boolean));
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
      const rotMidia = { image: 'Foto', video: 'Vídeo', audio: 'Áudio', ptt: 'Áudio', document: 'Documento', sticker: 'Figurinha', location: 'Localização', vcard: 'Contato' };
      for (const m of msgs) {
        const d = new Date(m.t * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
        if (d !== diaAnt) { filhos.push(el('div', { class: 'dia' }, d)); diaAnt = d; }
        const midia = m.tipo && m.tipo !== 'chat' ? el('i', null, (rotMidia[m.tipo] || 'Mídia') + (m.texto ? '\n' : '')) : '';
        filhos.push(el('div', { class: 'b' + (m.de_mim ? ' meu' : '') }, midia, m.texto || '', el('small', null, hora(m.t))));
      }
      // mensagens escritas aqui que ainda não apareceram no espelho
      const textosRecentes = new Set(msgs.filter((m) => m.de_mim).slice(-30).map((m) => m.texto));
      for (const f of fila) {
        if (f.estado === 'enviada' && textosRecentes.has(f.texto)) continue;
        if (f.estado === 'enviada' && Date.now() - Date.parse(f.enviado_em || f.criado_em) > 5 * 60000) continue;
        const est = { pendente: 'aguardando o computador da loja', enviando: 'enviando…', enviada: 'enviada', falhou: 'não saiu: ' + (f.erro || '') }[f.estado] || f.estado;
        filhos.push(el('div', { class: 'b meu', 'data-fila': f.id }, f.texto, el('small', { class: 'estado' }, est)));
      }
      if (!filhos.length) filhos.push(el('div', { class: 'vazio' }, 'Ainda não há mensagens desta conversa aqui.'));
      chat.replaceChildren(...filhos);
      if (fundo || !desenhar.feito) { $('tela').scrollTop = $('tela').scrollHeight; desenhar.feito = true; }
    }
    // caixa de mensagem
    const tx = el('textarea', { id: 'msg', 'aria-label': 'Mensagem', rows: 1, placeholder: c.grupo ? 'Grupos: responda pelo WhatsApp' : 'Mensagem', disabled: c.grupo ? true : null, oninput: () => { tx.style.height = 'auto'; tx.style.height = Math.min(120, tx.scrollHeight) + 'px'; } });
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
    $('rodape').replaceChildren(el('div', { class: 'aviso-pc' }, c.grupo ? '' : 'Sai pelo computador da loja'),
      el('div', { class: 'rodape-chat' }, tx, el('button', { class: 'enviar', id: 'enviar', 'aria-label': 'Enviar', disabled: c.grupo ? true : null, onclick: enviar }, U.icone('envia', 20))));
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
      el('h3', null, 'Quem mais deve'), ...(n.devedores.length ? n.devedores.map((d) => el('div', { class: 'item' }, el('div', { class: 't' }, el('span', null, d.nome), el('b', null, L.formatarValor(d.deve))))) : [el('div', { class: 'vazio' }, 'Ninguém devendo.')]),
      el('h3', null, 'Vendedores (30 dias)'), ...rank.map((r) => el('div', { class: 'item' }, el('div', { class: 't' }, el('span', null, r.nome), el('b', null, L.formatarValor(r.total))),
        el('div', { class: 'rank' }, el('div', { class: 'bar', style: 'width:' + Math.round((r.total / max) * 100) + '%' }), el('small', null, r.qtd + ' · recebido ' + L.formatarValor(r.recebido))))));
  }

  // placas por situação: prontas primeiro
  function telaPlacas() {
    const s = L.seg(), busca = el('input', { class: 'busca', type: 'search', placeholder: 'Buscar ' + s.item + ' ou cliente', 'aria-label': 'Buscar', value: buscaPed, oninput: (e) => { buscaPed = e.target.value; desenhar(); } }), caixa = el('div');
    const GRUPOS = [['pronta', s.placa ? 'Prontas para retirar' : L.STATUS.pronta], ['producao', L.STATUS.producao], ['', 'Documento lido'], ['entregue', s.placa ? 'Entregues' : L.STATUS.entregue]];
    function linhas() {
      const ls = lancs(), usados = new Set(), r = [];
      for (const ct of lista('contato')) {
        const seus = L.daConversa(ls, { chave: ct.chave, telefone: ct.telefone, nome: ct.nome }).filter((l) => !usados.has(l.id)); seus.forEach((l) => usados.add(l.id));
        for (const x of L.placasDoCliente(seus, ct)) r.push(Object.assign({}, x, { chave: ct.chave, cliente: ct.nomeSalvo || ct.nome || ct.telefone || (x.ficha && x.ficha.cliente) || 'Cliente' }));
      }
      for (const l of ls) if (!usados.has(l.id)) for (const x of L.placasDoCliente([l], null)) r.push(Object.assign({}, x, { chave: l.chave || '', cliente: l.nomeConversa || l.telefone || 'Cliente' }));
      return r.sort((a, b) => b.t - a.t);
    }
    function desenhar() {
      const q = buscaPed.trim().toLowerCase(), qp = q.replace(/[^a-z0-9]/g, '');
      const todas = linhas().filter((x) => !q || (qp && L.soPlaca(x.placa).toLowerCase().includes(qp)) || x.cliente.toLowerCase().includes(q));
      const max = q || filtroPl ? 300 : 30;
      caixa.replaceChildren(...(todas.length ? GRUPOS.flatMap(([k, t]) => {
        const g = todas.filter((x) => x.status === k); if (!g.length) return [];
        return [el('h2', { class: 'grupo' }, t + ', ' + g.length), ...g.slice(0, max).map((x) => { const cv = conversas.find((c) => c.chave === x.chave), hora = x.status === 'pronta' && x.prontaEm ? 'Pronta ' + U.quando(x.prontaEm).toLowerCase() : x.status === 'entregue' && x.entregueEm ? 'Entregue ' + U.quando(x.entregueEm).toLowerCase() : 'Chegou ' + U.quando(x.chegou).toLowerCase();
          return el(cv ? 'button' : 'div', { class: 'linha pls', onclick: cv ? () => { conversaAberta = cv; fichaAberta = false; render(); } : null }, U.placa(x.placa, 21), el('span', { class: 'meio' }, el('span', { class: 'nm' }, x.cliente), el('span', { class: 'cinza' }, hora + (!mod('placasweb') && x.lanc && x.lanc.valor != null ? ', ' + L.formatarValor(x.lanc.valor) + (x.lanc.pago ? ' pago' : ' a pagar') : '')))); }),
          g.length > max ? el('div', { class: 'mais-linhas' }, el('button', { class: 'txt-b', onclick: () => { filtroPl = 'tudo'; desenhar(); } }, 'Mostrar todas')) : ''];
      }) : [el('div', { class: 'vazio' }, q ? 'Nada encontrado.' : 'Nada por aqui ainda.')]));
    }
    desenhar(); $('tela').replaceChildren(el('div', { class: 'cx-b' }, busca), caixa);
  }

  function telaAgenda() {
    const itens = X.itensDaAgenda({ lembretes: lista('lembrete'), agendadas: lista('agendada'), compromissos: lista('compromisso') })
      .filter((x) => new Date(x.quando).getTime() > Date.now() - 864e5 && !(x.fonte === 'agendada' && x.feito));
    const porDia = X.porDia(itens);
    const dias = Object.keys(porDia).sort().slice(0, 30);
    $('tela').replaceChildren(...(dias.length ? dias.flatMap((k) => {
      const [a, m, d] = k.split('-').map(Number);
      return [el('h3', null, new Date(a, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })),
        ...porDia[k].map((x) => el('div', { class: 'item' }, el('div', { class: 't' }, el('b', null, new Date(x.quando).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' ' + (x.fonte === 'compromisso' ? x.titulo : x.fonte === 'lembrete' ? 'Lembrete' : 'Mensagem agendada')),
          x.preco != null && x.preco !== '' ? el('span', null, L.formatarValor(Number(x.preco)) + (x.pago ? ', pago' : '')) : ''),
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
    limparTimers(); menuBaixo(false); $('topo').hidden = true;
    $('tela').replaceChildren(el('div', { class: 'vazio' }, 'Carregando…'));
    try {
      const conta = await carregarConta();
      if (!loja) {
        const l = conta && conta.loja;
        $('tela').replaceChildren(el('div', { class: 'pagina' }, el('h1', null, l ? 'Loja sem acesso agora' : 'Você ainda não está em uma loja'), el('p', { class: 'cinza' }, l ? 'A loja ' + l.nome + ' está bloqueada ou o período de uso terminou. Fale com o suporte.' : 'Saia e entre de novo com o seu nome e o código da loja.'), el('button', { class: 'b1 largo', id: 'sair', onclick: sair }, 'Sair e entrar com o código')));
        return;
      }
      await Promise.all([puxarRegistros(), puxarConversas(), puxarMembros()]);
      pedir('/rest/v1/rpc/marcar_visto', { metodo: 'POST', corpo: { p_loja: loja.id, p_aparelho: L.nomeAparelho(navigator.userAgent, true) } }).catch(() => {});
      render();
    } catch (e) {
      if (sessao) $('tela').replaceChildren(el('div', { class: 'pagina' }, el('h1', null, 'Não consegui carregar'), el('p', { class: 'cinza' }, e.message === 'Failed to fetch' ? 'Parece que o celular está sem internet.' : e.message), el('button', { class: 'b1 largo', onclick: iniciar }, 'Tentar de novo'), el('button', { class: 'b2 largo', id: 'sair', onclick: sair }, 'Sair')));
    }
  }
  setInterval(async () => { if (!sessao || !loja) return; try { await puxarRegistros(); if (!conversaAberta && aba !== 'conversas' && $('conta') && !(document.activeElement && document.activeElement.classList.contains('busca'))) render(); } catch (e) { /* tenta de novo */ } }, 60000);
  const escuro = matchMedia('(prefers-color-scheme: dark)'), tema = () => document.body.classList.toggle('escuro', escuro.matches);
  escuro.addEventListener('change', tema); tema();
  iniciar();
})();
