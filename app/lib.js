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
    if (mudancas.status && mudancas.status !== lanc.status) novo[mudancas.status + 'Em'] = agora.toISOString();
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

  // ---------- textos do menu (WS Placas) ----------
  const LINK_AUTORIZACAO = 'https://www.detran.sp.gov.br/detransp/pb/servico/veiculos/carta_de_servico_solicitar_estampagem_placa?id=carta_de_servico_solicitar_estampagem_placa';
  const TXT_SEGUNDA_VIA = 'Para solicitar a 2ª via da placa, o primeiro passo é emitir a Autorização de Estampagem. Veja como funciona:\n🚗 Pessoa Física: Você mesmo pode solicitar direto pelo site do Detran-SP no link abaixo ou, se preferir mais comodidade, fazer através de um despachante.\n👉' + LINK_AUTORIZACAO + '\n🏢 Veículo em nome de empresa (CNPJ): A solicitação deve ser feita obrigatoriamente via despachante.\nAssim que a autorização for emitida, basta vir até a nossa loja com o documento em mãos para realizarmos o emplacamento! 😊';
  const TXT_PRIMEIRO_EMPLACAMENTO = 'Certo! Para realizar o primeiro emplacamento, basta encaminhar o CRLV-e para validar a autorização.\n\n0️⃣ Voltar';
  const TXT_TROCA = 'Ótimo! Para trocar a placa antiga (cinza) pelo modelo Mercosul, funciona da seguinte forma:\n✅ Se você já solicitou a atualização no Detran/Poupatempo:\nNos envie a foto ou PDF do novo CRLV-e emitido que já verificamos o valor para você.\n⚠️ Se ainda não pediu a troca no Detran:\nComo muda o padrão da placa, é necessário primeiro solicitar a emissão de nova via do documento (CRV/CRLV-e) no Detran/Poupatempo e pagar a taxa correspondente para liberar a autorização aqui na estampadora.\nO processo é semelhante ao de uma transferência, porém *não* precisa de Laudo de Vistoria.\n📌 Na troca, traga a placa antiga.';
  const SUB_AUTORIZACAO = 'O que você precisa agora?\n1️⃣ Ver os valores\n2️⃣ Já solicitei a autorização\n0️⃣ Voltar';
  const SUB_TROCA = 'O que você precisa agora?\n1️⃣ Ver os valores\n2️⃣ Já tenho o novo documento\n0️⃣ Voltar';
  const VALORES_BASE = '💰 *Valores*\n\n🔹 Unidade (dianteira, traseira ou moto): *R$ 110,00*\n🔹 Par de placas: *R$ 200,00*\n\n🔧 Suporte de placa (opcional):\n▫️ Unidade (carro ou moto): R$ 39,90\n▫️ Par para carro: R$ 60,00\n\n📍 Para emplacar é só vir até a nossa loja com a autorização/documento em mãos: Rua Caio Graco, 87 - Vila Romana. Fazemos o emplacamento ou você retira a placa.';
  const TXT_VALORES = VALORES_BASE + '\n\n2️⃣ Já solicitei a autorização\n0️⃣ Voltar';
  const TXT_VALORES_TROCA = VALORES_BASE + '\n\n2️⃣ Já tenho o novo documento\n0️⃣ Voltar';
  const TXT_JA_TENHO_AUTORIZACAO = 'Perfeito! 👍 Com a autorização em mãos, basta vir até a nossa loja para realizarmos o emplacamento ou retirar a placa.\n📍 Rua Caio Graco, 87 - Vila Romana\nSe quiser adiantar, pode nos enviar o CRLV-e por aqui que já validamos a autorização.\n\n1️⃣ Ver os valores\n0️⃣ Voltar';
  const TXT_JA_TENHO_DOCUMENTO = 'Perfeito! 👍 Nos envie a foto ou o PDF do novo CRLV-e que já verificamos o valor e liberamos a placa para você.\n📍 Rua Caio Graco, 87 - Vila Romana\n\n1️⃣ Ver os valores\n0️⃣ Voltar';
  const TXT_ENDERECO = '📍 *Endereço:* Rua Caio Graco, 87 - Vila Romana (Lapa), São Paulo - SP\n🕗 *Horário:* segunda a sexta, das 8h às 18h; sábado, das 8h às 13h\n\n2️⃣ Falar com um atendente\n0️⃣ Voltar';

  const MENU_VERSAO = 4; // sobe quando os textos/submenus padrão mudam: PCs com menu mais antigo recebem o novo
  const AUTO_PADRAO = {
    menuVersao: MENU_VERSAO,
    ligada: true,
    menuProprio: false, // false = a loja já tem a sua saudação: a extensão não manda boas-vindas, só responde às opções
    marcaSaudacao: 'Seja bem-vindo à WS Placas', // trecho que identifica a saudação da loja (ex.: WS Placas)
    modoTeste: false, // teste completo: conversa apagada conta como cliente novo, sem pausa (para WhatsApp só de testes)
    soTeste: false, // modo teste (só responde os números abaixo); desligado na versão definitiva
    numerosTeste: [],
    pausaHoras: 12, // depois que alguém da loja responde, o automático fica quieto por 12 h
    diasSemContato: 90, // boas-vindas só no 1º contato ou quando o cliente volta depois de 3 meses
    // textos da própria loja (WS Placas), usados como estão no atendimento de hoje
    boasVindas: '👋  Olá! Seja bem-vindo à WS Placas\nComo podemos te ajudar hoje?\n\n1️⃣ Segunda via da placa Mercosul\n2️⃣ Primeiro emplacamento\n3️⃣ Troca da placa antiga pelo novo modelo Mercosul\n4️⃣ Outros serviços\n\n📝 É só me responder com o número da opção ou me dizer o que precisa, que já vamos te atender',
    opcoes: {
      1: { texto: TXT_SEGUNDA_VIA + '\n\n' + SUB_AUTORIZACAO, opcoes: { 1: TXT_VALORES, 2: TXT_JA_TENHO_AUTORIZACAO } },
      2: TXT_PRIMEIRO_EMPLACAMENTO,
      3: { texto: TXT_TROCA + '\n\n' + SUB_TROCA, opcoes: { 1: TXT_VALORES_TROCA, 2: TXT_JA_TENHO_DOCUMENTO } },
      4: { texto: 'Certo! Como podemos te ajudar?\n\n1️⃣ Endereço e horário\n2️⃣ Falar com um atendente\n0️⃣ Voltar', opcoes: { 1: TXT_ENDERECO, 2: '🙋 Certo! Já avisamos um atendente e ele vai te responder em instantes.' } },
    },
    palavrasReinicio: ['ola', 'olá', 'oi', 'menu'],
    minutosMenu: 60,
    horario: {
      ativo: false, dias: [1, 2, 3, 4, 5, 6], inicio: '08:00', fim: '18:00', almocoIni: '', almocoFim: '',
      msgFora: 'Olá! 👋 No momento estamos *fora do horário de atendimento*. 🕗\n\nDeixe a sua mensagem (e a foto do documento, se for fazer uma placa) que respondemos assim que abrirmos. Obrigado! 🙏',
    },
  };


  // ---------- CRLV-e: lê os dados do documento do veículo (texto já extraído do PDF, uma peça por item) ----------
  const CRLV_IGNORAR = ['marcos despachante', 'q3 despachante', 'mz veiculos', 'chevy'];
  function contatoIgnoradoCRLV(nome, lista) {
    const n = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return (lista || CRLV_IGNORAR).some((x) => x && n.includes(String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));
  }
  function lerCRLV(itens) {
    const it = (itens || []).map((x) => String(x).replace(/\s+/g, ' ').trim()).filter(Boolean);
    const todo = it.join('\n');
    const U = todo.toUpperCase();
    if (!/RENAVAM/.test(U) || !/(CHASSI|CRLV|LICENCIAMENTO)/.test(U)) return null;
    const placa = (U.match(/\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b/) || [])[0] || '';
    const chassi = (U.match(/\b(?=[A-Z0-9]*[0-9])(?=[A-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/) || [])[0] || '';
    // o número do Renavam NÃO fica ao lado do rótulo no PDF: pega o 1º item só de dígitos (9 a 11) que fecha o dígito verificador
    const renavamValido = (n) => { const q = String(n).padStart(11, '0'); if (!/^\d{11}$/.test(q)) return false; const pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; let t = 0; for (let i = 0; i < 10; i++) t += Number(q[i]) * pesos[i]; let d = (t * 10) % 11; if (d === 10) d = 0; return d === Number(q[10]); };
    const soDigitos = it.filter((x) => /^\d{9,11}$/.test(x));
    let renavam = soDigitos.find(renavamValido) || '';
    if (!renavam) { const iRen = it.findIndex((x) => /RENAVAM/i.test(x)); if (iRen >= 0) for (const x of [it[iRen], ...it.slice(iRen + 1, iRen + 5)]) { const m = String(x).match(/\b\d{9,11}\b/); if (m) { renavam = m[0]; break; } } }
    const mDoc = todo.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b|\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/);
    const doc = mDoc ? mDoc[0] : '';
    let nome = '';
    const PALAVRAS = /^(CAT|CATEGORIA|CAPACIDADE|MOTOR|CARROCERIA|COMBUSTIVEL|COR|ESPECIE|TIPO|MARCA|MODELO|VERSAO|LOCAL|DATA|PLACA|CHASSI|PARTICULAR|NAO APLICAVEL|ASSINADO|DETRAN|CERTIFICADO|REPUBLICA|MINISTERIO|SECRETARIA|DADOS|CODIGO|EXERCICIO|ANO|POTENCIA|PESO|LOTACAO|EIXOS|CMT|NUMERO|OBSERVA\w*|CPF|CNPJ|NOME|PAGAMENTO|PARCELADO|COTA|REPASSE|CUSTO|VALOR)\b/;
    const semAcento = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const ehRotulo = (x) => /:\s*$/.test(x) || /^(NOME|CPF|CNPJ|CPF\s*\/\s*CNPJ|NOME DO PROPRIET[AÁ]RIO|PROPRIET[AÁ]RIO|LOCAL|DATA|ASSINATURA|CODIGO|C[OÓ]DIGO)/i.test(x);
    if (doc) {
      const i = it.findIndex((x) => x.includes(doc));
      for (let j = i - 1; j >= 0 && j >= i - 4; j--) { const x = it[j]; if (!ehRotulo(x) && !PALAVRAS.test(semAcento(x)) && /[A-Za-zÀ-ÿ]{2}/.test(x) && !/\d/.test(x)) { nome = x; break; } }
    }
    if (!nome) { const i = it.findIndex((x) => /^NOME\b/i.test(x)); if (i >= 0) { const x = it[i].replace(/^NOME[^:]*:?\s*/i, ''); const y = x || it[i + 1] || ''; if (y && !ehRotulo(y) && !/\d/.test(y)) nome = y; } }
    if (!nome) {
      // plano B: o texto do PDF vem fora de ordem; pega a 1ª linha só de letras (nome/razão social) perto do rótulo NOME ou do CPF/CNPJ
      const iDoc = doc ? it.findIndex((x) => x.includes(doc)) : -1;
      const iRot = it.findIndex((x) => /^NOME\b/i.test(x));
      const cand = [];
      if (iRot >= 0) for (let j = iRot; j < Math.min(it.length, iRot + 12); j++) cand.push(it[j].replace(/^NOME[^:]*:?\s*/i, ''));
      if (iDoc >= 0) for (let j = iDoc - 1; j >= Math.max(0, iDoc - 10); j--) cand.push(it[j]);
      nome = cand.map((x) => x.trim()).find((x) => x.length >= 6 && /^[A-Za-zÀ-ÿ0-9 .&'\/-]+$/.test(x) && (x.match(/[A-Za-zÀ-ÿ]/g) || []).length >= 6 && !/\d{3,}/.test(x) && !PALAVRAS.test(semAcento(x)) && x.includes(' ')) || '';
    }
    if (!placa && !chassi) return null;
    return { nome, doc, renavam, placa, chassi };
  }
  const linhaCRLV = (d, agora = new Date()) => '📄 CRLV ' + agora.toLocaleDateString('pt-BR') + ' — Nome: ' + (d.nome || '?') + ' | CPF/CNPJ: ' + (d.doc || '?') + ' | Renavam: ' + (d.renavam || '?') + ' | Placa: ' + (d.placa || '?') + ' | Chassi: ' + (d.chassi || '?') + (d.endereco ? ' | Endereço: ' + d.endereco + (d.cep ? ' CEP ' + d.cep : '') + (d.municipio ? ' ' + d.municipio : '') : '') + (d.origem === 'imagem' ? ' (lido de imagem: conferir)' : '');

  // ---------- conferências da ficha (o OCR pode errar números) ----------
  function renavamValido(n) { const q = String(n || '').padStart(11, '0'); if (!/^\d{11}$/.test(q)) return false; const pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2]; let t = 0; for (let i = 0; i < 10; i++) t += Number(q[i]) * pesos[i]; let d = (t * 10) % 11; if (d === 10) d = 0; return d === Number(q[10]); }
  function cpfCnpjValido(v) {
    const d = String(v || '').replace(/\D/g, '');
    const dig = (base, pesos) => { let t = 0; for (let i = 0; i < pesos.length; i++) t += Number(base[i]) * pesos[i]; const r = t % 11; return r < 2 ? 0 : 11 - r; };
    if (d.length === 11) { if (/^(\d)\1+$/.test(d)) return false; return dig(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[9]) && dig(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[10]); }
    if (d.length === 14) return dig(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12]) && dig(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13]);
    return false;
  }
  function avisosFicha(f) {
    const a = [];
    if (f.renavam && !renavamValido(f.renavam)) a.push('Renavam não fecha o dígito verificador');
    if (!f.renavam) a.push('sem Renavam');
    if (f.chassi && f.chassi.length !== 17) a.push('chassi com ' + f.chassi.length + ' caracteres');
    if (!f.chassi) a.push('sem chassi');
    if (f.doc && !cpfCnpjValido(f.doc)) a.push('CPF/CNPJ não fecha o dígito verificador');
    if (!f.doc) a.push('sem CPF/CNPJ');
    if (!f.nome) a.push('sem nome');
    return a;
  }
  // junta duas leituras da mesma placa (ex.: PDF e depois imagem): mantém o que já era bom e completa o que faltava
  function mesclarFicha(velha, nova) {
    const r = Object.assign({}, velha);
    for (const k of ['nome', 'doc', 'renavam', 'placa', 'chassi', 'endereco', 'cep', 'municipio']) {
      if (!nova[k]) continue;
      if (!r[k]) r[k] = nova[k];
      else if (velha.origem === 'imagem' && nova.origem !== 'imagem') r[k] = nova[k]; // PDF vale mais que imagem
    }
    if (nova.origem !== 'imagem') r.origem = nova.origem;
    r.avisos = avisosFicha(r);
    return r;
  }
  // ---------- fichas dentro do contato (vão para a nuvem junto com ele) ----------
  // contato.fichas = { "PLACA|chave": ficha }. Ficha apagada fica como { apagada, atualizado } para o outro PC também apagar.
  const RE_LINHA_CRLV = /^📄 CRLV \d{2}\/\d{2}\/\d{4} — Nome: .*$/;
  const quandoFicha = (f) => String((f && (f.atualizado || f.quando)) || '');
  function fichasDoContato(ct) { return Object.entries((ct && ct.fichas) || {}).filter(([, f]) => f && !f.apagada); }
  // junta as fichas de duas cópias do mesmo contato: em cada placa vale a mais nova
  function juntarFichas(a, b) {
    const r = Object.assign({}, a || {});
    for (const [k, f] of Object.entries(b || {})) if (!r[k] || quandoFicha(f) > quandoFicha(r[k])) r[k] = f;
    return r;
  }
  // "📄 CRLV 21/12/2026 — Nome: X | CPF/CNPJ: Y | ..." -> ficha (ou null se não der para aproveitar)
  function lerLinhaCRLV(linha) {
    const t = String(linha || '').trim();
    if (!RE_LINHA_CRLV.test(t)) return null;
    const m = /^📄 CRLV (\d{2})\/(\d{2})\/(\d{4}) — (.*)$/.exec(t);
    let resto = m[4]; const imagem = / \(lido de imagem: conferir\)$/.test(resto);
    resto = resto.replace(/ \(lido de imagem: conferir\)$/, '');
    const v = {};
    for (const parte of resto.split(' | ')) { const i = parte.indexOf(': '); if (i > 0) v[parte.slice(0, i)] = parte.slice(i + 2).trim().replace(/^\?$/, ''); }
    const f = { nome: v.Nome || '', doc: v['CPF/CNPJ'] || '', renavam: v.Renavam || '', placa: v.Placa || '', chassi: v.Chassi || '', origem: imagem ? 'imagem' : 'pdf', quando: new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12).toISOString() };
    if (v['Endereço']) {
      const e = / CEP (\d{5}-?\d{3})(?: (.*))?$/.exec(v['Endereço']);
      f.endereco = e ? v['Endereço'].slice(0, e.index) : v['Endereço'];
      if (e) { f.cep = e[1]; if (e[2]) f.municipio = e[2]; }
    }
    if (!f.placa && !f.chassi) return null;
    f.avisos = avisosFicha(f);
    return f;
  }
  // passa as fichas guardadas só no PC e as linhas "📄 CRLV" das Notas para dentro de cada contato.
  // A linha só sai das Notas na mesma gravação em que a ficha dela já está no contato.
  function migrarFichas(contatos, fichasPc, agora = new Date()) {
    const novo = Object.assign({}, contatos || {}); const mudou = [];
    const porChave = {};
    for (const [k, f] of Object.entries(fichasPc || {})) if (f && f.chave) (porChave[f.chave] = porChave[f.chave] || {})[k] = f;
    for (const chave of new Set([...Object.keys(novo), ...Object.keys(porChave)])) {
      const ct = novo[chave] || novoContato({ chave, nome: (Object.values(porChave[chave] || {})[0] || {}).cliente }, agora);
      let fichas = ct.fichas || {}, notas = String(ct.notas || ''), mexeu = false;
      for (const [k, f] of Object.entries(porChave[chave] || {})) if (!fichas[k]) { fichas = Object.assign({}, fichas, { [k]: f }); mexeu = true; }
      if (notas.includes('📄 CRLV')) {
        const fica = [];
        for (const linha of notas.split('\n')) {
          const f = lerLinhaCRLV(linha);
          if (!f) { fica.push(linha); continue; }
          const k = (f.placa || f.chassi) + '|' + chave;
          if (!fichas[k]) fichas = Object.assign({}, fichas, { [k]: Object.assign(f, { chave, cliente: ct.nome || '' }) });
          mexeu = true;
        }
        notas = fica.join('\n').trim();
      }
      if (mexeu) { novo[chave] = Object.assign({}, ct, { fichas, notas, atualizadoEm: agora.toISOString() }); mudou.push(chave); }
    }
    return { contatos: novo, mudou };
  }

  // ---------- placas do cliente: pedidos lançados + fichas lidas, uma linha por placa ----------
  // situação vazia = ficha lida que ainda não apareceu na lista do PlacasWEB
  const soPlaca = (t) => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const maisRecente = (a, b) => ((b.t || 0) - (a.t || 0)) || String(b.id).localeCompare(String(a.id));
  function placasDoCliente(lancsDoCliente, ct) {
    const itens = [], porPlaca = {};
    for (const l of lancsDoCliente || []) {
      const it = { id: 'l:' + l.id, placa: l.placa, status: l.status || 'producao', lanc: l, chegou: l.criadoEm, veiculo: l.veiculo || '', t: Date.parse(l.criadoEm) || 0, prontaEm: l.prontaEm || '', entregueEm: l.entregueEm || '' };
      itens.push(it); const p = soPlaca(l.placa); if (p && !porPlaca[p]) porPlaca[p] = it;
    }
    for (const [k, f] of fichasDoContato(ct)) {
      const ja = porPlaca[soPlaca(f.placa)];
      if (ja) { ja.ficha = f; ja.fichaId = k; ja.veiculo = ja.veiculo || f.veiculo || ''; continue; }
      const t = Number(f.msgT) ? Number(f.msgT) * 1000 : Date.parse(f.quando) || 0;
      itens.push({ id: 'f:' + k, placa: f.placa || '', status: f.status || '', ficha: f, fichaId: k, chegou: new Date(t || Date.now()).toISOString(), veiculo: f.veiculo || '', t, prontaEm: f.prontaEm || '', entregueEm: f.entregueEm || '' });
    }
    return itens.sort(maisRecente);
  }
  // a placa que aparece na conversa: a mais nova ainda não entregue; se tudo foi entregue, a última
  function placaPrincipal(itens) { return itens.find((x) => x.status !== 'entregue') || itens[0] || null; }

  // endereço usado quando o cliente não tem o dele (decisão do Thiago, 21/12)
  const ENDERECO_PADRAO = { logradouro: 'Rua Caio Graco', numero: '110', cep: '05044-000' };
  const soNumeros = (v) => String(v || '').replace(/\D/g, '');
  // o que o botão "Colar dados do cliente" do PlacasWEB preenche: nome, CPF/CNPJ, telefone e endereço
  function dadosParaPreencher(f, telefone) {
    const tel = soNumeros(telefone).replace(/^55(?=\d{10,11}$)/, '');
    const d = { nome: (f && f.nome) || '', doc: (f && f.doc) || '', telefone: tel, cep: '', numero: '', logradouro: '', cidade: '', complemento: '', enderecoPadrao: false };
    const end = (f && f.endereco) || '';
    const cep = f && f.cep ? soNumeros(f.cep).padStart(8, '0') : '';
    const mNum = end.match(/,\s*(\d+[A-Za-z]?)\b/);
    if (cep.length === 8) { d.cep = cep.slice(0, 5) + '-' + cep.slice(5); d.numero = mNum ? mNum[1] : ''; }
    else if (end) { d.logradouro = end.replace(/,.*$/, '').trim(); d.numero = mNum ? mNum[1] : ''; d.cidade = (f && f.municipio) || ''; }
    if (!d.cep && !end) { d.cep = ENDERECO_PADRAO.cep; d.numero = ENDERECO_PADRAO.numero; d.logradouro = ENDERECO_PADRAO.logradouro; d.enderecoPadrao = true; }
    return d;
  }
  // lista colada de despachante ("GFC2H97 WS 100 TLJ5B44 WS 100 ..."): placas e o valor que vem depois de cada uma
  function lerListaDespachante(texto) {
    const t = String(texto || '').toUpperCase();
    const re = /\b([A-Z]{3})[- ]?([0-9][A-Z0-9][0-9]{2})\b/g;
    const marcas = []; let m;
    while ((m = re.exec(t))) marcas.push({ placa: m[1] + m[2], ini: m.index, fim: re.lastIndex });
    const vistos = new Set(), saida = [];
    marcas.forEach((p, i) => {
      if (vistos.has(p.placa)) return; vistos.add(p.placa);
      const trecho = t.slice(p.fim, i + 1 < marcas.length ? marcas[i + 1].ini : t.length);
      const v = (trecho.replace(/\d{1,2}\/\d{1,2}(\/\d{2,4})?/g, ' ').match(/(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:\.\d{1,2})?)/) || [])[0];
      saida.push({ placa: p.placa, valor: v ? lerValor(v) : null });
    });
    return saida;
  }
  function conferirLista(itens, lancs) {
    return itens.map((it) => {
      const l = (lancs || []).find((x) => normalizarPlaca(x.placa || '') === it.placa);
      if (!l) return { placa: it.placa, valor: it.valor, estado: 'nao' };
      const dif = it.valor != null && l.valor != null && Math.abs(it.valor - l.valor) > 0.009;
      return { placa: it.placa, valor: it.valor, estado: dif ? 'valor' : 'ok', lanc: l };
    });
  }
  // lê o texto que o OCR tirou de uma imagem (AE liberada, foto/print do CRLV...)
  function lerFichaTexto(texto) {
    const t = String(texto || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
    const U = t.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const num = (x) => String(x || '').toUpperCase().replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/[^0-9]/g, '');
    // placa: a que vem depois de "Placa:"; senão qualquer uma no texto
    const padraoPlaca = /\b([A-Z]{3})\s?[-.]?\s?([0-9OIL][A-Z0-9][0-9OIL]{2})\b/;
    const normPlaca = (a, b) => { const c = b.replace(/O/g, '0').replace(/[IL]/g, '1'); return a + c[0] + (/[A-Z]/.test(b[1]) ? b[1] : c[1]) + c.slice(2); };
    let placa = '';
    const mP = U.match(/PLACA\s*:?\s*([A-Z]{3})\s?[-.]?\s?([0-9OIL][A-Z0-9][0-9OIL]{2})\b/);
    if (mP) placa = normPlaca(mP[1], mP[2]);
    else { const m = U.match(padraoPlaca); if (m) placa = normPlaca(m[1], m[2]); }
    if (!placa) {
      // CRLV-e em imagem: o OCR troca letra por número ("UQISG17" é UQI5G17). Corrige pela posição: 3 letras, 1 número, 1 letra/número, 2 números
      const NUM = { O: '0', Q: '0', D: '0', I: '1', L: '1', S: '5', B: '8', Z: '2', G: '6' }, LET = { '0': 'O', '1': 'I', '5': 'S', '8': 'B', '2': 'Z', '6': 'G' };
      for (const tk of U.match(/\b[A-Z0-9]{7}\b/g) || []) {
        let ok = true, out = '';
        for (let i = 0; i < 7 && ok; i++) {
          const ch = tk[i];
          if (i < 3) { if (/[A-Z]/.test(ch)) out += ch; else if (LET[ch]) out += LET[ch]; else ok = false; }
          else if (i === 4) { out += ch; }
          else { if (/[0-9]/.test(ch)) out += ch; else if (NUM[ch]) out += NUM[ch]; else ok = false; }
        }
        if (ok && /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(out) && /[0-9]/.test(tk.slice(3, 4) + tk.slice(5)) ) { placa = out; break; }
      }
    }
    // chassi: 17 caracteres, sem I, O, Q
    let chassi = '';
    const mC = U.match(/CHASSI\s*:?\s*([A-Z0-9][A-Z0-9 ]{15,20})/);
    if (mC) { const c = mC[1].replace(/ /g, '').replace(/[IL]/g, '1').replace(/[OQ]/g, '0'); chassi = c.length >= 17 && /^[A-Z0-9]{17}/.test(c) && c.length === 17 ? c : c.replace(/[^A-Z0-9].*$/, ''); } // tamanho diferente de 17 fica como veio, com aviso
    if (chassi.length < 17) { const m = U.match(/\b(?=[A-Z0-9]*[0-9])(?=[A-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/); if (m) chassi = m[0]; }
    // renavam: 9 a 11 números (OCR confunde O/0, I/1)
    let renavam = '';
    const mR = U.match(/RENAVAM\s*:?\s*([0-9OIL]{9,11})\b/);
    if (mR) renavam = num(mR[1]);
    if (!renavam || !renavamValido(renavam)) { const v = (U.match(/\b\d{9,11}\b/g) || []).find(renavamValido); if (v) renavam = v; }
    // proprietário e CPF/CNPJ
    let nome = '';
    const corta = (x) => String(x || '').replace(/\s+(CPF|CNPJ|CEP|RG|ENDERE|MUNIC|PLACA|CHASSI|RENAVAM|ESPECIE|CATEGORIA|COR|TIPO|MOTIVO)\b.*$/i, '').replace(/[^A-Za-zÀ-ÿ' .-]/g, '').replace(/\s+/g, ' ').trim();
    const tn = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const mN = tn.match(/(?:Propriet[a-z]{2,6}|PROPRIET[A-Z]{2,6})\s*:?\s*([^\n]+)/) || tn.match(/(?:^|\n)\s*NOME\s*:?\s*([^\n]+)/i); // o OCR às vezes cola o rótulo no nome ("ProprietáriMARIA")
    if (mN) nome = corta(mN[1]).toUpperCase();
    let doc = '';
    const mD = U.match(/CPF\s*\/?\s*CNPJ\s*:?\s*([0-9OIL.\/\- ]{11,22})/) || U.match(/\b(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/);
    if (mD) {
      const d = num(mD[1]);
      if (d.length >= 14) { const c = d.slice(0, 14); doc = c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5'); }
      else if (d.length >= 11) { const c = d.slice(0, 11); doc = c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4'); }
    }
    if (!nome) {
      // CRLV-e: o rótulo NOME muitas vezes some no OCR; pega a linha de 3+ palavras em maiúsculas mais perto (acima) do CPF/CNPJ
      const RUIDO = /REPUBLICA|FEDERATIVA|CERTIFICADO|LICENCIAMENTO|ASSINADO|DIGITALMENTE|SEGURANCA|APLICAVEL|MINISTERIO|SECRETARIA|TRANSITO|CODIGO|CATEGORIA|PARTICULAR|CARROCERIA|POTENCIA|CAPACIDADE|MARCA|MODELO|VERSAO|LOCAL|DATA|EXERCICIO|FABRICACAO|PESO|BRUTO|MOTOR|PROPRIETARIO|DETRAN/;
      const linhas = tn.split('\n').map((l) => l.replace(/^[^A-Za-z]+/, '').replace(/[^A-Za-z .'-]+$/, '').replace(/\s+/g, ' ').trim());
      const iDoc = doc ? linhas.findIndex((l, i) => /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(tn.split('\n')[i] || '')) : -1;
      const cands = linhas.map((l, i) => [l, i]).filter(([l]) => /^[A-Z][A-Z.'-]+( [A-Z.'-]+){2,}$/.test(l) && l.length >= 10 && !RUIDO.test(l));
      const abaixo = cands.filter(([, i]) => iDoc < 0 || i <= iDoc);
      const pick = (abaixo.length ? abaixo[abaixo.length - 1] : cands[0]);
      if (pick) nome = pick[0];
    }
    // endereço (a AE traz; ajuda a nota fiscal)
    const mE = tn.match(/ENDERE[A-Z]*\s*:?\s*([^\n]+)/i);
    const endereco = mE ? mE[1].replace(/\s+(CEP|MUNIC|RG|CPF).*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    const mCep = U.match(/CEP\s*:?\s*([0-9OIL]{5})\s?[-.]?\s?([0-9OIL]{2,3})\b/);
    let cep = ''; if (mCep) { const c = (num(mCep[1]) + num(mCep[2])).padStart(8, '0'); cep = c.slice(0, 5) + '-' + c.slice(5); } // a AE às vezes tira o zero da frente
    const mM = tn.match(/MUNIC[A-Z]*\s*:?\s*([A-Za-z ]+)/i);
    const municipio = mM ? mM[1].replace(/\s+(RG|CPF|CNPJ|CEP|ENDERE).*$/i, '').trim().toUpperCase().slice(0, 40) : '';
    const bons = [placa, chassi.length === 17 ? chassi : '', renavam && renavamValido(renavam) ? renavam : ''].filter(Boolean).length;
    if (bons < 2) return null;
    const f = { nome, doc, renavam, placa, chassi, endereco, cep, municipio, origem: 'imagem' };
    f.avisos = avisosFicha(f);
    return f;
  }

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

  // trecho que identifica a saudação da loja (configs antigas, sincronizadas, podem trazê-lo vazio)
  const marcaDaLoja = (cfg) => (cfg && cfg.marcaSaudacao) || autoPadrao().marcaSaudacao || '';

  function decidirAutoResposta(cfg, estado, msg, agora = new Date(), extra = {}) {
    if (!cfg || !cfg.ligada || !msg || msg.deMim || msg.grupo) return null;
    if (agora.getTime() / 1000 - msg.t > 120) return null; // só mensagens novas
    if (cfg.soTeste && !(cfg.numerosTeste || []).some((n) => numerosIguais(n, msg.telefone))) return null;
    const e = Object.assign({}, (estado || {})[msg.chave]);
    // a mesma mensagem pode chegar duas vezes do WhatsApp (envio e confirmação): trata uma só vez
    if (msg.id && e.ultimoId === msg.id) return { tipo: 'nada', motivo: 'mensagem repetida (já tratada)', estado: Object.assign({}, estado) };
    if (msg.id) e.ultimoId = msg.id;
    // último contato conhecido antes desta mensagem: histórico da conversa, o que o painel já viu e pedidos salvos
    // modo teste: vale só o que existe na conversa do WhatsApp; conversa apagada = cliente novo (a memória do painel é ignorada)
    const anterior = cfg.modoTeste ? (Number(msg.anteriorT) || 0) : Math.max(Number(msg.anteriorT) || 0, Number(e.ultimoContato) || 0, Number(extra.ultimoLancamento) || 0);
    const ehTeste = (cfg.numerosTeste || []).some((n) => numerosIguais(n, msg.telefone));
    const novoOuSumido = ehTeste || !anterior || msg.t - anterior >= (cfg.diasSemContato || 90) * 86400; // número de teste: sempre como cliente novo
    e.ultimoContato = Math.max(Number(e.ultimoContato) || 0, msg.t);
    const comContato = Object.assign({}, estado, { [msg.chave]: e });
    const hoje = chaveDia(agora);
    // alguém da loja respondeu este cliente há pouco: o automático fica quieto (não atrapalha a conversa)
    const pausa = (cfg.pausaHoras == null ? 12 : Number(cfg.pausaHoras)) * 3600;
    if (!ehTeste && !cfg.modoTeste && pausa > 0 && e.humanoEm && msg.t - e.humanoEm < pausa) return { tipo: 'nada', iaLivre: msg.t - e.humanoEm >= IA_PAUSA_SEG, motivo: 'alguém da loja respondeu há pouco (pausa de ' + (pausa / 3600) + ' h)', estado: Object.assign({}, comContato, { [msg.chave]: Object.assign(e, { menuEm: 0, menuCaminho: '' }) }) };
    const opcao = String(msg.texto || '').trim().replace(/[.)\s]+$/, '');
    const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // saudação que a própria loja já manda: se a última mensagem da loja tem a marca, os números respondem a ela
    const viaLoja = !cfg.menuProprio && marcaDaLoja(cfg) && msg.ultimaMinha && semAcento(msg.ultimaMinha.texto).includes(semAcento(marcaDaLoja(cfg))) && msg.t - msg.ultimaMinha.t <= (cfg.minutosMenu || 60) * 60;
    const folhaRaiz = opcao !== '0' && e.menuFolha && !e.menuCaminho && e.menuEm && msg.t - e.menuEm <= (cfg.minutosMenu || 60) * 60; // resposta final do 1º nível: só o 0 volta
    if (!folhaRaiz && /^[0-9]$/.test(opcao) && ((e.menuEm && msg.t - e.menuEm <= (cfg.minutosMenu || 60) * 60) || viaLoja)) {
      const caminho = (e.menuEm && msg.t - e.menuEm <= (cfg.minutosMenu || 60) * 60) ? (e.menuCaminho || '') : '';
      if (opcao === '0' && !caminho && e.menuFolha && cfg.boasVindas) { // resposta final do 1º nível: volta à saudação
        return { tipo: 'opcao', texto: cfg.boasVindas, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { menuEm: msg.t, menuCaminho: '', menuFolha: false }) }) };
      }
      if (opcao === '0' && caminho && e.menuFolha) { // estava numa resposta final: volta ao menu que a trouxe
        const texto = textoDoNo(noDoMenu(cfg.opcoes, caminho));
        if (texto) return { tipo: 'opcao', texto, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { menuEm: msg.t, menuCaminho: caminho, menuFolha: false }) }) };
      }
      if (opcao === '0' && caminho) { // volta um nível
        const pai = caminho.split('.').slice(0, -1).join('.');
        const noPai = pai ? noDoMenu(cfg.opcoes, pai) : null;
        const texto = pai ? textoDoNo(noPai) : cfg.boasVindas;
        if (texto) return { tipo: 'opcao', texto, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { menuEm: msg.t, menuCaminho: pai, menuFolha: false }) }) };
      }
      const alvo = caminho ? caminho + '.' + opcao : opcao;
      const no = noDoMenu(cfg.opcoes, alvo);
      const texto = textoDoNo(no);
      if (texto) {
        const temSub = !!(no && typeof no === 'object' && no.opcoes && Object.values(no.opcoes).some((x) => textoDoNo(x)));
        return { tipo: 'opcao', texto, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, temSub ? { menuEm: msg.t, menuCaminho: alvo, menuFolha: false } : caminho ? { menuEm: msg.t, menuCaminho: caminho, menuFolha: true } : { menuEm: msg.t, menuCaminho: '', menuFolha: true }) }) };
      }
    }
    // dígito que não existe no menu em que o cliente está: avisa em vez de ficar calado
    if (!folhaRaiz && /^[1-9]$/.test(opcao) && e.menuEm && msg.t - e.menuEm <= (cfg.minutosMenu || 60) * 60) {
      return { tipo: 'opcao', texto: cfg.msgOpcaoInvalida || 'Essa opção não é válida. 😊 Por favor, digite um dos números do menu (ou 0 para voltar).', estado: comContato };
    }
    const palavra = String(msg.texto || '').trim().toLowerCase().replace(/[!.,?\s]+$/, '');
    const reinicia = ehTeste && (cfg.palavrasReinicio || []).includes(palavra); // no teste, "olá" sempre mostra o menu de novo
    if (!dentroDoHorario(cfg.horario, agora) && cfg.horario.msgFora) {
      // fora do horário: mesma regra das boas-vindas (só cliente novo ou que volta após 3+ meses) e não manda o menu
      if (!novoOuSumido && !reinicia) return { tipo: 'nada', motivo: 'fora do horário, mas o cliente já conversou nos últimos ' + (cfg.diasSemContato || 90) + ' dias', estado: comContato };
      return { tipo: 'fora', texto: cfg.horario.msgFora, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { foraDia: hoje }) }) };
    }
    if ((novoOuSumido || reinicia) && cfg.boasVindas && cfg.menuProprio) {
      return { tipo: 'boasVindas', texto: cfg.boasVindas, estado: Object.assign({}, estado, { [msg.chave]: Object.assign(e, { boasVindasDia: hoje, menuEm: msg.t, menuCaminho: '' }) }) };
    }
    if (novoOuSumido && !cfg.menuProprio) return { tipo: 'nada', iaLivre: true, motivo: 'cliente novo: a saudação é a da loja (o menu próprio do painel está desligado); o painel só responde às opções 1, 2, 3...', estado: comContato };
    return { tipo: 'nada', iaLivre: true, motivo: 'última conversa em ' + new Date(anterior * 1000).toLocaleDateString('pt-BR') + ', menos de ' + (cfg.diasSemContato || 90) + ' dias (boas-vindas só para cliente novo)', estado: comContato }; // cliente conhecido: só anota o contato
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
  // ---------- PlacasWEB (só leitura): Fabricada = placa pronta; Finalizada = entregue (a baixa é feita à mão lá) ----------
  const SITUACAO_PW = { 'em aberto': 'producao', reaberta: 'producao', fabricada: 'pronta', finalizada: 'entregue' };
  const ORDEM_STATUS = { producao: 0, pronta: 1, entregue: 2 };
  function aplicarPlacasWeb(lancs, linhas, agora = new Date()) {
    const novo = Object.assign({}, lancs), mudou = [];
    let casou = 0, fab = 0, fin = 0;
    const alvo = { fabricada: 'pronta', finalizada: 'entregue' };
    const sit = {}, veic = {};
    for (const r of linhas || []) { const p = soPlaca(r.placa); const s = String(r.situacao || '').trim().toLowerCase(); if (p && r.veiculo) veic[p] = r.veiculo; if (p && alvo[s]) sit[p] = alvo[s]; }
    for (const v of Object.values(sit)) { if (v === 'pronta') fab++; else fin++; }
    for (const l of Object.values(lancs || {})) {
      if (!l || l.excluido) continue;
      const p = soPlaca(l.placa), para = sit[p];
      if (para) casou++;
      const avanca = para && !(ORDEM_STATUS[l.status] >= ORDEM_STATUS[para]); // só avança, nunca volta
      const veiculo = veic[p] && veic[p] !== l.veiculo ? { veiculo: veic[p] } : null;
      if (!avanca && !veiculo) continue;
      novo[l.id] = atualizar(l, Object.assign({}, veiculo, avanca ? { status: para } : null), agora);
      if (avanca) mudou.push({ id: l.id, placa: l.placa, nome: l.nomeConversa || '', de: l.status, para });
    }
    return { lancs: novo, mudou, casou, fab, fin, gravar: Object.keys(novo).some((k) => novo[k] !== (lancs || {})[k]) };
  }
  // a mesma leitura vale para as fichas que não viraram pedido (a placa só foi lida do documento)
  function aplicarPlacasWebFichas(contatos, linhas, agora = new Date()) {
    const sit = {}, veic = {};
    for (const r of linhas || []) { const p = soPlaca(r.placa); const s = SITUACAO_PW[String(r.situacao || '').trim().toLowerCase()]; if (p && s) sit[p] = s; if (p && r.veiculo) veic[p] = r.veiculo; }
    let novo = contatos || {}, mudou = 0;
    for (const [chave, ct] of Object.entries(contatos || {})) {
      let fichas = null;
      for (const [k, f] of fichasDoContato(ct)) {
        const p = soPlaca(f.placa), para = sit[p];
        const avanca = para && !(ORDEM_STATUS[f.status] >= ORDEM_STATUS[para]);
        const v = veic[p] && veic[p] !== f.veiculo;
        if (!avanca && !v) continue;
        fichas = fichas || Object.assign({}, ct.fichas);
        fichas[k] = Object.assign({}, f, v ? { veiculo: veic[p] } : null, avanca ? { status: para, [para + 'Em']: agora.toISOString() } : null, { atualizado: agora.toISOString() });
      }
      if (fichas) { if (!mudou) novo = Object.assign({}, contatos); novo[chave] = Object.assign({}, ct, { fichas, atualizadoEm: agora.toISOString() }); mudou++; }
    }
    return { contatos: novo, mudou };
  }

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
  seg_({ id: 'doces', nome: 'Doceria e confeitaria', icone: '🧁', item: 'encomenda', itens: 'encomendas', ph: 'Ex.: Bolo 2 kg + 50 brigadeiros',
    status: { producao: 'Em preparo', pronta: 'Pronta para retirar', entregue: 'Entregue' },
    etiquetas: [['encomenda', 'Encomenda nova', '#e8912d'], ['fiel', 'Cliente fiel', '#00a884'], ['festa', 'Festa', '#8b5cf6'], ['apagar', 'A pagar', '#d64545'], ['entrega', 'Entrega', '#1d8cd6']],
    respostas: [['oi', 'Olá {nome}! Tudo bem? Vamos adoçar o seu dia? 🧁'], ['cardapio', 'Segue o nosso cardápio! Me conta para quantas pessoas é que eu te ajudo a escolher. 🍰'], ['data', 'Para qual dia e horário você precisa? Vai retirar ou prefere entrega?'], ['pix', 'O valor ficou {valor}. Pode fazer o Pix e me mandar o comprovante, por favor.']],
    intro: 'Doces feitos *com carinho*, para o dia a dia e para a sua festa. 🧁🍫', menu: ['Fazer uma encomenda 📝', 'Ver o cardápio e preços 💰', 'Saber da minha encomenda 🎂', 'Falar com a gente 🙋'],
    op: ['📝 Que delícia! Me diga o que você quer, para quantas pessoas, o dia e se vai retirar ou prefere entrega. 🍰', '💰 Já te envio o cardápio com os preços! Se for para festa, me diga quantas pessoas são. 😉', '🎂 Me diga o seu *nome* e o dia da encomenda que eu confiro agora! 🔎'],
    pronta: 'Olá{nome_virgula}! 🧁 A sua encomenda *{item}* está pronta! Pode vir buscar quando quiser. 😋' });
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

  // ---------- módulos por loja ----------
  // "admin: true" = só o administrador do produto liga (hoje, só a loja de placas usa)
  const MODULOS = [
    { id: 'auto', nome: 'Auto-resposta', icone: '🤖', desc: 'Menu automático para quem acabou de escrever' },
    { id: 'lembretes', nome: 'Lembretes', icone: '⏰', desc: 'Aviso na hora de falar com o cliente' },
    { id: 'agendadas', nome: 'Mensagens agendadas', icone: '📅', desc: 'Escreva agora, sai na hora marcada' },
    { id: 'sequencias', nome: 'Sequências', icone: '🔁', desc: 'Passos de acompanhamento, com o texto pronto' },
    { id: 'pix', nome: 'Pix', icone: '💠', desc: 'Copia e cola e QR Code com o valor' },
    { id: 'funil', nome: 'Funil', icone: '🗂', desc: 'Etapas de cada pedido, de arrastar' },
    { id: 'agenda', nome: 'Agenda', icone: '🗓', desc: 'Calendário de compromissos' },
    { id: 'relatorios', nome: 'Relatórios', icone: '📊', desc: 'Vendas, a receber e números do dia' },
    { id: 'celular', nome: 'Acompanhar no celular', icone: '📱', desc: 'Site para o celular. O texto das conversas fica guardado na nuvem por 90 dias', desligado: true },
    { id: 'placasweb', nome: 'PlacasWEB, CRLV e despachantes', icone: '🚗', desc: 'Leitor do PlacasWEB, ficha do veículo e Colar', admin: true },
    { id: 'notas', nome: 'Notas fiscais no PlacasWEB', icone: '🧾', desc: 'Só para quem usa o PlacasWEB', admin: true },
    { id: 'planilha', nome: 'Planilha-rascunho', icone: '📄', desc: 'Cópia para a planilha do Google', admin: true },
    { id: 'ia', nome: 'Resposta com IA', icone: '✨', desc: 'Dúvidas fora do menu recebem um texto pronto (a IA só escolhe qual)', admin: true, desligado: true },
  ];

  // ---------- resposta com IA (Gemini, pela função ia-responder do servidor) ----------
  // A IA só ESCOLHE o tema; o texto que vai ao cliente é sempre um destes, fixos.
  const IA_PAUSA_SEG = 30 * 60; // alguém da loja respondeu: a IA espera 30 min sem a loja falar (o menu segue a pausa da auto-resposta)
  const IA_ENCAMINHAR = 'Vou encaminhar sua mensagem para um atendente da loja, já já ele te responde 😊';
  const ehSabado = (agora) => agora.getDay() === 6;
  const ateHoje = (agora) => (ehSabado(agora) ? '13:00' : '18:00');
  const IA_TEXTOS = {
    valores: () => '💰 *Valores*\n\n🔹 Unidade (dianteira, traseira ou moto): *R$ 110,00*\n🔹 Par de placas: *R$ 200,00*\n\n🔧 Suporte de placa (opcional):\n▫️ Unidade (carro ou moto): R$ 39,90\n▫️ Par para carro: R$ 60,00\n\n📍 Para emplacar é só vir até a nossa loja com a autorização/documento em mãos: Rua Caio Graco, 87 - Vila Romana. Fazemos o emplacamento ou você retira a placa',
    horario: () => 'Atendemos de segunda a sexta, das 8h às 18h, e aos sábados, das 8h às 13h. 📍 Rua Caio Graco, 87 - Vila Romana.',
    aberto_agora: (agora) => 'Estamos sim, até as ' + ateHoje(agora) + '! 😊',
    endereco: () => '📍 Rua Caio Graco, 87 - Vila Romana, São Paulo.',
    pagamento: () => 'Aceitamos débito, crédito, dinheiro ou Pix, na hora de instalar. 😊',
    segunda_via: () => 'Para solicitar a 2ª via da placa, o primeiro passo é emitir a Autorização de Estampagem. Veja como funciona:\n\n🚗 *Pessoa Física:* você mesmo pode solicitar direto pelo site do Detran-SP no link abaixo ou, se preferir mais comodidade, fazer através de um despachante.\n👉 https://www.detran.sp.gov.br/detransp/pb/servico/veiculos/carta_de_servico_solicitar_estampagem_placa?id=carta_de_servico_solicitar_estampagem_placa\n\n🏢 *Veículo em nome de empresa (CNPJ):* a solicitação deve ser feita obrigatoriamente via despachante.\n\nAssim que a autorização for emitida, basta vir até a nossa loja com o documento em mãos para realizarmos o emplacamento! 😊',
    primeiro_emplacamento: (agora) => 'Para realizar o primeiro emplacamento, basta encaminhar o CRLV-e por aqui para validarmos a autorização. Estando liberada, é só vir até a loja: Rua Caio Graco, 87 - Vila Romana. Hoje estamos até as ' + ateHoje(agora) + '.',
    mini_reduzida: () => 'A placa mini e a reduzida custam *R$ 260,00* e são só para carros em que a placa padrão não cabe. ⚠️ Antes de instalar, o carro precisa estar autorizado pelo Detran para usar esse tamanho. Sem essa autorização, pode haver multa e a placa pode ser recolhida na fiscalização. A loja confirma se o seu carro pode usar.',
    tempo_pronta: () => 'Fica pronta em 5 minutos, se a autorização estiver liberada. 😊',
    agendar: () => 'Não precisa agendar para emplacar. É só vir até a loja com a autorização liberada: Rua Caio Graco, 87 - Vila Romana. 😊',
    chegada_ok: () => 'Pode vir, ficamos até as 18:00! 😊',
  };
  const IA_ROTULO = { valores: 'valores', horario: 'horário', aberto_agora: 'aberto agora', endereco: 'endereço', pagamento: 'pagamento', segunda_via: '2ª via', primeiro_emplacamento: 'primeiro emplacamento', mini_reduzida: 'mini/reduzida', tempo_pronta: 'tempo para ficar pronta', agendar: 'agendamento', chegada_ok: 'chegada até 17h30', encaminhar: 'encaminhou', quieto: 'sem resposta' };
  // a IA trabalha no horário da loja: seg a sex 8h-18h, sáb 8h-13h
  function iaNoHorario(agora = new Date()) {
    const d = agora.getDay(), m = agora.getHours() * 60 + agora.getMinutes();
    if (d === 0) return false;
    return m >= 8 * 60 && m < (d === 6 ? 13 : 18) * 60;
  }
  // vale a pena perguntar? texto de verdade (não só número, emoji ou "ok")
  function iaPodePerguntar(texto, agora = new Date()) {
    const t = String(texto || '').trim();
    if (!iaNoHorario(agora) || t.length < 4) return false;
    if (/^[\d\s.,)]+$/.test(t)) return false;
    return /[a-zà-ú]{2}/i.test(t);
  }
  // depois da resposta do servidor: decide o texto e anota no estado do cliente
  // - encaminhar: avisa uma vez e pausa o automático daquele cliente (como se alguém da loja tivesse respondido)
  // - mesmo tema há menos de 1 hora: não repete
  function iaDecidir(estado, msg, tema, acao, agora = new Date()) {
    const e = Object.assign({}, (estado || {})[msg.chave]);
    const t = Number(msg.t) || Math.floor(agora.getTime() / 1000);
    const temas = Object.assign({}, e.iaTemas);
    const novo = (x) => Object.assign({}, estado, { [msg.chave]: Object.assign(e, x) });
    if (acao === 'quieto' || tema === 'quieto') return { texto: '', motivo: 'IA: não precisa responder (cumprimento ou recado)', estado: novo({}) };
    if (acao === 'encaminhar' || !IA_TEXTOS[tema]) {
      // o aviso sai no máximo 1 vez a cada 12 h por cliente
      if (e.iaEncaminhadoEm && t - e.iaEncaminhadoEm < 12 * 3600) return { texto: '', motivo: 'IA: já avisou este cliente que vai encaminhar (menos de 12 h)', estado: novo({}) };
      return { texto: IA_ENCAMINHAR, rotulo: 'encaminhou', estado: novo({ iaEncaminhadoEm: t }) };
    }
    if (temas[tema] && t - temas[tema] < 3600) return { texto: '', motivo: 'IA: já respondeu "' + (IA_ROTULO[tema] || tema) + '" a este cliente há menos de 1 hora', estado: novo({}) };
    temas[tema] = t;
    return { texto: IA_TEXTOS[tema](agora), rotulo: IA_ROTULO[tema] || tema, estado: novo({ iaTemas: temas }) };
  }
  let lojaAtual = null;
  function usarLoja(loja) { lojaAtual = loja || null; return lojaAtual; }
  // loja sem lista de módulos = conta de antes da versão 1.15 que ainda não falou com o servidor: continua com tudo
  function temModulo(id, loja = lojaAtual) { return !!loja && (!loja.modulos || !!loja.modulos[id]); }

  // textos neutros para a loja de placas nova (os textos da WS Placas são só dela)
  const PLACAS_GENERICO = {
    boasVindas: 'Olá! 👋 Que bom ter você por aqui!\n\nComo podemos te ajudar hoje? Responda com o *número* da opção:\n\n1️⃣ Fazer uma placa\n2️⃣ Valores\n3️⃣ Acompanhar minha placa\n4️⃣ Falar com um atendente 🙋',
    opcoes: { 1: 'Perfeito! Envie uma foto do documento do veículo e me diga se é para carro ou moto. 📸', 2: '💰 Me diga se é carro ou moto e quantas placas você precisa, que eu te passo o valor certinho! 😉', 3: '🔎 Me diga a *placa* ou o seu *nome* que eu verifico agora.', 4: '🙋 Certo! Já avisamos um atendente e ele vai te responder em instantes. Obrigado pela paciência! 😊' },
    msgFora: 'Olá! 👋 No momento estamos *fora do horário de atendimento*. 🕗\n\nDeixe a sua mensagem que respondemos assim que abrirmos. Obrigado! 🙏',
  };
  // base da auto-resposta: a loja de placas original continua com a dela; as outras começam desligadas e em branco
  const AUTO_LIMPA = Object.assign({}, AUTO_PADRAO, { ligada: false, menuProprio: true, marcaSaudacao: '', boasVindas: '', opcoes: {}, horario: Object.assign({}, AUTO_PADRAO.horario, { msgFora: PLACAS_GENERICO.msgFora }) });
  function autoPadrao() { return !lojaAtual || temModulo('placasweb') ? AUTO_PADRAO : AUTO_LIMPA; }
  // tudo que uma loja nova precisa para começar, conforme o ramo escolhido
  function modeloLoja(segId) {
    const s = SEGMENTOS.find((x) => x.id === segId) || SEGMENTOS.find((x) => x.id === 'varejo');
    const a = s.id === 'placas' ? PLACAS_GENERICO : s.auto;
    return {
      preferencias: Object.assign({ segmento: s.id, horasAtraso: 2, diasCobranca: 2, linkAvaliacao: '', etiquetas: s.etiquetas.map((e) => Object.assign({}, e)) }, s.sug),
      respostas: s.respostas.map((r) => Object.assign({}, r)),
      autoResposta: Object.assign({}, AUTO_LIMPA, { boasVindas: a.boasVindas, opcoes: JSON.parse(JSON.stringify(a.opcoes)), horario: Object.assign({}, AUTO_LIMPA.horario, { msgFora: a.msgFora }) }),
    };
  }

  const STATUS_PADRAO = Object.assign({}, STATUS);
  let segAtual = SEGMENTOS[0];
  function usarSegmento(id) {
    segAtual = SEGMENTOS.find((s) => s.id === (id || (lojaAtual && lojaAtual.segmento))) || SEGMENTOS[0];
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
    const base = autoPadrao(), textos = s.id === 'placas' && base !== AUTO_PADRAO ? PLACAS_GENERICO : s.auto;
    const auto = Object.assign({}, base, atual.autoResposta || {});
    auto.boasVindas = textos.boasVindas;
    auto.opcoes = Object.assign({}, textos.opcoes);
    auto.horario = Object.assign({}, base.horario, auto.horario || {}, { msgFora: textos.msgFora });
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
  const CHAVES_CFG = ['preferencias', 'respostas', 'autoResposta', 'sugFeitas']; // sugFeitas = "já tratei" das mensagens para enviar (não pode voltar ao atualizar/reinstalar)
  const AUTO_LOCAIS = ['ligada', 'soTeste', 'numerosTeste', 'modoTeste']; // liga/desliga e teste são de cada PC (evita duas respostas)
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
    if (chave === 'sugFeitas') return Object.assign({}, remoto || {}, local || {}); // junta os dois lados: o que foi marcado em qualquer PC continua marcado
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

  // "K7QM4XRT9P" -> "K7QM-4XRT-9P" (os códigos antigos, de 6, ficam como estão)
  const codigoBonito = (c) => { const t = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return t.length === 10 ? t.slice(0, 4) + '-' + t.slice(4, 8) + '-' + t.slice(8) : t; };
  // nome simples do aparelho, para o dono reconhecer em "Quem está usando"
  function nomeAparelho(ua, site) {
    const u = String(ua || '');
    const s = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Celular Android' : /CrOS/.test(u) ? 'Chromebook' : /Mac OS X/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Computador Windows' : /Linux/.test(u) ? 'Computador Linux' : 'Aparelho';
    return site ? s + ' (site)' : s;
  }

  const api = {
    STATUS, normalizarPlaca, tipoPlaca, formatarPlaca, lerValor, formatarValor, telefoneDeDataId,
    novoLancamento, atualizar, acharDuplicado, chaveDia, inicioSemana, soma, filtros, vendas,
    pendentes, marcarEnviados,
    lerLinhaCRLV, fichasDoContato, juntarFichas, migrarFichas, placasDoCliente, placaPrincipal, soPlaca, aplicarPlacasWebFichas, codigoBonito, nomeAparelho,
    lerListaDespachante, conferirLista, ENDERECO_PADRAO, dadosParaPreencher, lerFichaTexto, mesclarFicha, avisosFicha, renavamValido, cpfCnpjValido, MENU_VERSAO, CRLV_IGNORAR, contatoIgnoradoCRLV, lerCRLV, linhaCRLV, ETIQUETAS_PADRAO, RESPOSTAS_PADRAO, AUTO_PADRAO, MODULOS, IA_ENCAMINHAR, IA_TEXTOS, IA_ROTULO, iaNoHorario, iaPodePerguntar, iaDecidir, usarLoja, temModulo, autoPadrao, modeloLoja, aplicarVariaveis, filtrarRespostas, numerosIguais, decidirAutoResposta, textoDoNo, noDoMenu, marcarHumano, dentroDoHorario, atalhosQuando, paraInputData, vencidos, buscarPorPlaca, numeros, mesclarRemotos, mesclarContatosRemotos, SUG_PADRAO, sugestoes, primeiroNome, ranking, proximaData, REPETIR, SEQ_PADRAO, passosDevidos, aplicarPlacasWeb, pararSeRespondeu, sequenciasParaTexto, lerSequencias, bi, SEGMENTOS, usarSegmento, seg, maiuscula, aplicarModeloSegmento, CHAVES_CFG, fatiaConfig, aplicarConfig, paraCSV, daConversa, resumoCliente, aguardando, contadores, tempoRelativo, novoContato, alternarEtiqueta,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PainelLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
