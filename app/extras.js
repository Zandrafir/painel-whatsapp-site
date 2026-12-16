// Funções extras do Painel (sem DOM, sem chrome.*), testáveis no Node:
// Pix copia e cola, agenda, exportação de conversas (zip) e "manual de atendimento" (sem IA).
(function (root) {
  'use strict';

  // ---------- Pix (BR Code estático, padrão do Banco Central) ----------
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function campo(id, valor) { const v = String(valor); return id + String(v.length).padStart(2, '0') + v; }
  function crc16(txt) {
    let crc = 0xffff;
    for (let i = 0; i < txt.length; i++) {
      crc ^= txt.charCodeAt(i) << 8;
      for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }
  // CPF/CNPJ só números, telefone com +55, e-mail em minúsculas, chave aleatória como está
  function normalizarChavePix(chave) {
    const c = String(chave || '').trim();
    if (!c) return '';
    if (/@/.test(c)) return c.toLowerCase();
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return c.toLowerCase();
    const d = c.replace(/\D/g, '');
    if (c.trim().startsWith('+')) return '+' + d;
    if (d.length === 11 && /[.-]/.test(c) && !/[()]/.test(c)) return d; // 123.456.789-09
    if (d.length === 14) return d; // CNPJ
    if (d.length === 11 && /^\d{2}9/.test(d) && /[()\s]/.test(c)) return '+55' + d; // (11) 91234-5678
    if (d.length === 13 && d.startsWith('55')) return '+' + d;
    return d.length === 11 ? d : c;
  }
  function tipoChavePix(chave) {
    const c = normalizarChavePix(chave);
    if (!c) return '';
    if (/@/.test(c)) return 'e-mail';
    if (/^\+/.test(c)) return 'telefone';
    if (/^\d{14}$/.test(c)) return 'CNPJ';
    if (/^\d{11}$/.test(c)) return 'CPF';
    if (/^[0-9a-f-]{36}$/.test(c)) return 'aleatória';
    return '';
  }
  function pixCopiaECola({ chave, nome, cidade, valor, descricao, txid } = {}) {
    const k = normalizarChavePix(chave);
    if (!tipoChavePix(k)) throw new Error('Chave Pix inválida. Use CPF, CNPJ, e-mail, telefone ou a chave aleatória.');
    const limpo = (s, n) => semAcento(s).replace(/[^A-Za-z0-9 .,-]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
    const nm = limpo(nome, 25) || 'LOJA';
    const cd = limpo(cidade, 15) || 'BRASIL';
    let desc = limpo(descricao, 40);
    const gui = campo('00', 'br.gov.bcb.pix') + campo('01', k);
    if (desc && (gui + campo('02', desc)).length > 99) desc = desc.slice(0, Math.max(0, 99 - gui.length - 4));
    const conta = gui + (desc ? campo('02', desc) : '');
    const v = Number(valor);
    const id = (String(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25)) || '***';
    let p = campo('00', '01') + campo('01', '11') + campo('26', conta) + campo('52', '0000') + campo('53', '986') +
      (v > 0 ? campo('54', v.toFixed(2)) : '') + campo('58', 'BR') + campo('59', nm) + campo('60', cd) + campo('62', campo('05', id)) + '6304';
    return p + crc16(p);
  }
  // confere um copia e cola (CRC no fim)
  function pixValido(codigo) { const c = String(codigo || ''); return c.length > 8 && crc16(c.slice(0, -4)) === c.slice(-4); }

  // ---------- agenda ----------
  const TIPOS_COMPROMISSO = { evento: 'Evento / compromisso', servico: 'Serviço (com valor)' };
  // junta lembretes, mensagens agendadas e compromissos numa lista só, por data
  function itensDaAgenda({ lembretes = [], agendadas = [], compromissos = [] } = {}) {
    const itens = [];
    for (const c of compromissos) if (!c.excluido) itens.push({ id: c.id, fonte: 'compromisso', tipo: c.tipo || 'evento', quando: c.quando, duracaoMin: c.duracaoMin || 60, titulo: c.titulo || 'Compromisso', nome: c.nome || '', chave: c.chave || '', telefone: c.telefone || '', preco: c.preco, pago: !!c.pago, feito: !!c.feito, notas: c.notas || '' });
    for (const l of lembretes) itens.push({ id: l.id, fonte: 'lembrete', tipo: 'lembrete', quando: l.quando, duracaoMin: 15, titulo: l.texto || 'Lembrete', nome: l.nome || '', chave: l.chave || '', telefone: l.telefone || '', feito: !!l.feito });
    for (const a of agendadas) itens.push({ id: a.id, fonte: 'agendada', tipo: 'mensagem', quando: a.quando, duracaoMin: 15, titulo: a.texto || 'Mensagem', nome: a.nome || '', chave: a.chave || '', telefone: a.telefone || '', feito: a.estado !== 'pendente', estado: a.estado, anexo: !!a.anexo });
    return itens.filter((x) => !isNaN(new Date(x.quando))).sort((a, b) => (a.quando < b.quando ? -1 : 1));
  }
  function chaveDiaLocal(d) { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }
  // semanas (domingo a sábado) que cobrem o mês
  function semanasDoMes(ano, mes) {
    const ini = new Date(ano, mes, 1);
    ini.setDate(1 - ini.getDay());
    const semanas = [];
    const d = new Date(ini);
    do {
      const s = [];
      for (let i = 0; i < 7; i++) { s.push(new Date(d)); d.setDate(d.getDate() + 1); }
      semanas.push(s);
    } while (d.getMonth() === mes);
    return semanas;
  }
  function porDia(itens) { const m = {}; for (const x of itens) (m[chaveDiaLocal(x.quando)] = m[chaveDiaLocal(x.quando)] || []).push(x); return m; }
  function totalServicos(itens, ano, mes) {
    let total = 0, pago = 0, qtd = 0;
    for (const x of itens) {
      const d = new Date(x.quando);
      if (x.fonte !== 'compromisso' || x.tipo !== 'servico' || d.getFullYear() !== ano || d.getMonth() !== mes) continue;
      qtd++; const v = Number(x.preco) || 0; total += v; if (x.pago) pago += v;
    }
    return { qtd, total, pago };
  }
  // botão "Adicionar ao Google Agenda" (abre o Google já preenchido; sem permissão nenhuma)
  function linkGoogleAgenda(it) {
    const ini = new Date(it.quando), fim = new Date(ini.getTime() + (Number(it.duracaoMin) || 60) * 60000);
    const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const det = [it.notas || '', it.preco != null && it.preco !== '' ? 'Valor: R$ ' + Number(it.preco).toFixed(2).replace('.', ',') : '', it.telefone ? 'WhatsApp: +' + it.telefone : ''].filter(Boolean).join('\n');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent((it.titulo || '') + (it.nome ? ' · ' + it.nome : '')) +
      '&dates=' + f(ini) + '/' + f(fim) + (det ? '&details=' + encodeURIComponent(det) : '');
  }

  // ---------- exportar conversas ----------
  function dataHora(t) {
    const d = new Date(t * 1000), p = (n) => String(n).padStart(2, '0');
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  const ROTULO_MIDIA = { image: '[imagem]', video: '[vídeo]', audio: '[áudio]', ptt: '[áudio]', document: '[documento]', sticker: '[figurinha]', location: '[localização]', vcard: '[contato]' };
  function textoDaMsg(m) { const r = ROTULO_MIDIA[m.tipo]; return r ? r + (m.texto ? ' ' + m.texto : '') : (m.texto || ''); }
  // mesmo formato do "Exportar conversa" do próprio WhatsApp
  function conversaParaTexto(conv, eu = 'Loja') {
    const linhas = (conv.msgs || []).slice().sort((a, b) => a.t - b.t).map((m) => dataHora(m.t) + ' - ' + (m.deMim ? eu : conv.nome || conv.telefone || 'Cliente') + ': ' + textoDaMsg(m).replace(/\n/g, '\n  '));
    return linhas.join('\n') + '\n';
  }
  function nomeArquivo(s) { return semAcento(s).replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'conversa'; }

  // zip simples (sem compressão), compatível com Windows, Mac e celular
  const TAB_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TAB_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zipar(arquivos, agora = new Date()) {
    const enc = new TextEncoder();
    const hora = ((agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1)) & 0xffff;
    const dia = (((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate()) & 0xffff;
    const partes = [], central = [];
    let pos = 0;
    for (const a of arquivos) {
      const nome = enc.encode(a.nome);
      const dados = typeof a.dados === 'string' ? enc.encode(a.dados) : a.dados;
      const crc = crc32(dados);
      const loc = new DataView(new ArrayBuffer(30));
      loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true); loc.setUint16(8, 0, true);
      loc.setUint16(10, hora, true); loc.setUint16(12, dia, true); loc.setUint32(14, crc, true);
      loc.setUint32(18, dados.length, true); loc.setUint32(22, dados.length, true); loc.setUint16(26, nome.length, true); loc.setUint16(28, 0, true);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
      cen.setUint16(12, hora, true); cen.setUint16(14, dia, true); cen.setUint32(16, crc, true); cen.setUint32(20, dados.length, true); cen.setUint32(24, dados.length, true);
      cen.setUint16(28, nome.length, true); cen.setUint32(42, pos, true);
      partes.push(new Uint8Array(loc.buffer), nome, dados);
      central.push(new Uint8Array(cen.buffer), nome);
      pos += 30 + nome.length + dados.length;
    }
    const tamCentral = central.reduce((s, x) => s + x.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamCentral, true); fim.setUint32(16, pos, true);
    const tudo = partes.concat(central, [new Uint8Array(fim.buffer)]);
    const out = new Uint8Array(tudo.reduce((s, x) => s + x.length, 0));
    let o = 0; for (const x of tudo) { out.set(x, o); o += x.length; }
    return out;
  }

  // ---------- manual de atendimento (contagem, sem IA) ----------
  const PARADAS = new Set('a o as os um uma uns umas de da do das dos e é em no na nos nas para pra pro por com que se me te lhe eu voce vc voces vcs ele ela isso esse essa este esta aqui ai la ja so mais muito bom boa dia tarde noite oi ola tudo bem obrigado obrigada ok sim nao nem meu minha seu sua ta to tem ter qual quais como quanto quanta onde quando'.split(' '));
  const PERGUNTA = /\?|^(quanto|quanta|qual|quais|como|onde|quando|voc[eê]s?|vcs?|tem|aceita|aceitam|faz|fazem|pode|posso|consegue|conseguem|precisa|preciso|e o|e a|sabe)\b/i;
  function palavras(t) { return semAcento(String(t || '').toLowerCase()).replace(/\d+/g, '#').replace(/[^a-z# ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !PARADAS.has(w)); }
  function parecida(a, b) { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i); }
  function analisarConversas(conversas, { horasResposta = 6, limite = 30 } = {}) {
    const grupos = [];
    const contaPalavras = {};
    let respondidas = 0, somaTempo = 0;
    for (const conv of conversas || []) {
      const msgs = (conv.msgs || []).slice().sort((a, b) => a.t - b.t);
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (m.deMim || (m.tipo && m.tipo !== 'chat')) continue;
        const txt = String(m.texto || '').trim();
        if (txt.length < 5 || txt.length > 300) continue;
        const ps = palavras(txt);
        ps.forEach((w) => { if (w !== '#') contaPalavras[w] = (contaPalavras[w] || 0) + 1; });
        if (!PERGUNTA.test(semAcento(txt.toLowerCase())) || ps.length === 0) continue;
        // a resposta da loja: próxima mensagem minha com texto, em até N horas
        let resp = null;
        for (let j = i + 1; j < msgs.length && msgs[j].t - m.t <= horasResposta * 3600; j++) if (msgs[j].deMim && String(msgs[j].texto || '').trim()) { resp = msgs[j]; break; }
        if (resp) { respondidas++; somaTempo += resp.t - m.t; }
        const conj = new Set(ps);
        let g = grupos.find((x) => parecida(x.conj, conj) >= 0.5);
        if (!g) { g = { conj, exemplos: [], clientes: new Set(), respostas: {}, n: 0 }; grupos.push(g); }
        g.n++; g.clientes.add(conv.chave || conv.nome);
        if (g.exemplos.length < 3 && !g.exemplos.includes(txt)) g.exemplos.push(txt);
        if (resp) { const r = String(resp.texto).trim(); g.respostas[r] = (g.respostas[r] || 0) + 1; }
      }
    }
    const perguntas = grupos.filter((g) => g.clientes.size >= 1).sort((a, b) => b.clientes.size - a.clientes.size || b.n - a.n).slice(0, limite).map((g) => {
      const resps = Object.entries(g.respostas).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
      return { pergunta: g.exemplos[0], exemplos: g.exemplos, vezes: g.n, clientes: g.clientes.size, resposta: resps.length ? resps[0][0] : '', palavras: [...g.conj].slice(0, 4) };
    });
    const topPalavras = Object.entries(contaPalavras).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([p, n]) => ({ p, n }));
    return { perguntas, topPalavras, respondidas, tempoMedioMin: respondidas ? Math.round(somaTempo / respondidas / 60) : null, conversas: (conversas || []).length };
  }
  function atalhoSugerido(item, existentes = []) {
    const base = (item.palavras || []).filter((w) => w !== '#')[0] || 'resposta';
    let a = base.slice(0, 12), i = 2;
    while (existentes.includes(a)) a = base.slice(0, 10) + i++;
    return a;
  }
  function manualParaTexto(analise, loja = '') {
    const l = ['MANUAL DE ATENDIMENTO' + (loja ? ' · ' + loja : ''), 'Gerado a partir de ' + analise.conversas + ' conversas (contagem simples, sem IA).', ''];
    if (analise.tempoMedioMin != null) l.push('Tempo médio até a primeira resposta: ' + analise.tempoMedioMin + ' min', '');
    l.push('PERGUNTAS MAIS FREQUENTES', '');
    analise.perguntas.forEach((p, i) => { l.push((i + 1) + '. ' + p.pergunta + '  (' + p.clientes + ' cliente(s), ' + p.vezes + 'x)'); if (p.resposta) l.push('   Como você costuma responder: ' + p.resposta.replace(/\n/g, ' ')); l.push(''); });
    l.push('PALAVRAS QUE MAIS APARECEM', analise.topPalavras.map((x) => x.p + ' (' + x.n + ')').join(', '), '');
    return l.join('\n');
  }

  const api = { semAcento, crc16, normalizarChavePix, tipoChavePix, pixCopiaECola, pixValido, TIPOS_COMPROMISSO, itensDaAgenda, chaveDiaLocal, semanasDoMes, porDia, totalServicos, linkGoogleAgenda, dataHora, textoDaMsg, conversaParaTexto, nomeArquivo, crc32, zipar, analisarConversas, atalhoSugerido, manualParaTexto };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PainelExtras = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
