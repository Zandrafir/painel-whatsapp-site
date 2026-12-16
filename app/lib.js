// Lógica pura do Painel WhatsApp das Placas (sem DOM, sem chrome.*), testável no Node.
(function (root) {
  'use strict';

  const STATUS = {
    producao: 'Em produção',
    pronta: 'Pronta',
    entregue: 'Entregue',
  };

  // Placa antiga (ABC1234) ou Mercosul (ABC1D23).
  function normalizarPlaca(texto) {
    if (!segAtual.placa) return String(texto || '').trim().replace(/\s+/g, ' ');
    return String(texto || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function tipoPlaca(placa) {
    const p = normalizarPlaca(placa);
    if (!segAtual.placa) return p ? 'livre' : null;
    if (/^[A-Z]{3}\d{4}$/.test(p)) return 'antiga';
    if (/^[A-Z]{3}\d[A-Z]\d{2}$/.test(p)) return 'mercosul';
    return null;
  }

  function formatarPlaca(placa) {
    const p = normalizarPlaca(placa);
    if (!segAtual.placa) return p;
    return tipoPlaca(p) === 'antiga' ? p.slice(0, 3) + '-' + p.slice(3) : p;
  }

  // "180", "180,50", "R$ 1.234,56", "1234.5" -> número; vazio/ inválido -> null.
  function lerValor(texto) {
    let s = String(texto == null ? '' : texto).trim().replace(/R\$\s*/i, '').replace(/\s/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  function formatarValor(n) {
    if (n == null) return '—';
    return 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  // Extrai o telefone de um data-id do WhatsApp Web, ex.: "false_5511999998888@c.us_3EB0..."
  function telefoneDeDataId(dataId) {
    const m = String(dataId || '').match(/(?:^|_)(\d{8,15})@c\.us/);
    return m ? m[1] : null;
  }

  function gerarId() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function novoLancamento({ placa, valor, telefone, nomeConversa }, agora = new Date()) {
    const iso = agora.toISOString();
    return {
      id: gerarId(),
      placa: normalizarPlaca(placa),
      valor: valor == null ? null : valor,
      status: 'producao',
      pago: false,
      nf: '',
      telefone: telefone || '',
      nomeConversa: nomeConversa || '',
      origem: 'WhatsApp',
      criadoEm: iso,
      atualizadoEm: iso,
      pagoEm: '',
    };
  }

  function atualizar(lanc, mudancas, agora = new Date()) {
    const novo = Object.assign({}, lanc, mudancas, { atualizadoEm: agora.toISOString() });
    if (mudancas.pago === true && !lanc.pago) novo.pagoEm = agora.toISOString();
    if (mudancas.pago === false) novo.pagoEm = '';
    return novo;
  }

  // Mesma placa já lançada nos últimos `dias` dias (evita duplicar por Enter repetido).
  function acharDuplicado(lancs, placa, agora = new Date(), dias = 30) {
    const p = normalizarPlaca(placa);
    const limite = agora.getTime() - dias * 86400000;
    return lancs.find((l) => l.placa === p && new Date(l.criadoEm).getTime() >= limite) || null;
  }

  function chaveDia(data) {
    const d = new Date(data);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function inicioSemana(agora = new Date()) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
    const dow = (d.getDay() + 6) % 7; // segunda = 0
    d.setDate(d.getDate() - dow);
    return d;
  }

  function soma(lancs) {
    const r = { qtd: lancs.length, total: 0, recebido: 0, aReceber: 0, semValor: 0 };
    for (const l of lancs) {
      if (l.valor == null) { r.semValor++; continue; }
      r.total += l.valor;
      if (l.pago) r.recebido += l.valor; else r.aReceber += l.valor;
    }
    for (const k of ['total', 'recebido', 'aReceber']) r[k] = Math.round(r[k] * 100) / 100;
    return r;
  }

  const maisNovoPrimeiro = (a, b) => (a.criadoEm < b.criadoEm ? 1 : -1);

  function filtros(lancs, agora = new Date()) {
    const hoje = chaveDia(agora);
    return {
      hoje: lancs.filter((l) => chaveDia(l.criadoEm) === hoje).sort(maisNovoPrimeiro),
      aPagar: lancs.filter((l) => !l.pago).sort((a, b) => (a.criadoEm > b.criadoEm ? 1 : -1)),
      pagos: lancs.filter((l) => l.pago).sort((a, b) => ((a.pagoEm || a.criadoEm) < (b.pagoEm || b.criadoEm) ? 1 : -1)),
      daConversa: (tel, nome) => lancs.filter((l) => (tel ? l.telefone === tel : l.nomeConversa === nome)).sort(maisNovoPrimeiro),
    };
  }

  function vendas(lancs, agora = new Date()) {
    const ini = inicioSemana(agora).getTime();
    const daSemana = lancs.filter((l) => new Date(l.criadoEm).getTime() >= ini);
    const porDia = {};
    for (const l of daSemana) (porDia[chaveDia(l.criadoEm)] = porDia[chaveDia(l.criadoEm)] || []).push(l);
    const dias = Object.keys(porDia).sort().reverse().map((k) => ({ dia: k, ...soma(porDia[k]) }));
    return { hoje: soma(lancs.filter((l) => chaveDia(l.criadoEm) === chaveDia(agora))), semana: soma(daSemana), dias };
  }

  // Sincronização sem fila separada: pendente = lançamento cuja versão (atualizadoEm) ainda não foi
  // confirmada pela planilha. Só o background escreve `enviados`, então não há disputa de escrita.
  function pendentes(lancs, enviados) {
    return Object.values(lancs || {}).filter((l) => (enviados || {})[l.id] !== l.atualizadoEm);
  }

  function marcarEnviados(enviados, lote) {
    const novo = Object.assign({}, enviados);
    for (const l of lote) novo[l.id] = l.atualizadoEm;
    return novo;
  }

  // ---------- CRM: conversas, etiquetas, ficha do cliente ----------

  const ETIQUETAS_PADRAO = [
    { id: 'orcamento', nome: 'Orçamento', cor: '#e8912d' },
    { id: 'fechou', nome: 'Fechou', cor: '#00a884' },
    { id: 'pronta', nome: 'Placa pronta', cor: '#1d8cd6' },
    { id: 'apagar', nome: 'A pagar', cor: '#d64545' },
    { id: 'sumiu', nome: 'Não respondeu', cor: '#8696a0' },
  ];

  // Lançamentos de uma conversa: pela chave (id da conversa), depois telefone, depois nome (versão 0.1).
  function daConversa(lancs, conv) {
    if (!conv) return [];
    return lancs.filter((l) => {
      if (l.chave && conv.chave) return l.chave === conv.chave;
      if (l.telefone && conv.telefone) return l.telefone === conv.telefone;
      return !!l.nomeConversa && l.nomeConversa === conv.nome;
    }).sort(maisNovoPrimeiro);
  }

  function resumoCliente(lancsDoCliente) {
    const r = soma(lancsDoCliente);
    const datas = lancsDoCliente.map((l) => l.criadoEm).sort();
    return Object.assign(r, { desde: datas[0] || null, ultima: datas[datas.length - 1] || null });
  }

  // conversas: [{ chave, nome, grupo, silenciada, naoLidas, t (segundos), ultimaMinha }]
  // Aguardando resposta = conversa individual, não silenciada, cuja última mensagem é do cliente.
  function aguardando(conversas, agora = new Date(), horasAtraso = 2, diasJanela = 7) {
    const agoraS = agora.getTime() / 1000;
    return conversas
      .filter((c) => !c.grupo && !c.silenciada && c.ultimaMinha === false && c.t && agoraS - c.t <= diasJanela * 86400)
      .map((c) => Object.assign({}, c, { esperaHoras: Math.max(0, (agoraS - c.t) / 3600), atrasada: agoraS - c.t > horasAtraso * 3600 }))
      .sort((a, b) => a.t - b.t);
  }

  function contadores(conversas, agora = new Date(), horasAtraso = 2) {
    const ag = aguardando(conversas, agora, horasAtraso);
    return {
      naoLidas: conversas.filter((c) => !c.silenciada && c.naoLidas !== 0).length,
      aguardando: ag.length,
      atrasadas: ag.filter((c) => c.atrasada).length,
    };
  }

  function tempoRelativo(tSegundos, agora = new Date()) {
    if (!tSegundos) return '';
    const min = Math.floor((agora.getTime() / 1000 - tSegundos) / 60);
    if (min < 1) return 'agora';
    if (min < 60) return 'há ' + min + ' min';
    const h = Math.floor(min / 60);
    if (h < 24) return 'há ' + h + ' h';
    const d = Math.floor(h / 24);
    return 'há ' + d + (d === 1 ? ' dia' : ' dias');
  }

  function novoContato({ chave, nome, telefone }, agora = new Date()) {
    return { chave, nome: nome || '', telefone: telefone || '', etiquetas: [], notas: '', criadoEm: agora.toISOString(), atualizadoEm: agora.toISOString() };
  }

  function alternarEtiqueta(contato, id, agora = new Date()) {
    const tem = contato.etiquetas.includes(id);
    const etiquetas = tem ? contato.etiquetas.filter((e) => e !== id) : contato.etiquetas.concat(id);
    return atualizar(contato, { etiquetas }, agora);
  }

  // ---------- respostas rápidas e auto-resposta ----------

  const RESPOSTAS_PADRAO = [
    { atalho: 'oi', texto: 'Olá {nome}! Tudo bem? Como posso ajudar?' },
    { atalho: 'doc', texto: 'Para fazer a placa preciso de uma foto do documento do veículo (CRLV) e do RG/CNH do proprietário.' },
    { atalho: 'pronta', texto: 'Oi {nome}, sua placa {placa} já está pronta! Pode retirar aqui na loja.' },
    { atalho: 'pix', texto: 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.' },
    { atalho: 'obrigado', texto: 'Obrigado pela preferência, {nome}! Qualquer coisa é só chamar.' },
  ];

  const AUTO_PADRAO = {
    ligada: true,
    soTeste: false, // modo teste (só responde os números abaixo); desligado na versão definitiva
    numerosTeste: [],
    pausaHoras: 12, // depois que alguém da loja responde, o automático fica quieto por 12 h
    diasSemContato: 90, // boas-vindas só no 1º contato ou quando o cliente volta depois de 3 meses
    boasVindas: 'Olá! 👋 Que bom ter você por aqui!\n\nAqui você faz a sua placa com *rapidez, qualidade e o melhor preço*. 🚗🏍️\n\nComo podemos te ajudar hoje? Responda com o *número* da opção:\n\n1️⃣ Fazer minha placa 📝\n2️⃣ Ver os valores 💰\n3️⃣ Saber o status do meu pedido 📦\n4️⃣ Falar com um atendente 🙋',
    opcoes: {
      1: 'Perfeito! 📝 Para fazer a sua placa, me envie por aqui:\n\n📄 Foto do documento do veículo (CRLV)\n🪪 Foto do RG ou CNH do proprietário\n\nCom isso já damos andamento ao pedido e avisamos assim que ela ficar pronta! ✅',
      2: '💰 *Tabela de valores*\n\n🚗 Par de placas (carro): *R$ 200*\n🏍️ Placa de moto: *R$ 110*\n🔹 Placa Mini ou Reduzida: *R$ 260*\n🔸 Dianteira, Traseira ou Terceira placa: *R$ 110* cada\n\n🔩 *Suportes de placa*\n🚗 Carro: *R$ 59,90* o par\n🏍️ Moto: *R$ 39,90* o par\n\nQuer fazer o seu pedido? É só responder *1*! 😉',
      3: '📦 Para consultar o seu pedido, me envie a *placa do veículo* (ex.: ABC1D23) que verificamos para você agora mesmo! 🔎',
      4: '🙋 Certo! Já avisamos um atendente e ele vai te responder em instantes. Obrigado pela paciência! 😊',
    },
    palavrasReinicio: ['ola', 'olá', 'oi', 'menu'],
    minutosMenu: 60,
    horario: {
      ativo: false, dias: [1, 2, 3, 4, 5, 6], inicio: '08:00', fim: '18:00', almocoIni: '', almocoFim: '',
      msgFora: 'Olá! 👋 No momento estamos *fora do horário de atendimento*. 🕗\n\nDeixe a sua mensagem (e a foto do documento, se for fazer uma placa) que respondemos assim que abrirmos. Obrigado! 🙏',
    },
  };

  // ---------- horário de atendimento ----------
  function minutosDe(hhmm) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function dentroDoHorario(h, agora = new Date()) {
    if (!h || !h.ativo) return true;
    if (!(h.dias || []).includes(agora.getDay())) return false;
    const m = agora.getHours() * 60 + agora.getMinutes();
    const ini = minutosDe(h.inicio), fim = minutosDe(h.fim);
    if (ini == null || fim == null || m < ini || m >= fim) return false;
    const ai = minutosDe(h.almocoIni), af = minutosDe(h.almocoFim);
    if (ai != null && af != null && m >= ai && m < af) return false;
    return true;
  }


  function aplicarVariaveis(texto, vars) {
    vars = Object.assign({}, vars);
    if (vars.item == null) vars.item = vars.placa; else if (vars.placa == null) vars.placa = vars.item;
    vars = Object.assign(vars, { nome_virgula: vars && vars.nome ? ', ' + vars.nome : '' });
    return String(texto).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : (m === '{nome}' || m === '{nome_virgula}') ? '' : m))
      .replace(/ ,/g, ',').replace(/\s+!/g, '!').replace(/ {2,}/g, ' ');
  }

  function filtrarRespostas(lista, termo) {
    const t = String(termo || '').toLowerCase();
    return lista.filter((r) => r.atalho.toLowerCase().startsWith(t) || (t.length > 2 && r.texto.toLowerCase().includes(t)));
  }

  function numerosIguais(a, b) {
    const x = String(a || '').replace(/\D/g, ''), y = String(b || '').replace(/\D/g, '');
    if (!x || !y) return false;
    if (x === y) return true;
    // tolera o 9 extra de celular e o 55 do país
    const norm = (n) => { n = n.replace(/^55/, ''); if (n.length === 11 && n[2] === '9') n = n.slice(0, 2) + n.slice(3); return n; };
    return norm(x) === norm(y);
  }

  // msg: { chave, telefone, grupo, texto, t (segundos), deMim, anteriorT (segundos da conversa anterior, 0 se não houver) }
  // estado: { [chave]: { boasVindasDia: 'AAAA-MM-DD', menuEm: segundos, ultimoContato: segundos } }
  // extra.ultimoLancamento: segundos do último pedido salvo para este cliente (conta como contato)
  // Retorna { texto, tipo, estado } ou null.
  // menu em vários níveis: cada opção é um texto ou { texto, opcoes: { 1: ..., 2: ... } }
  function textoDoNo(no) { return !no ? '' : typeof no === 'string' ? no : String(no.texto || ''); }
  function noDoMenu(opcoes, caminho) {
    let atual = { opcoes };
    for (const p of String(caminho || '').split('.').filter(Boolean)) {
      const filhos = atual && typeof atual === 'object' ? atual.opcoes : null;
      atual = filhos ? filhos[p] : null;
      if (!atual) return null;
    }
    return atual;
  }
  // alguém da loja escreveu para o cliente: pausa o automático daquele cliente
  function marcarHumano(estado, chave, t) {
    const e = Object.assign({}, (estado || {})[chave]);
    e.humanoEm = Math.max(Number(e.humanoEm) || 0, Number(t) || 0);
    e.ultimoContato = Math.max(Number(e.ultimoContato) || 0, Number(t) || 0);
    e.menuEm = 0; e.menuCaminho = '';
    return Object.assign({}, estado, { [chave]: e });
  }

  function decidirAutoResposta(cfg, estado, msg, agora = new Date(), extra = {}) {
    if (!cfg || !cfg.ligada || !msg || msg.deMim || msg.grupo) return null;
    if (agora.getTime() / 1000 - msg.t > 120) return null; // só mensagens novas
    if (cfg.soTeste && !(cfg.numerosTeste || []).some((n) => numerosIguais(n, msg.telefone))) return null;
    const e = Object.assign({}, (estado || {})[msg.chave]);
    // último contato conhecido antes desta mensagem: histórico da conversa, o que o painel já viu e pedidos salvos
    const anterior = Math.max(Number(msg.anteriorT) || 0, Number(e.ultimoContato) || 0, Number(extra.ultimoLancamento) || 0);
    const novoOuSumido = !anterior || msg.t - anterior >= (cfg.diasSemContato || 90) * 86400;
    e.ultimoContato = Math.max(Number(e.ultimoContato) || 0, msg.t);
    const comContato = Object.assign({}, estado, { [msg.chave]: e });
    const hoje = chaveDia(agora);
    // alguém da loja respondeu este cliente há pouco: o automático fica quieto (não atrapalha a conversa)
    const pausa = (cfg.pausaHoras == null ? 12 : Number(cfg.pausaHoras)) * 3600;
    if (pausa > 0 && e.humanoEm && msg.t - e.humanoEm < pausa) return { tipo: 'nada', estado: Object.assign({}, comContato, { [msg.chave]: Object.assign(e, { menuEm: 0, menuCaminho: '' }) }) };
    const opcao = String(msg.texto || '').trim().replace(/[.)\s]+$/, '');
    if (/^[0-9]$/.test(opcao) && e.menuEm && msg.t - e.menuEm <= (cfg.minutosMenu || 60) * 60) {
      const caminho = e.menuCaminho || '';
      if (opcao === '0' && caminho) { // volta um nível
        const pai = caminho.split('.').slice(0, -1).join('.');
        const noPai = pai ? noDoMenu(cfg.opcoes, pai) : null;
        const texto = pai ? textoDoNo(noPai) : cfg.boasVindas;
        if (texto) return { tipo: 'opcao', texto, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { menuEm: msg.t, menuCaminho: pai }) }) };
      }
      const alvo = caminho ? caminho + '.' + opcao : opcao;
      const no = noDoMenu(cfg.opcoes, alvo);
      const texto = textoDoNo(no);
      if (texto) {
        const temSub = !!(no && typeof no === 'object' && no.opcoes && Object.values(no.opcoes).some((x) => textoDoNo(x)));
        return { tipo: 'opcao', texto, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, temSub ? { menuEm: msg.t, menuCaminho: alvo } : { menuEm: 0, menuCaminho: '' }) }) };
      }
    }
    const ehTeste = (cfg.numerosTeste || []).some((n) => numerosIguais(n, msg.telefone));
    const palavra = String(msg.texto || '').trim().toLowerCase().replace(/[!.,?\s]+$/, '');
    const reinicia = ehTeste && (cfg.palavrasReinicio || []).includes(palavra); // no teste, "olá" sempre mostra o menu de novo
    if (!dentroDoHorario(cfg.horario, agora) && cfg.horario.msgFora) {
      // fora do horário: mesma regra das boas-vindas (só cliente novo ou que volta após 3+ meses) e não manda o menu
      if (!novoOuSumido && !reinicia) return { tipo: 'nada', estado: comContato };
      return { tipo: 'fora', texto: cfg.horario.msgFora, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { foraDia: hoje }) }) };
    }
    if ((novoOuSumido || reinicia) && cfg.boasVindas) {
      return { tipo: 'boasVindas', texto: cfg.boasVindas, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { boasVindasDia: hoje, menuEm: msg.t, menuCaminho: '' }) }) };
    }
    return { tipo: 'nada', estado: comContato }; // cliente conhecido: só anota o contato
  }

  // ---------- lembretes e mensagens agendadas ----------
  function atalhosQuando(agora = new Date()) {
    const mais = (h) => new Date(agora.getTime() + h * 3600e3);
    const amanha = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1, 9, 0);
    const seg = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + (((8 - agora.getDay()) % 7) || 7), 9, 0);
    return [['Em 1 hora', mais(1)], ['Em 3 horas', mais(3)], ['Amanhã 9h', amanha], ['Segunda 9h', seg]];
  }
  function paraInputData(d) { const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function vencidos(lista, agora = new Date(), campoFeito = 'feito') {
    return (lista || []).filter((x) => !x[campoFeito] && new Date(x.quando).getTime() <= agora.getTime()).sort((a, b) => (a.quando > b.quando ? 1 : -1));
  }

  // ---------- busca, números e exportação ----------
  function buscarPorPlaca(lancs, termo) {
    const t = normalizarPlaca(termo).toLowerCase();
    if (t.length < 3) return [];
    return lancs.filter((l) => !l.excluido && normalizarPlaca(l.placa).toLowerCase().includes(t)).sort(maisNovoPrimeiro);
  }
  function numeros(lancs, agora = new Date()) {
    const ativos = lancs.filter((l) => !l.excluido);
    const mes = chaveDia(agora).slice(0, 7);
    const daMes = ativos.filter((l) => chaveDia(l.criadoEm).slice(0, 7) === mes);
    const porCliente = {};
    for (const l of ativos) { const k = l.chave || l.telefone || l.nomeConversa || '?'; const c = porCliente[k] = porCliente[k] || { nome: l.nomeConversa || l.telefone || k, chave: l.chave, qtd: 0, total: 0, deve: 0 }; c.qtd++; if (l.valor != null) { c.total += l.valor; if (!l.pago) c.deve += l.valor; } }
    const clientes = Object.values(porCliente);
    const comValor = ativos.filter((l) => l.valor != null);
    return {
      hoje: soma(ativos.filter((l) => chaveDia(l.criadoEm) === chaveDia(agora))), semana: vendas(ativos, agora).semana, mes: soma(daMes), tudo: soma(ativos),
      ticket: comValor.length ? Math.round(comValor.reduce((a, l) => a + l.valor, 0) / comValor.length * 100) / 100 : 0,
      topClientes: clientes.sort((a, b) => b.total - a.total).slice(0, 5),
      devedores: clientes.filter((c) => c.deve > 0).sort((a, b) => b.deve - a.deve).slice(0, 10),
      porStatus: Object.keys(STATUS).map((k) => ({ k, nome: STATUS[k], qtd: ativos.filter((l) => l.status === k).length })),
    };
  }
  function paraCSV(colunas, linhas) {
    const esc = (v) => { v = v == null ? '' : String(v); return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return '\ufeff' + [colunas.map((c) => esc(c[0])).join(';')].concat(linhas.map((l) => colunas.map((c) => esc(c[1](l))).join(';'))).join('\r\n');
  }

  // ---------- sincronização de volta (planilha -> este computador) ----------
  // remotos: [{ id, atualizadoEm (ISO), dados, visiveis }]. Vale a versão mais recente; o que veio da planilha
  // é marcado como "já enviado" para não voltar para lá.
  // ---------- mensagens sugeridas: placa pronta, cobrança gentil e pós-venda (sempre com envio manual) ----------
  const SUG_PADRAO = {
    diasCobranca: 2,
    linkAvaliacao: '',
    msgPronta: 'Olá{nome_virgula}! 😊 Sua placa *{placa}* já está pronta! ✅ Pode retirar aqui na loja.',
    msgCobranca: 'Olá{nome_virgula}! Tudo bem? 😊 Passando para lembrar do pagamento da placa *{placa}*{valor_txt}. Se já pagou, é só me mandar o comprovante. Obrigado! 🙏',
    msgPosVenda: 'Olá{nome_virgula}! 😊 Obrigado por escolher a gente! A sua opinião é muito importante: pode avaliar o nosso atendimento? É rapidinho 👉 {link}\n\nSe precisar de algo, é só chamar! 🚗',
  };

  function primeiroNome(n) {
    const t = String(n || '').trim();
    if (!t || /^[+\d\s()-]+$/.test(t)) return '';
    return t.split(/\s+/)[0];
  }

  // Lista o que vale lembrar o vendedor de avisar. `feitas` = { 'id:tipo': ISO } do que ele já tratou.
  function sugestoes(lancs, prefs, feitas, agora = new Date()) {
    const p = Object.assign({}, SUG_PADRAO, prefs || {});
    const f = feitas || {};
    const dia = 86400000, t = agora.getTime();
    const saida = [];
    for (const l of Object.values(lancs || {})) {
      if (!l || l.excluido) continue;
      const base = new Date(l.atualizadoEm || l.criadoEm).getTime();
      const vars = { nome: primeiroNome(l.nomeConversa), placa: formatarPlaca(l.placa), item: formatarPlaca(l.placa), valor: l.valor != null ? formatarValor(l.valor) : '', valor_txt: l.valor != null ? ' no valor de ' + formatarValor(l.valor) : '', link: p.linkAvaliacao };
      const mk = (tipo, tpl, quando) => saida.push({ tipo, lanc: l, id: l.id + ':' + tipo, quando, texto: aplicarVariaveis(tpl, vars), semLink: tipo === 'posvenda' && !String(p.linkAvaliacao || '').trim() });
      if (l.status === 'pronta' && !f[l.id + ':pronta']) mk('pronta', p.msgPronta, base);
      if (!l.pago && (l.status === 'pronta' || l.status === 'entregue')) {
        const ult = f[l.id + ':cobranca'] ? new Date(f[l.id + ':cobranca']).getTime() : base;
        if (t - ult >= p.diasCobranca * dia && t - base <= 60 * dia) mk('cobranca', p.msgCobranca, ult + p.diasCobranca * dia);
      }
      if (l.pago && l.status === 'entregue' && !f[l.id + ':posvenda']) {
        const pg = new Date(l.pagoEm || l.atualizadoEm || l.criadoEm).getTime();
        if (t - pg >= dia && t - pg <= 14 * dia) mk('posvenda', p.msgPosVenda, pg + dia);
      }
    }
    return saida.sort((a, b) => a.quando - b.quando);
  }

  // ---------- segmentos: a mesma ferramenta para vários tipos de negócio ----------
  // Cada segmento troca as palavras da tela (placa → pedido, atendimento...), os nomes dos status
  // e traz um modelo de etiquetas, respostas rápidas, auto-resposta e mensagens sugeridas.
  // Variáveis nos textos: {nome}, {item} (= {placa}), {valor}, {link}.
  const SEGMENTOS = [
    {
      id: 'placas', nome: 'Fábrica de placas', icone: '🚗', placa: true,
      item: 'placa', itens: 'placas', ph: 'PLACA', status: { producao: 'Em produção', pronta: 'Pronta', entregue: 'Entregue' },
      etiquetas: ETIQUETAS_PADRAO, respostas: RESPOSTAS_PADRAO,
      auto: { boasVindas: AUTO_PADRAO.boasVindas, opcoes: AUTO_PADRAO.opcoes, msgFora: AUTO_PADRAO.horario.msgFora },
      sug: { msgPronta: SUG_PADRAO.msgPronta, msgCobranca: SUG_PADRAO.msgCobranca, msgPosVenda: SUG_PADRAO.msgPosVenda },
    },
  ];
  function seg_(o) {
    const etq = (pares) => pares.map(([id, nome, cor]) => ({ id, nome, cor }));
    const menu = (intro, ops) => 'Olá! 👋 Que bom ter você por aqui!\n\n' + intro + '\n\nComo podemos te ajudar hoje? Responda com o *número* da opção:\n\n' + ops.map((t, i) => ['1️⃣', '2️⃣', '3️⃣', '4️⃣'][i] + ' ' + t).join('\n');
    SEGMENTOS.push({
      id: o.id, nome: o.nome, icone: o.icone, placa: false, item: o.item, itens: o.itens, ph: o.ph, status: o.status,
      etiquetas: etq(o.etiquetas),
      respostas: o.respostas.map(([atalho, texto]) => ({ atalho, texto })),
      auto: { boasVindas: menu(o.intro, o.menu), opcoes: { 1: o.op[0], 2: o.op[1], 3: o.op[2], 4: '🙋 Certo! Já avisamos um atendente e ele vai te responder em instantes. Obrigado pela paciência! 😊' },
        msgFora: 'Olá! 👋 No momento estamos *fora do horário de atendimento*. 🕗\n\nDeixe a sua mensagem que respondemos assim que abrirmos. Obrigado! 🙏' },
      sug: {
        msgPronta: o.pronta,
        msgCobranca: 'Olá{nome_virgula}! Tudo bem? 😊 Passando para lembrar do pagamento de *{item}*{valor_txt}. Se já pagou, é só me mandar o comprovante. Obrigado! 🙏',
        msgPosVenda: 'Olá{nome_virgula}! 😊 Obrigado pela preferência! A sua opinião é muito importante: pode avaliar o nosso atendimento? É rapidinho 👉 {link}\n\nSe precisar de algo, é só chamar!',
      },
    });
  }
  const PRECO = 'Me conta o que você procura que eu te passo o valor certinho agora mesmo! 😉';
  seg_({ id: 'roupas', nome: 'Loja de roupas e calçados', icone: '👗', item: 'pedido', itens: 'pedidos', ph: 'Ex.: Vestido azul M',
    status: { producao: 'Separando', pronta: 'Pronto', entregue: 'Entregue' },
    etiquetas: [['interesse', 'Interessado', '#e8912d'], ['fechou', 'Comprou', '#00a884'], ['troca', 'Troca', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['sumiu', 'Não respondeu', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Como posso ajudar?'], ['tam', 'Qual tamanho você usa? Temos do P ao GG. 😊'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.'], ['troca', 'A troca pode ser feita em até 30 dias, com a etiqueta e a nota. 😉']],
    intro: 'Aqui você encontra *novidades toda semana* com o melhor preço. 👗👟', menu: ['Ver novidades 🆕', 'Consultar preço 💰', 'Acompanhar meu pedido 📦', 'Falar com uma atendente 🙋'],
    op: ['🆕 Que ótimo! Me diga o que você procura (peça, cor e tamanho) que eu te mando as opções disponíveis! 📸', '💰 ' + PRECO, '📦 Me envie o seu *nome completo* ou o número do pedido que eu verifico para você agora mesmo! 🔎'],
    pronta: 'Olá{nome_virgula}! 😊 O seu pedido *{item}* já está separado! ✅ Pode retirar na loja ou combinar a entrega.' });
  seg_({ id: 'restaurante', nome: 'Restaurante e delivery', icone: '🍔', item: 'pedido', itens: 'pedidos', ph: 'Ex.: 2 X-burguer + refri',
    status: { producao: 'Preparando', pronta: 'Saiu para entrega', entregue: 'Entregue' },
    etiquetas: [['pedido', 'Pedido novo', '#e8912d'], ['fiel', 'Cliente fiel', '#00a884'], ['entrega', 'Entrega', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['reclamacao', 'Reclamação', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Já vai pedir? 😋'], ['cardapio', 'Segue o nosso cardápio! Qualquer dúvida é só chamar. 🍔'], ['endereco', 'Me passa o endereço completo, com ponto de referência, por favor?'], ['tempo', 'O seu pedido fica pronto em cerca de 40 minutos. 🕒']],
    intro: 'Comida *quentinha e caprichada*, do nosso jeito. 🍔🍕', menu: ['Fazer um pedido 📝', 'Ver o cardápio e preços 💰', 'Onde está meu pedido? 🛵', 'Falar com um atendente 🙋'],
    op: ['📝 Bora! Me diga o que vai querer, o endereço de entrega e a forma de pagamento. 😋', '💰 Já te envio o cardápio com os preços! Se preferir, me diga o que você quer que eu passo o valor. 😉', '🛵 Me diga o seu *nome* que eu confiro agora onde está o seu pedido! 🔎'],
    pronta: 'Olá{nome_virgula}! 🛵 O seu pedido *{item}* acabou de sair para entrega! Bom apetite! 😋' });
  seg_({ id: 'beleza', nome: 'Salão de beleza e barbearia', icone: '💇', item: 'atendimento', itens: 'atendimentos', ph: 'Ex.: Corte + barba',
    status: { producao: 'Agendado', pronta: 'Confirmado', entregue: 'Atendido' },
    etiquetas: [['agendar', 'Quer agendar', '#e8912d'], ['fiel', 'Cliente fiel', '#00a884'], ['confirmado', 'Confirmado', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['faltou', 'Faltou', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Quer agendar um horário? 💇'], ['horarios', 'Tenho estes horários livres: (coloque os horários). Qual fica melhor para você?'], ['confirma', 'Seu horário está confirmado! Te espero. 😊'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Aqui você se cuida com *carinho e qualidade*. 💇✨', menu: ['Agendar um horário 📅', 'Ver serviços e preços 💰', 'Remarcar ou cancelar 🔁', 'Falar com um atendente 🙋'],
    op: ['📅 Que ótimo! Me diga o serviço, o dia e o período (manhã, tarde ou noite) que você prefere. 😊', '💰 ' + PRECO, '🔁 Sem problemas! Me diga o seu *nome* e o novo dia que você prefere. 😉'],
    pronta: 'Olá{nome_virgula}! 😊 Passando para confirmar o seu horário: *{item}*. Podemos contar com você? ✅' });
  seg_({ id: 'saude', nome: 'Clínica e consultório', icone: '🩺', item: 'consulta', itens: 'consultas', ph: 'Ex.: Consulta 20/12 14h',
    status: { producao: 'Agendada', pronta: 'Confirmada', entregue: 'Realizada' },
    etiquetas: [['agendar', 'Quer agendar', '#e8912d'], ['paciente', 'Paciente', '#00a884'], ['retorno', 'Retorno', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['faltou', 'Faltou', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Como posso ajudar?'], ['convenio', 'Atendemos particular e alguns convênios. Qual é o seu?'], ['confirma', 'Sua consulta está confirmada. Chegue 10 minutos antes, por favor.'], ['docs', 'Traga um documento com foto e a carteirinha do convênio, se tiver.']],
    intro: 'Cuidamos de você com *atenção e respeito*. 🩺', menu: ['Agendar consulta 📅', 'Valores e convênios 💰', 'Remarcar ou cancelar 🔁', 'Falar com a recepção 🙋'],
    op: ['📅 Claro! Me diga o seu *nome completo*, a especialidade e o melhor período para você. 😊', '💰 Me diga qual atendimento você precisa e se tem convênio, que eu te passo os valores certinhos. 😉', '🔁 Sem problemas! Me diga o seu *nome completo* e a data da consulta. 😉'],
    pronta: 'Olá{nome_virgula}! 😊 Passando para confirmar a sua consulta: *{item}*. Podemos confirmar? ✅' });
  seg_({ id: 'oficina', nome: 'Oficina mecânica e autopeças', icone: '🔧', item: 'serviço', itens: 'serviços', ph: 'Ex.: Revisão Gol ABC1D23',
    status: { producao: 'Em serviço', pronta: 'Pronto', entregue: 'Entregue' },
    etiquetas: [['orcamento', 'Orçamento', '#e8912d'], ['aprovado', 'Aprovado', '#00a884'], ['pronto', 'Carro pronto', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['sumiu', 'Não respondeu', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Como posso ajudar?'], ['orc', 'Me manda o modelo, o ano do carro e o que está acontecendo que eu preparo o orçamento.'], ['pronto', 'Oi {nome}, o seu carro está pronto! Pode vir buscar. 🔧'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Serviço *de confiança*, com orçamento sem compromisso. 🔧🚗', menu: ['Pedir um orçamento 📝', 'Consultar peças e preços 💰', 'Saber como está meu carro 🚗', 'Falar com um atendente 🙋'],
    op: ['📝 Perfeito! Me diga o *modelo e o ano* do veículo e o que está acontecendo. Se puder, mande fotos! 📸', '💰 Me diga a peça e o modelo do veículo que eu te passo o valor certinho! 😉', '🚗 Me diga o seu *nome* ou a placa do veículo que eu verifico agora! 🔎'],
    pronta: 'Olá{nome_virgula}! 🔧 O serviço *{item}* está pronto! ✅ Pode vir buscar o seu veículo.' });
  seg_({ id: 'assistencia', nome: 'Assistência técnica', icone: '📱', item: 'conserto', itens: 'consertos', ph: 'Ex.: Tela iPhone 11',
    status: { producao: 'Em conserto', pronta: 'Pronto', entregue: 'Entregue' },
    etiquetas: [['orcamento', 'Orçamento', '#e8912d'], ['aprovado', 'Aprovado', '#00a884'], ['pronto', 'Pronto', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['garantia', 'Garantia', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Qual aparelho e qual o problema?'], ['prazo', 'O conserto fica pronto em até 3 dias úteis.'], ['garantia', 'O serviço tem 90 dias de garantia. 😉'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Consertamos o seu aparelho com *rapidez e garantia*. 📱💻', menu: ['Pedir um orçamento 📝', 'Consultar preços 💰', 'Saber como está meu aparelho 🔎', 'Falar com um técnico 🙋'],
    op: ['📝 Me diga o *modelo do aparelho* e o que está acontecendo. Se puder, mande uma foto! 📸', '💰 ' + PRECO, '🔎 Me diga o seu *nome* ou o número da ordem de serviço que eu verifico agora!'],
    pronta: 'Olá{nome_virgula}! 😊 O conserto *{item}* está pronto! ✅ Pode vir buscar quando quiser.' });
  seg_({ id: 'imobiliaria', nome: 'Imobiliária e corretor', icone: '🏠', item: 'imóvel', itens: 'imóveis', ph: 'Ex.: Apto 2 dorm. Centro',
    status: { producao: 'Em negociação', pronta: 'Proposta aceita', entregue: 'Contrato assinado' },
    etiquetas: [['visita', 'Quer visitar', '#e8912d'], ['proposta', 'Proposta', '#00a884'], ['aluguel', 'Aluguel', '#1d8cd6'], ['venda', 'Venda', '#d64545'], ['sumiu', 'Não respondeu', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Procura imóvel para comprar ou alugar?'], ['perfil', 'Me conta: bairro, número de quartos e faixa de valor que você procura?'], ['visita', 'Posso agendar a visita para você. Qual dia e horário ficam melhores?'], ['docs', 'Para a proposta, preciso de RG, CPF e comprovante de renda.']],
    intro: 'Vamos encontrar o *imóvel ideal* para você. 🏠🔑', menu: ['Quero comprar 🏡', 'Quero alugar 🔑', 'Agendar uma visita 📅', 'Falar com um corretor 🙋'],
    op: ['🏡 Ótimo! Me conta o bairro, o número de quartos e a faixa de valor que eu te mando as melhores opções. 😉', '🔑 Perfeito! Me diga o bairro, o número de quartos e o valor de aluguel que cabe no seu bolso. 😉', '📅 Claro! Me diga qual imóvel e o melhor dia e horário para você. 😊'],
    pronta: 'Olá{nome_virgula}! 🎉 Boa notícia: a proposta de *{item}* foi aceita! Vamos combinar os próximos passos?' });
  seg_({ id: 'pet', nome: 'Pet shop e veterinária', icone: '🐶', item: 'atendimento', itens: 'atendimentos', ph: 'Ex.: Banho e tosa Thor',
    status: { producao: 'Agendado', pronta: 'Pronto para buscar', entregue: 'Entregue' },
    etiquetas: [['agendar', 'Quer agendar', '#e8912d'], ['fiel', 'Cliente fiel', '#00a884'], ['pronto', 'Pet pronto', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['vacina', 'Vacina', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Como está o seu pet? 🐶'], ['banho', 'Temos horários para banho e tosa. Qual o porte do seu pet?'], ['pronto', 'Oi {nome}, o seu pet está prontinho e cheiroso! Pode vir buscar. 🐾'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Aqui o seu pet é tratado *como da família*. 🐶🐱', menu: ['Agendar banho e tosa 🛁', 'Produtos e preços 💰', 'Consulta veterinária 🩺', 'Falar com um atendente 🙋'],
    op: ['🛁 Que ótimo! Me diga o *nome, a raça e o porte* do seu pet e o melhor dia para você. 🐾', '💰 ' + PRECO, '🩺 Me diga o nome do pet, a espécie e o que está acontecendo, que eu vejo o melhor horário. 😊'],
    pronta: 'Olá{nome_virgula}! 🐾 O {item} do seu pet está concluído! Ele está prontinho para ir para casa. ✅' });
  seg_({ id: 'servicos', nome: 'Serviços e autônomos', icone: '🛠️', item: 'serviço', itens: 'serviços', ph: 'Ex.: Instalação de ar',
    status: { producao: 'Agendado', pronta: 'Concluído', entregue: 'Finalizado' },
    etiquetas: [['orcamento', 'Orçamento', '#e8912d'], ['fechou', 'Fechou', '#00a884'], ['agendado', 'Agendado', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['sumiu', 'Não respondeu', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Como posso ajudar?'], ['orc', 'Me conta o que você precisa e o endereço que eu preparo o orçamento.'], ['agenda', 'Tenho disponibilidade nestes dias: (coloque os dias). Qual fica melhor?'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Serviço *bem feito*, com pontualidade e garantia. 🛠️', menu: ['Pedir um orçamento 📝', 'Consultar preços 💰', 'Agendar um serviço 📅', 'Falar comigo 🙋'],
    op: ['📝 Perfeito! Me conta o que você precisa e, se puder, mande fotos do local. 📸', '💰 ' + PRECO, '📅 Claro! Me diga o serviço, o endereço e o melhor dia para você. 😊'],
    pronta: 'Olá{nome_virgula}! ✅ O serviço *{item}* foi concluído. Qualquer coisa é só chamar!' });
  seg_({ id: 'varejo', nome: 'Loja e comércio em geral', icone: '🛍️', item: 'pedido', itens: 'pedidos', ph: 'Ex.: 2 caixas de som',
    status: { producao: 'Separando', pronta: 'Pronto', entregue: 'Entregue' },
    etiquetas: [['orcamento', 'Orçamento', '#e8912d'], ['fechou', 'Comprou', '#00a884'], ['pronto', 'Pedido pronto', '#1d8cd6'], ['apagar', 'A pagar', '#d64545'], ['sumiu', 'Não respondeu', '#8696a0']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Como posso ajudar?'], ['estoque', 'Temos sim! Quer que eu separe para você?'], ['entrega', 'Fazemos entrega na região. Me passa o endereço?'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Aqui você encontra *o que precisa*, com o melhor preço. 🛍️', menu: ['Fazer um pedido 📝', 'Consultar preços 💰', 'Acompanhar meu pedido 📦', 'Falar com um atendente 🙋'],
    op: ['📝 Ótimo! Me diga o que você quer e a quantidade que eu já separo para você. 😉', '💰 ' + PRECO, '📦 Me diga o seu *nome* ou o número do pedido que eu verifico agora mesmo! 🔎'],
    pronta: 'Olá{nome_virgula}! 😊 O seu pedido *{item}* está pronto! ✅ Pode retirar ou combinar a entrega.' });

  const STATUS_PADRAO = Object.assign({}, STATUS);
  let segAtual = SEGMENTOS[0];
  function usarSegmento(id) {
    segAtual = SEGMENTOS.find((s) => s.id === id) || SEGMENTOS[0];
    for (const k of Object.keys(STATUS)) STATUS[k] = segAtual.status[k];
    return segAtual;
  }
  function seg() { return segAtual; }
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  // Troca o modelo do segmento: etiquetas, respostas, textos da auto-resposta e mensagens sugeridas.
  // Mantém liga/desliga, números de teste, horário, link de avaliação e prazo de cobrança.
  function aplicarModeloSegmento(id, atual) {
    const s = SEGMENTOS.find((x) => x.id === id) || SEGMENTOS[0];
    const prefs = Object.assign({}, atual.preferencias || {}, { segmento: s.id, etiquetas: s.etiquetas.map((e) => Object.assign({}, e)) }, s.sug);
    const auto = Object.assign({}, AUTO_PADRAO, atual.autoResposta || {});
    auto.boasVindas = s.auto.boasVindas;
    auto.opcoes = Object.assign({}, s.auto.opcoes);
    auto.horario = Object.assign({}, AUTO_PADRAO.horario, auto.horario || {}, { msgFora: s.auto.msgFora });
    return { preferencias: prefs, respostas: s.respostas.map((r) => Object.assign({}, r)), autoResposta: auto };
  }


  // ---------- mensagens recorrentes ----------
  function proximaData(iso, repetir) {
    const d = new Date(iso);
    if (repetir === 'diario') d.setDate(d.getDate() + 1);
    else if (repetir === 'semanal') d.setDate(d.getDate() + 7);
    else if (repetir === 'mensal') d.setMonth(d.getMonth() + 1);
    else return null;
    return d.toISOString();
  }
  const REPETIR = { '': 'Não repetir', diario: 'Todo dia', semanal: 'Toda semana', mensal: 'Todo mês' };

  // ---------- sequências de acompanhamento (sempre com envio manual) ----------
  const SEQ_PADRAO = [
    { id: 'orcamento-sem-resposta', nome: 'Orçamento sem resposta', passos: [
      { dias: 1, texto: 'Olá{nome_virgula}! 😊 Conseguiu ver o orçamento que te passei? Qualquer dúvida estou por aqui!' },
      { dias: 3, texto: 'Olá{nome_virgula}! Passando para saber se posso te ajudar a fechar. Se quiser, ajusto alguma coisa para você. 😉' },
      { dias: 7, texto: 'Olá{nome_virgula}! Vou encerrar o seu atendimento por aqui, mas se ainda tiver interesse é só me chamar que retomo na hora. 🙏' },
    ] },
    { id: 'pronto-e-nao-retirado', nome: 'Pronto e não retirado', passos: [
      { dias: 2, texto: 'Olá{nome_virgula}! 😊 Lembrando que o seu {item} está pronto esperando por você aqui na loja.' },
      { dias: 5, texto: 'Olá{nome_virgula}! O seu {item} continua aqui te esperando. Quer combinar o melhor dia para retirar?' },
    ] },
  ];
  // Texto editável no painel: "# Nome" e linhas "dias | mensagem".
  function sequenciasParaTexto(seqs) {
    return (seqs && seqs.length ? seqs : SEQ_PADRAO).map((q) => '# ' + q.nome + '\n' + q.passos.map((p) => p.dias + ' | ' + p.texto.replace(/\n/g, ' ')).join('\n')).join('\n\n');
  }
  function lerSequencias(texto) {
    const out = [];
    let atual = null;
    for (const linha of String(texto || '').split('\n')) {
      const t = linha.trim();
      if (!t) continue;
      if (t.startsWith('#')) { const nome = t.replace(/^#+\s*/, ''); if (!nome) continue; atual = { id: nome.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'seq', nome, passos: [] }; out.push(atual); continue; }
      const m = t.match(/^(\d+(?:[.,]\d+)?)\s*\|\s*(.+)$/);
      if (m && atual) atual.passos.push({ dias: Number(m[1].replace(',', '.')), texto: m[2] });
    }
    return out.filter((q) => q.passos.length).map((q) => Object.assign(q, { passos: q.passos.sort((x, y) => x.dias - y.dias) }));
  }
  // Passos vencidos das sequências ativas. ativa = { id, seqId, chave, telefone, nome, inicio, feitos, estado }
  function passosDevidos(ativas, sequencias, agora = new Date()) {
    const seqs = sequencias && sequencias.length ? sequencias : SEQ_PADRAO;
    const out = [];
    for (const a of ativas || []) {
      if (a.estado !== 'ativa') continue;
      const s = seqs.find((x) => x.id === a.seqId);
      if (!s) continue;
      const passo = s.passos[a.feitos || 0];
      if (!passo) continue;
      const quando = new Date(a.inicio).getTime() + Number(passo.dias) * 86400000;
      if (quando <= agora.getTime()) out.push({ ativa: a, seq: s, idx: a.feitos || 0, total: s.passos.length, quando, texto: passo.texto });
    }
    return out.sort((x, y) => x.quando - y.quando);
  }
  // Para a sequência quando o cliente responde depois do início (ou do último passo feito).
  function pararSeRespondeu(ativas, conversas) {
    let mudou = false;
    const nova = (ativas || []).map((a) => {
      if (a.estado !== 'ativa') return a;
      const c = (conversas || []).find((x) => (x.chave && x.chave === a.chave) || (a.telefone && x.telefone === a.telefone));
      const desde = new Date(a.ultimoPassoEm || a.inicio).getTime() / 1000;
      if (c && c.ultimaMinha === false && c.t && c.t > desde + 5) { mudou = true; return Object.assign({}, a, { estado: 'parada', motivo: 'o cliente respondeu' }); }
      return a;
    });
    return { ativas: nova, mudou };
  }

  // ---------- ranking por vendedor (lançamentos com o campo vendedor, gravado quando há login na nuvem) ----------
  function ranking(lancs, membros, agora = new Date(), dias = 30) {
    const ini = agora.getTime() - dias * 86400000;
    const nomes = {}; for (const m of membros || []) nomes[m.user_id] = m.nome;
    const por = {};
    for (const m of membros || []) por[m.user_id] = { id: m.user_id, nome: m.nome, qtd: 0, total: 0, recebido: 0 };
    for (const l of Object.values(lancs || {})) {
      if (!l || l.excluido || new Date(l.criadoEm).getTime() < ini) continue;
      const id = (l.vendedor && l.vendedor.id) || '-';
      const r = por[id] = por[id] || { id, nome: id === '-' ? 'Sem vendedor' : nomes[id] || (l.vendedor && l.vendedor.nome) || '?', qtd: 0, total: 0, recebido: 0 };
      r.qtd++; r.total += l.valor || 0; if (l.pago) r.recebido += l.valor || 0;
    }
    return Object.values(por).sort((a, b) => b.total - a.total || b.qtd - a.qtd);
  }

  // ---------- BI ----------
  function bi(lancs, contatos, etiquetas, agora = new Date(), dias = 30) {
    const at = Object.values(lancs || {}).filter((l) => l && !l.excluido);
    const ini = new Date(agora); ini.setHours(0, 0, 0, 0); ini.setDate(ini.getDate() - (dias - 1));
    const porDia = [];
    for (let i = 0; i < dias; i++) { const d = new Date(ini); d.setDate(d.getDate() + i); porDia.push({ dia: chaveDia(d), total: 0, qtd: 0 }); }
    const idx = {}; porDia.forEach((d, i) => { idx[d.dia] = i; });
    const periodo = at.filter((l) => new Date(l.criadoEm) >= ini);
    for (const l of periodo) { const i = idx[chaveDia(new Date(l.criadoEm))]; if (i != null) { porDia[i].qtd++; porDia[i].total += l.valor || 0; } }
    const soma = (xs, f) => xs.reduce((t, x) => t + (f(x) || 0), 0);
    const total = soma(periodo, (l) => l.valor), recebido = soma(periodo.filter((l) => l.pago), (l) => l.valor);
    const pagos = periodo.filter((l) => l.pago && l.pagoEm);
    const diasPagar = pagos.length ? soma(pagos, (l) => (new Date(l.pagoEm) - new Date(l.criadoEm)) / 86400000) / pagos.length : null;
    const semana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((n) => ({ nome: n, qtd: 0, total: 0 }));
    for (const l of periodo) { const w = semana[new Date(l.criadoEm).getDay()]; w.qtd++; w.total += l.valor || 0; }
    const clientes = new Set(periodo.map((l) => l.chave || l.telefone || l.nomeConversa));
    const cts = Object.values(contatos || {});
    const porEtiqueta = (etiquetas || []).map((e) => ({ nome: e.nome, qtd: cts.filter((c) => (c.etiquetas || []).includes(e.id)).length }));
    return {
      dias, porDia, semana, porEtiqueta,
      porStatus: Object.keys(STATUS).map((k) => ({ nome: STATUS[k], qtd: periodo.filter((l) => l.status === k).length })),
      total, recebido, aReceber: total - recebido, qtd: periodo.length,
      ticket: periodo.filter((l) => l.valor != null).length ? total / periodo.filter((l) => l.valor != null).length : 0,
      clientes: clientes.size, taxaPago: periodo.length ? periodo.filter((l) => l.pago).length / periodo.length : 0, diasPagar,
    };
  }

  // ---------- configuração sincronizada entre PCs ----------
  const CHAVES_CFG = ['preferencias', 'respostas', 'autoResposta'];
  const AUTO_LOCAIS = ['ligada', 'soTeste', 'numerosTeste']; // liga/desliga e teste são de cada PC (evita duas respostas)
  function fatiaConfig(chave, v) {
    // anexos (imagem/PDF) ficam só no PC: são grandes demais para a planilha
    if (chave === 'respostas' && Array.isArray(v)) return v.map((x) => (x && x.anexo ? Object.assign({}, x, { anexo: undefined, anexoNome: x.anexo.nome }) : x)).map((x) => JSON.parse(JSON.stringify(x)));
    if (chave === 'autoResposta' && v) { const o = Object.assign({}, v); AUTO_LOCAIS.forEach((k) => delete o[k]); return o; }
    return v;
  }
  function aplicarConfig(chave, local, remoto) {
    if (chave === 'respostas' && Array.isArray(remoto)) {
      return remoto.map((x) => {
        const l = (local || []).find((y) => y.atalho === x.atalho && y.anexo && y.anexo.nome === x.anexoNome);
        const o = Object.assign({}, x); delete o.anexoNome;
        if (l) o.anexo = l.anexo;
        return o;
      });
    }
    if (chave === 'autoResposta' && remoto) {
      const o = Object.assign({}, remoto);
      AUTO_LOCAIS.forEach((k) => { if (local && k in local) o[k] = local[k]; });
      return o;
    }
    return remoto;
  }

  function mesclarRemotos(locais, remotos, enviados) {
    const lancs = Object.assign({}, locais), env = Object.assign({}, enviados);
    let mudou = 0;
    const porNome = {}; for (const [k, v] of Object.entries(STATUS_PADRAO).concat(Object.entries(STATUS))) porNome[v.toLowerCase()] = k;
    for (const r of remotos || []) {
      const local = lancs[r.id];
      const base = r.dados || local;
      if (!base || (local && r.atualizadoEm <= local.atualizadoEm)) continue;
      const rec = Object.assign({}, base, { id: r.id });
      const v = r.visiveis;
      if (v) {
        if (v.Placa != null && String(v.Placa).trim()) rec.placa = normalizarPlaca(v.Placa);
        if (v.Cliente != null) rec.nomeConversa = String(v.Cliente);
        if (v.Valor === '' || v.Valor == null) rec.valor = null; else { const n = typeof v.Valor === 'number' ? v.Valor : lerValor(v.Valor); if (n != null) rec.valor = n; }
        const sTxt = String(v.Status || '').trim().toLowerCase();
        if (sTxt === 'excluído' || sTxt === 'excluido') rec.excluido = true;
        else if (porNome[sTxt]) { rec.status = porNome[sTxt]; rec.excluido = false; }
        if (v.Pago != null) { const p = /^s/i.test(String(v.Pago).trim()); if (p && !rec.pago) rec.pagoEm = r.atualizadoEm; if (!p) rec.pagoEm = ''; rec.pago = p; }
        if (v['Nº NF'] != null) rec.nf = String(v['Nº NF']).trim();
      }
      rec.atualizadoEm = r.atualizadoEm;
      lancs[r.id] = rec; env[r.id] = rec.atualizadoEm; mudou++;
    }
    return { lancs, enviados: env, mudou };
  }
  function mesclarContatosRemotos(locais, remotos, enviados) {
    const cont = Object.assign({}, locais), env = Object.assign({}, enviados);
    let mudou = 0;
    for (const r of remotos || []) {
      const local = cont[r.id];
      if (!r.dados || (local && r.atualizadoEm <= local.atualizadoEm)) continue;
      const rec = Object.assign({}, r.dados); delete rec.etiquetasTexto; delete rec.id;
      rec.chave = rec.chave || r.id; rec.atualizadoEm = r.atualizadoEm;
      cont[r.id] = rec; env[r.id] = rec.atualizadoEm; mudou++;
    }
    return { contatos: cont, enviados: env, mudou };
  }

  const api = {
    STATUS, normalizarPlaca, tipoPlaca, formatarPlaca, lerValor, formatarValor, telefoneDeDataId,
    novoLancamento, atualizar, acharDuplicado, chaveDia, inicioSemana, soma, filtros, vendas,
    pendentes, marcarEnviados,
    ETIQUETAS_PADRAO, RESPOSTAS_PADRAO, AUTO_PADRAO, aplicarVariaveis, filtrarRespostas, numerosIguais, decidirAutoResposta, textoDoNo, noDoMenu, marcarHumano, dentroDoHorario, atalhosQuando, paraInputData, vencidos, buscarPorPlaca, numeros, mesclarRemotos, mesclarContatosRemotos, SUG_PADRAO, sugestoes, primeiroNome, ranking, proximaData, REPETIR, SEQ_PADRAO, passosDevidos, pararSeRespondeu, sequenciasParaTexto, lerSequencias, bi, SEGMENTOS, usarSegmento, seg, maiuscula, aplicarModeloSegmento, CHAVES_CFG, fatiaConfig, aplicarConfig, paraCSV, daConversa, resumoCliente, aguardando, contadores, tempoRelativo, novoContato, alternarEtiqueta,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PainelLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
